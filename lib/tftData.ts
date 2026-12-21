/**
 * Display-name lookup tables for TFT traits, items, and champions.
 *
 * Riot's match-v1 API only returns internal `apiName`-style identifiers
 * (e.g. "TFT17_ShieldTank") — NOT the
 * human-readable names shown in-client (e.g. "Vanguard", "Bruiser Crown").
 * Those two are frequently unrelated strings, so no amount of regex/casing
 * cleanup on the apiName can recover the real display name.
 *
 * CommunityDragon publishes a community-maintained data dump (extracted from
 * the game client) that maps apiName → display name for every set. This
 * module fetches it once, builds flat lookup tables, and caches the (much
 * smaller) extracted tables in Redis/KV so we don't re-download the ~25MB
 * source file on every request.
 */

import { readFile } from 'fs/promises';
import path from 'path';
import { getRawCache, setRawCache } from './matchCache';
import { formatChampionName, formatItemName, formatTraitName } from './tftFormat';

const CDRAGON_URL = 'https://raw.communitydragon.org/latest/cdragon/tft/en_us.json';
const LOCAL_CDRAGON_PATH = path.join(process.cwd(), 'data', 'riot', 'communitydragon-tft-en_us.json');
const CACHE_KEY = 'tft:cdragon:namemaps:v8';
const CACHE_TTL_SECONDS = 60 * 60 * 24; // 24h — the dump only changes when a patch ships
const FETCH_TIMEOUT_MS = 10_000;

export type TftNameMaps = {
    traits: Record<string, string>;
    // CommunityDragon lists every item-like entry in one flat top-level `items` array.
    items: Record<string, string>;
    champions: Record<string, string>;
    // apiName -> fully-qualified CDN image URL, converted from CommunityDragon's
    // raw ".tex" asset paths (see convertIconPath below). Kept separate from the
    // name maps above so both display name and icon can be looked up by apiName.
    itemIcons: Record<string, string>;
    // Champions use the TFT-specific "tileIcon" (falling back to "squareIcon")
    // asset instead of the base League champion square — TFT-exclusive units
    // like Rhaast have no base-game champion art, and reskinned units should
    // show the art matching the set they were played in, not whatever the
    // live base-game splash currently is.
    championIcons: Record<string, string>;
    // apiName -> fully-qualified CDN image URL for the trait's icon, same
    // convertIconPath conversion as items/champions.
    traitIcons: Record<string, string>;
    builtAt: number;
};

type RawApiNameEntry = { apiName?: string; name?: string; icon?: string };

type RawChampionEntry = RawApiNameEntry & { squareIcon?: string; tileIcon?: string };

type RawCDragonTft = {
    items?: RawApiNameEntry[];
    setData?: Array<{
        traits?: RawApiNameEntry[];
        champions?: RawChampionEntry[];
    }>;
};

let memoryMaps: TftNameMaps | null = null;
let inflight: Promise<TftNameMaps | null> | null = null;

function addEntries(target: Record<string, string>, entries?: RawApiNameEntry[]) {
    for (const entry of entries ?? []) {
        if (entry.apiName && entry.name) target[entry.apiName] = entry.name;
    }
}

// CommunityDragon exposes raw game asset paths like
// "ASSETS/Maps/TFT/Icons/Items/Hexcore/TFT_Item_InfinityEdge.tex". The CDN
// serves these back at the same path, lowercased, with the extension swapped
// to .png — this holds for every asset category we use here (items,
// champion tile/square icons).
function convertIconPath(path?: string): string | undefined {
    if (!path) return undefined;
    const lower = path.toLowerCase();
    const withPngExt = lower.endsWith('.tex') ? `${lower.slice(0, -4)}.png` : lower;
    return `https://raw.communitydragon.org/latest/game/${withPngExt}`;
}

function addIconEntries(target: Record<string, string>, entries?: RawApiNameEntry[]) {
    for (const entry of entries ?? []) {
        const url = convertIconPath(entry.icon);
        if (entry.apiName && url) target[entry.apiName] = url;
    }
}

export function normalizeLookupKey(value?: string): string {
    return (value ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function guessDisplayName(category: 'champions' | 'items' | 'traits', value?: string): string | undefined {
    if (!value) return undefined;
    switch (category) {
        case 'champions':
            return formatChampionName(value);
        case 'items':
            return formatItemName(value);
        case 'traits':
            return formatTraitName(value);
        default:
            return undefined;
    }
}

function buildNameMaps(data: RawCDragonTft): TftNameMaps {
    const items: Record<string, string> = {};
    addEntries(items, data.items);
    const itemIcons: Record<string, string> = {};
    addIconEntries(itemIcons, data.items);

    const traits: Record<string, string> = {};
    const champions: Record<string, string> = {};
    const championIcons: Record<string, string> = {};
    const traitIcons: Record<string, string> = {};
    for (const set of data.setData ?? []) {
        addEntries(traits, set.traits);
        addEntries(champions, set.champions);
        addIconEntries(traitIcons, set.traits);
        for (const champ of set.champions ?? []) {
            const url = convertIconPath(champ.tileIcon ?? champ.squareIcon);
            if (champ.apiName && url) championIcons[champ.apiName] = url;
        }
    }

    return { traits, items, champions, itemIcons, championIcons, traitIcons, builtAt: Date.now() };
}

// ---------------------------------------------------------------------------
// Data Dragon fallback
//
// CommunityDragon's dump can lag a new set by days/weeks. Data Dragon (the
// dragontail tarball's contents, also served per-file from the CDN) ships a
// new set's names and images immediately, but uses different ids
// (e.g. "DA_19_Ahri"). We add its entries only where CommunityDragon has none,
// keyed both by Data Dragon id and by a canonical alias ("~ahri") so lookups by
// the match API's apiName can still find them.
// ---------------------------------------------------------------------------
const DDRAGON_BASE = 'https://ddragon.leagueoflegends.com';

function canonicalKey(id?: string): string {
    return (id ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .replace(/^(tftd*|da)/, '')
        .replace(/^d+/, '')
        .replace(/uniquetrait/g, '')
        .replace(/19/g, '');
}

type DdragonEntry = { id?: string; name?: string; image?: { full?: string; icon?: string; group?: string } };

async function fetchDdragonJson<T>(url: string, signal: AbortSignal): Promise<T | null> {
    try {
        const res = await fetch(url, { signal, cache: 'no-store' });
        return res.ok ? ((await res.json()) as T) : null;
    } catch {
        return null;
    }
}

async function supplementWithDdragon(maps: TftNameMaps): Promise<TftNameMaps> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const versions = await fetchDdragonJson<string[]>(`${DDRAGON_BASE}/api/versions.json`, controller.signal);
        const version = versions?.[0];
        if (!version) return maps;

        const sources = [
            { file: 'tft-champion', names: maps.champions, icons: maps.championIcons, preferIcon: true },
            { file: 'tft-trait', names: maps.traits, icons: maps.traitIcons, preferIcon: false },
            { file: 'tft-item', names: maps.items, icons: maps.itemIcons, preferIcon: false },
        ];
        await Promise.all(
            sources.map(async ({ file, names, icons, preferIcon }) => {
                const json = await fetchDdragonJson<{ data?: Record<string, DdragonEntry> }>(
                    `${DDRAGON_BASE}/cdn/${version}/data/en_US/${file}.json`,
                    controller.signal,
                );
                for (const entry of Object.values(json?.data ?? {})) {
                    if (!entry.id) continue;
                    const alias = '~' + canonicalKey(entry.id);
                    if (entry.name) {
                        names[entry.id] ??= entry.name;
                        names[alias] ??= entry.name;
                    }
                    const image = entry.image;
                    const fileName = (preferIcon ? image?.icon : undefined) ?? image?.full;
                    if (fileName && image?.group) {
                        const url = `${DDRAGON_BASE}/cdn/${version}/img/${image.group}/${fileName}`;
                        icons[entry.id] ??= url;
                        icons[alias] ??= url;
                    }
                }
            }),
        );
    } catch (err) {
        console.warn('[tftData] Data Dragon supplement failed', err);
    } finally {
        clearTimeout(timeout);
    }
    return maps;
}

async function readLocalMaps(): Promise<RawCDragonTft | null> {
    try {
        const raw = await readFile(LOCAL_CDRAGON_PATH, 'utf8');
        return JSON.parse(raw) as RawCDragonTft;
    } catch (err) {
        return null;
    }
}

async function fetchRemoteMaps(): Promise<TftNameMaps> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
        const response = await fetch(CDRAGON_URL, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) {
            throw new Error(`CommunityDragon TFT data fetch failed (${response.status} ${response.statusText})`);
        }
        const data = (await response.json()) as RawCDragonTft;
        return await supplementWithDdragon(buildNameMaps(data));
    } catch (err) {
        const localData = await readLocalMaps();
        if (localData) return supplementWithDdragon(buildNameMaps(localData));
        throw err;
    } finally {
        clearTimeout(timeout);
    }
}

/**
 * Returns the apiName → display-name lookup tables, or null if they could
 * not be obtained (network failure, timeout, etc). Callers should fall back
 * to a best-effort string formatter when this returns null or a specific key
 * is missing from the map — that keeps match ingestion working even when
 * CommunityDragon is unreachable.
 */
export async function getTftNameMaps(): Promise<TftNameMaps | null> {
    if (memoryMaps) return memoryMaps;
    if (inflight) return inflight;

    inflight = (async () => {
        try {
            const cached = await getRawCache<TftNameMaps>(CACHE_KEY);
            if (cached) {
                memoryMaps = cached;
                return cached;
            }
        } catch (err) {
            console.warn('[tftData] Redis lookup for name maps failed, will try remote fetch', err);
        }

        try {
            const built = await fetchRemoteMaps();
            memoryMaps = built;
            setRawCache(CACHE_KEY, built, CACHE_TTL_SECONDS).catch((err) => {
                console.warn('[tftData] failed to persist name maps to cache', err);
            });
            return built;
        } catch (err) {
            console.warn('[tftData] failed to fetch CommunityDragon TFT data, falling back to raw ids', err);
            return null;
        }
    })();

    try {
        return await inflight;
    } finally {
        inflight = null;
    }
}

export function lookupDisplayName(
    maps: TftNameMaps | null,
    category: 'champions' | 'items' | 'traits',
    apiName: string | undefined,
    fallback: string,
): string {
    if (!apiName) return fallback;

    const entries = maps?.[category] ?? {};
    const direct = entries[apiName] ?? entries['~' + canonicalKey(apiName)];
    if (direct) return direct;

    const normalizedInput = normalizeLookupKey(apiName);
    const guess = guessDisplayName(category, apiName);
    const normalizedGuess = normalizeLookupKey(guess);

    for (const [key, resolved] of Object.entries(entries)) {
        if (key === apiName || key === guess) return resolved;

        const normalizedKey = normalizeLookupKey(key);
        if (normalizedKey && (normalizedKey === normalizedInput || normalizedKey === normalizedGuess)) {
            return resolved;
        }
    }

    return fallback;
}

// Same fuzzy-matching strategy as lookupDisplayName, but resolves an apiName
// to its CDN icon URL instead of its display name. Returns undefined (no
// fallback) when the icon can't be found — callers should hide the image
// rather than show a broken link.
export function lookupIconUrl(
    maps: TftNameMaps | null,
    category: 'champions' | 'items' | 'traits',
    apiName: string | undefined,
): string | undefined {
    if (!apiName || !maps) return undefined;

    const entries = category === 'champions' ? maps.championIcons : category === 'traits' ? maps.traitIcons : maps.itemIcons;
    const direct = entries[apiName] ?? entries['~' + canonicalKey(apiName)];
    if (direct) return direct;

    const normalizedInput = normalizeLookupKey(apiName);
    const guess = guessDisplayName(category, apiName);
    const normalizedGuess = normalizeLookupKey(guess);

    for (const [key, resolved] of Object.entries(entries)) {
        if (key === apiName || key === guess) return resolved;

        const normalizedKey = normalizeLookupKey(key);
        if (normalizedKey && (normalizedKey === normalizedInput || normalizedKey === normalizedGuess)) {
            return resolved;
        }
    }

    return undefined;
}
