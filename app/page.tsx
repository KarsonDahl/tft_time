'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { NameFixMap } from '@/app/api/tft-names/route';
import { formatRoundLabel, formatSetLabel } from '@/lib/tftFormat';
import { buildRankTrendBySet } from '@/lib/rankTrend';
import AnalyticsTab from '@/app/components/AnalyticsTab';
import EstimatedRankCard from '@/app/components/EstimatedRankCard';

type MatchSummary = {
  id: string;
  durationMinutes: number;
  placement: number;
  queue: string;
  patch: string;
  champions: Array<{
    id: string;
    name: string;
    traits?: string[];
    items?: string[];
    itemIcons?: (string | null)[];
    icon?: string;
    tier?: number;
    rarity?: number;
    chosen?: string;
  }>;
  traits?: Array<{ name?: string; icon?: string | null; num_units?: number; style?: number; tier_current?: number; tier_total?: number }>;
  level?: number;
  goldLeft?: number;
  lastRound?: number;
  timeEliminated?: number;
  playersEliminated?: number;
  totalDamageToPlayers?: number;
  playedAt: number;
  rankedSnapshot?: RankSnapshot | null;
};

type ApiResponse = {
  summoner: string;
  region: string;
  source: 'demo' | 'riot' | 'cache';
  warning?: string;
  totalKnownGames?: number;
  summary: {
    totalGames: number;
    totalHours: number;
    averagePlacement: number;
    winRate: number;
    topChampion: string;
  };
  matches: MatchSummary[];
  isCaughtUp?: boolean;
  cachedGames?: number;
  fetchedNewGames?: number;
  uncachedRemaining?: number;
  cooldownMs?: number;
  rank?: RankSnapshot | null;
  rankHistory?: RankSnapshot[];
};

type RankSnapshot = {
  tier: string;
  rank: string;
  leaguePoints: number;
  wins: number;
  losses: number;
  capturedAt: number;
};

function placementLabel(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

function placementBadgeClass(n: number): string {
  if (n === 1) return 'bg-amber-400 text-amber-950';
  if (n === 2) return 'bg-slate-300 text-slate-800';
  if (n === 3) return 'bg-amber-700 text-amber-100';
  if (n === 4) return 'bg-emerald-500 text-emerald-950';
  if (n === 5) return 'bg-red-500 text-white';
  if (n === 6) return 'bg-red-700 text-white';
  if (n === 7) return 'bg-red-800 text-white';
  return 'bg-red-950 text-red-100';
}

function formatDuration(minutes: number): string {
  const totalSeconds = Math.round(minutes * 60);
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}

function championIconId(characterId: string): string {
  return characterId.replace(/^TFT\d+_/i, '').toLowerCase();
}

function formatPlayedAt(timestamp: number): string {
  if (!timestamp) return 'Date unavailable';
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function traitStyleClass(style?: number): string {
  if (style === 4) return 'bg-amber-400 text-amber-950'; // gold
  if (style === 3) return 'bg-rose-500 text-rose-950'; // prismatic
  if (style === 2) return 'bg-slate-300 text-slate-800';
  if (style === 1) return 'bg-amber-700 text-amber-100';
  return 'bg-base-200 text-base-content/70';
}

// Observed trait style numbering : 1=bronze, 2=silver, 3=prismatic, 4=gold.
// This differs from Riot's docs (3=gold, 4=chromatic) but matches what the live data shows.
function hexMetalClass(style?: number, unique?: boolean): string {
  if (unique) return 'hex-metal-unique';
  if (style === 4) return 'hex-metal-gold';
  if (style === 3) return 'hex-metal-prismatic';
  if (style === 2) return 'hex-metal-silver';
  if (style === 1) return 'hex-metal-bronze';
  return 'hex-metal-none';
}

// Metallic hexagon plate with an icon on top. The plate is a separate clipped
// layer so the optional count chip can overhang the edge without being cut off.
function HexBadge({ style, unique, title, src, alt, count }: { style?: number; unique?: boolean; title: string; src: string; alt: string; count?: number }) {
  return (
    <span title={title} className="relative inline-flex h-7 w-7 items-center justify-center">
      <span aria-hidden className={`hex-badge ${hexMetalClass(style, unique)}`} />
      <img
        src={src}
        alt={alt}
        className="relative h-[62%] w-[62%] object-contain drop-shadow"
        referrerPolicy="no-referrer"
        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
      />
      {count ? (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-base-100 px-1 text-[8px] font-bold leading-tight text-base-content">
          {count}
        </span>
      ) : null}
    </span>
  );
}

function tierBadgeClass(tier?: string): string {
  const normalized = (tier ?? '').toUpperCase();
  if (normalized === 'IRON') return 'bg-stone-500 text-stone-50';
  if (normalized === 'BRONZE') return 'bg-amber-800 text-amber-100';
  if (normalized === 'SILVER') return 'bg-slate-300 text-slate-800';
  if (normalized === 'GOLD') return 'bg-amber-400 text-amber-950';
  if (normalized === 'PLATINUM') return 'bg-teal-400 text-teal-950';
  if (normalized === 'EMERALD') return 'bg-emerald-500 text-emerald-950';
  if (normalized === 'DIAMOND') return 'bg-sky-400 text-sky-950';
  if (normalized === 'MASTER') return 'bg-purple-500 text-purple-50';
  if (normalized === 'GRANDMASTER') return 'bg-red-600 text-red-50';
  if (normalized === 'CHALLENGER') return 'bg-cyan-300 text-cyan-950';
  return 'bg-base-300 text-base-content/70';
}

function formatRankLabel(snapshot?: RankSnapshot | null): string {
  if (!snapshot) return 'Unranked';
  const tier = snapshot.tier.charAt(0).toUpperCase() + snapshot.tier.slice(1).toLowerCase();
  const noRankTiers = ['MASTER', 'GRANDMASTER', 'CHALLENGER'];
  const rankPart = noRankTiers.includes(snapshot.tier.toUpperCase()) ? '' : ` ${snapshot.rank}`;
  return `${tier}${rankPart} - ${snapshot.leaguePoints} LP`;
}

// Only meaningful when tier+rank are unchanged between snapshots — a
// promotion/demotion resets LP onto a different scale, so a raw LP diff
// across a tier/rank change would be misleading.
function lpDelta(current: RankSnapshot, previous?: RankSnapshot): number | null {
  if (!previous) return null;
  if (previous.tier !== current.tier || previous.rank !== current.rank) return null;
  return current.leaguePoints - previous.leaguePoints;
}

function getChampionValueScore(champion: MatchSummary['champions'][number]): number {
  return (champion.rarity ?? 1) * (champion.tier ?? 1);
}

// Star count colors: 1★ = plain/no color, 2★ = silver, 3★ = gold, 4★ = green.
function starColorClass(tier: number): string {
  if (tier >= 4) return 'text-emerald-400';
  if (tier === 3) return 'text-amber-400';
  if (tier === 2) return 'text-slate-300';
  return 'text-base-content/40';
}

function starCount(tier?: number): number {
  return Math.max(1, tier ?? 1);
}

export default function Home() {
  const [summoner, setSummoner] = useState('kasron#117');
  const [region, setRegion] = useState('na1');
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Ready to load your TFT stats.');
  const [error, setError] = useState('');
  const [data, setData] = useState<ApiResponse | null>(null);
  const [selectedSets, setSelectedSets] = useState<string[]>([]);
  const [activeRankTab, setActiveRankTab] = useState<'history' | 'trend'>('history');
  const [pageView, setPageView] = useState<'overview' | 'analytics'>('overview');
  const [historyLimit, setHistoryLimit] = useState<10 | 25 | 50>(10);
  const [trackingMore, setTrackingMore] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [nameFixMap, setNameFixMap] = useState<NameFixMap | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  // Tracks which account (region+summoner) the set filter was last defaulted
  // for, so switching to the current set only happens once per fresh account
  // load — not every time the same account's data is refreshed.
  const initializedAccountRef = useRef<string | null>(null);

  // Older cached matches stored regex-guessed names (e.g. "Shield Tank")
  // instead of the real CommunityDragon display name ("Vanguard"). This map
  // corrects those on display only, without touching the cached data.
  useEffect(() => {
    let cancelled = false;
    fetch('/api/tft-names')
      .then((res) => (res.ok ? (res.json() as Promise<NameFixMap>) : null))
      .then((json) => {
        if (!cancelled && json) setNameFixMap(json);
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, []);

  function normalizeLookupKey(value?: string): string {
    return (value ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function fixName(category: keyof NameFixMap, value?: string): string {
    if (!value) return value ?? '';

    const direct = nameFixMap?.[category]?.[value];
    if (direct) return direct;

    const normalizedValue = normalizeLookupKey(value);
    if (!normalizedValue) return value;

    const match = Object.entries(nameFixMap?.[category] ?? {}).find(([key]) => normalizeLookupKey(key) === normalizedValue);
    return match?.[1] ?? value;
  }

  async function loadStats(mode: 'auto' | 'fetch-missing' | 'refresh' = 'auto') {
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setLoading(true);
    setError('');
    setStatusMessage(mode === 'auto' ? 'Checking cached stats…' : 'Checking Riot for new games…');

    try {
      setTrackingMore(mode === 'fetch-missing');
      const response = await fetch(`/api/riot?summoner=${encodeURIComponent(summoner)}&region=${encodeURIComponent(region)}&mode=${mode}`, {
        cache: 'no-store',
      });

      setStatusMessage('Loading match history…');
      const json = (await response.json()) as ApiResponse & { error?: string };
      if (!response.ok || json.error) {
        const message = json.error ?? 'Unable to load Riot stats right now.';
        const isForbidden = message.toLowerCase().includes('403') || message.toLowerCase().includes('forbidden');
        throw new Error(
          isForbidden
            ? 'Riot rejected this request (403 Forbidden). The API key may be invalid, expired, or not authorized for this region. Regenerate the key and redeploy the app, then try again.'
            : message,
        );
      }

      setStatusMessage('Compiling your TFT stats…');
      setData(json);
      setStatusMessage('Stats ready.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      setStatusMessage('Unable to finish the request.');
    } finally {
      setLoading(false);
      setTrackingMore(false);
    }
  }

  async function resetCache() {
    if (!summoner) return;
    setLoading(true);
    setError('');
    setStatusMessage('Clearing the 10 most recent cached matches…');

    try {
      const response = await fetch(`/api/riot/clear-cache?summoner=${encodeURIComponent(summoner)}&region=${encodeURIComponent(region)}`, {
        cache: 'no-store',
      });
      const json = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !json.ok) {
        throw new Error(json.error ?? 'Unable to clear cache.');
      }
      setStatusMessage('Recent matches cleared. Re-fetching them from Riot…');
      await loadStats('fetch-missing');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      setStatusMessage('Unable to clear the cache.');
    } finally {
      setLoading(false);
    }
  }

  function formatSummonerLabel(value: string) {
    return value.replace(/#/, ' #');
  }

  function cacheStatusMessage(data: ApiResponse | null) {
    if (!data) return 'No stats loaded yet.';

    if (data.source === 'cache') {
      return 'Served straight from the Redis cache — Riot API was not called.';
    }

    if (data.isCaughtUp) {
      return 'History is caught up — all currently available games are cached.';
    }

    const remaining = data.uncachedRemaining ?? 0;
    return remaining > 0
      ? `More games are still being fetched from Riot (${remaining} unseen match${remaining === 1 ? '' : 'es'} remaining).`
      : 'Checking for newly available games…';
  }

  useEffect(() => {
    if (!data || !data.uncachedRemaining || data.uncachedRemaining <= 0 || loading) {
      setCooldownSeconds(0);
      return;
    }

    const delay = Math.max(data.cooldownMs ?? 2100, 2100);
    setCooldownSeconds(Math.ceil(delay / 1000));

    if (retryTimerRef.current) return;

    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      // Use 'refresh' (not 'auto') so this continuation keeps talking to Riot
      // to finish a multi-page backfill instead of being short-circuited by
      // the cache-first check that 'auto' does once data already exists.
      void loadStats('refresh');
    }, delay);

    return () => {
      if (retryTimerRef.current) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [data, loading]);

  const setSummaries = useMemo(() => {
    if (!data?.matches?.length) return [];

    const grouped = new Map<string, { patch: string; totalGames: number; totalMinutes: number; topChampion: string; counts: Map<string, number> }>();

    for (const match of data.matches) {
      const patch = match.patch || 'Unknown set';
      const bucket = grouped.get(patch) ?? { patch, totalGames: 0, totalMinutes: 0, topChampion: 'Unknown', counts: new Map<string, number>() };
      bucket.totalGames += 1;
      bucket.totalMinutes += match.durationMinutes;
      for (const champ of match.champions) {
        bucket.counts.set(champ.name, (bucket.counts.get(champ.name) ?? 0) + 1);
      }
      bucket.topChampion = [...bucket.counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Unknown';
      grouped.set(patch, bucket);
    }

    return [...grouped.values()].map((entry) => ({
      patch: entry.patch,
      totalGames: entry.totalGames,
      totalHours: entry.totalMinutes / 60,
      topChampion: entry.topChampion,
    }));
  }, [data]);

  useEffect(() => {
    if (!setSummaries.length || !data) {
      setSelectedSets([]);
      initializedAccountRef.current = null;
      return;
    }

    const accountKey = `${data.region}:${data.summoner}`.toLowerCase();
    const available = setSummaries.map((entry) => entry.patch);

    if (initializedAccountRef.current !== accountKey) {
      // First time loading this account's data — default to only the current
      // set (the one the most recently played match belongs to) instead of
      // showing every set the player has ever played.
      initializedAccountRef.current = accountKey;
      const latestMatch = [...data.matches].sort((a, b) => b.playedAt - a.playedAt)[0];
      const currentSetPatch = latestMatch?.patch || available[0];
      setSelectedSets(currentSetPatch ? [currentSetPatch] : available);
      return;
    }

    setSelectedSets((current) => {
      const valid = current.filter((patch) => available.includes(patch));
      return valid.length ? valid : available;
    });
  }, [setSummaries, data]);

  const filteredMatches = useMemo(() => {
    if (!data?.matches?.length) return [];
    if (!selectedSets.length) return [];
    return data.matches.filter((match) => selectedSets.includes(match.patch || 'Unknown set'));
  }, [data, selectedSets]);

  const filteredSummary = useMemo(() => {
    if (!filteredMatches.length) return null;

    const totalMinutes = filteredMatches.reduce((sum, match) => sum + match.durationMinutes, 0);
    const totalPlacement = filteredMatches.reduce((sum, match) => sum + match.placement, 0);
    const wins = filteredMatches.filter((match) => match.placement === 1).length;

    return {
      totalGames: filteredMatches.length,
      totalHours: totalMinutes / 60,
      averagePlacement: totalPlacement / filteredMatches.length,
      winRate: (wins / filteredMatches.length) * 100,
      topChampion: (() => {
        const counts = new Map<string, number>();
        for (const match of filteredMatches) {
          for (const champ of match.champions) {
            counts.set(champ.name, (counts.get(champ.name) ?? 0) + 1);
          }
        }
        return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Unknown';
      })(),
    };
  }, [filteredMatches]);

  const rankedTrendBySet = useMemo(() => {
    if (!data?.matches?.length) return [];
    return buildRankTrendBySet(data.matches, data.rankHistory ?? [], selectedSets);
  }, [data, selectedSets]);

  const hasRankedHistory = Boolean(data?.rank || (data?.rankHistory?.length ?? 0) > 0 || rankedTrendBySet.length);

  const summaryCards = useMemo(
    () => [
      ['Total Hours', data?.summary.totalHours.toFixed(1) ?? '0.0'],
      ['Games Tracked', data
        ? (data.totalKnownGames && data.totalKnownGames > data.summary.totalGames
          ? `${data.summary.totalGames} / ${data.totalKnownGames}`
          : String(data.summary.totalGames))
        : '0'],
      ['Average Placement', data ? data.summary.averagePlacement.toFixed(2) : '—'],
      ['Win Rate', data ? `${data.summary.winRate.toFixed(1)}%` : '—'],
    ],
    [data],
  );

  const hasMoreMatchesToAdd = Boolean(data && (data.totalKnownGames ?? 0) > (data.summary?.totalGames ?? 0));

  const setFilter = setSummaries.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm font-semibold">Set breakdown</p>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    onClick={() => setSelectedSets(setSummaries.map((entry) => entry.patch))}
                  >
                    All sets
                  </button>
                </div>
                <p className="text-xs text-base-content/60">Choose one or more sets to filter the session list and analytics.</p>
                <div className="flex flex-wrap gap-2">
                  {setSummaries.map((entry) => {
                    const checked = selectedSets.includes(entry.patch);
                    return (
                      <label key={entry.patch} className="flex cursor-pointer items-center gap-2 rounded-full border border-base-300 bg-base-200 px-3 py-2 text-xs font-medium text-base-content/80">
                        <input
                          type="checkbox"
                          className="checkbox checkbox-xs"
                          checked={checked}
                          onChange={() =>
                            setSelectedSets((current) =>
                              current.includes(entry.patch)
                                ? current.filter((patch) => patch !== entry.patch)
                                : [...current, entry.patch],
                            )
                          }
                        />
                        {formatSetLabel(entry.patch)} ({entry.totalGames})
                      </label>
                    );
                  })}
                </div>
              </div>
  ) : null;

  const rankedHistoryCard = hasRankedHistory ? (
          <article className="rounded-3xl bg-base-100 p-6 shadow-xl">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h2 className="text-xl font-semibold">Ranked History</h2>
                <p className="mt-1 text-sm text-base-content/70">
                  Track the latest standing for each set independently and compare it against past peak ranks.
                </p>
              </div>
              <div role="tablist" className="tabs tabs-boxed">
                <button
                  type="button"
                  className={`tab ${activeRankTab === 'history' ? 'tab-active' : ''}`}
                  onClick={() => setActiveRankTab('history')}
                >
                  History
                </button>
                <button
                  type="button"
                  className={`tab ${activeRankTab === 'trend' ? 'tab-active' : ''}`}
                  onClick={() => setActiveRankTab('trend')}
                >
                  Trend
                </button>
              </div>
            </div>

            {activeRankTab === 'history' ? (
              <div className="mt-6 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
                <div className="rounded-2xl border border-base-300 bg-base-200/70 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold">Current standing</p>
                      <p className="text-xs text-base-content/60">The latest ranked snapshot from Riot for your account.</p>
                    </div>
                    {data?.rank ? (
                      <span className={`rounded-full px-3 py-1.5 text-sm font-bold ${tierBadgeClass(data.rank.tier)}`}>
                        {formatRankLabel(data.rank)}
                      </span>
                    ) : (
                      <span className="rounded-full bg-base-300 px-3 py-1.5 text-sm font-semibold text-base-content/70">
                        Unranked
                      </span>
                    )}
                  </div>

                  {data?.rankHistory && data.rankHistory.length > 1 ? (
                    <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
                      {[...data.rankHistory]
                        .reverse()
                        .map((snapshot, idx, reversed) => {
                          const previous = reversed[idx + 1];
                          const delta = lpDelta(snapshot, previous);
                          return (
                            <div key={`${snapshot.capturedAt}-${snapshot.tier}-${snapshot.rank}`} className="flex items-center justify-between rounded-xl border border-base-300 bg-base-100 px-3 py-2 text-sm">
                              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tierBadgeClass(snapshot.tier)}`}>
                                {formatRankLabel(snapshot)}
                              </span>
                              <span className="text-xs text-base-content/60">{formatPlayedAt(snapshot.capturedAt)}</span>
                              {delta === null ? (
                                <span className="text-xs font-semibold text-base-content/60">—</span>
                              ) : (
                                <span className={`text-xs font-semibold ${delta > 0 ? 'text-emerald-500' : delta < 0 ? 'text-red-500' : 'text-base-content/60'}`}>
                                  {delta > 0 ? `+${delta}` : delta} LP
                                </span>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-base-content/60">Ranked snapshots will appear here after Riot returns a league standing.</p>
                  )}
                </div>

                <div className="rounded-2xl border border-base-300 bg-base-200/70 p-4">
                  <p className="text-sm font-semibold">Past peak ranks</p>
                  <p className="mt-1 text-xs text-base-content/60">Each set is tracked independently by the latest ranked snapshot available for each match in that set.</p>
                  {rankedTrendBySet.length ? (
                    <div className="mt-4 space-y-3">
                      {rankedTrendBySet.map((group) => {
                        const peakSnapshot = group.peak?.snapshot;
                        return (
                          <div key={group.patch} className="rounded-xl border border-base-300 bg-base-100 px-3 py-3">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <span className="text-sm font-semibold">{formatSetLabel(group.patch)}</span>
                              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tierBadgeClass(peakSnapshot?.tier)}`}>
                                {peakSnapshot ? formatRankLabel(peakSnapshot) : 'Unranked'}
                              </span>
                            </div>
                            <p className="mt-2 text-xs text-base-content/60">
                              {group.peak ? `Peak reached on ${formatPlayedAt(group.peak.playedAt)}` : 'No ranked snapshot found for this set yet.'}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-base-content/60">No set-specific ranked history is available yet.</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-6 space-y-5">
                {rankedTrendBySet.length ? (
                  rankedTrendBySet.map((group) => {
                    const maxScore = Math.max(...group.points.map((point: { score?: number }) => point.score ?? 0), 0);
                    return (
                      <div key={group.patch} className="rounded-2xl border border-base-300 bg-base-200/70 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold">{formatSetLabel(group.patch)}</p>
                            <p className="text-xs text-base-content/60">Per-match ranked standing for this set.</p>
                          </div>
                          <span className="text-xs font-medium text-base-content/70">
                            Peak {group.peak?.snapshot ? formatRankLabel(group.peak.snapshot) : 'Unranked'}
                          </span>
                        </div>
                        <div className="mt-4 flex items-end gap-2 overflow-x-auto pb-2">
                          {group.points.map((point: { snapshot?: RankSnapshot | null; score?: number; id: string; playedAt: number }) => {
                            const snapshot = point.snapshot;
                            const height = maxScore > 0 ? Math.max(12, ((point.score ?? 0) / maxScore) * 100) : 12;
                            return (
                              <div key={point.id} className="flex min-w-[3.5rem] flex-1 flex-col items-center gap-2">
                                <div className="flex h-32 w-full items-end justify-center rounded-xl bg-base-100 p-1">
                                  <div className={`w-full rounded-lg ${snapshot ? tierBadgeClass(snapshot.tier).split(' ')[0] : 'bg-base-300'}`} style={{ height: `${height}%` }} />
                                </div>
                                <div className="text-center">
                                  <p className="text-[10px] font-semibold">{formatPlayedAt(point.playedAt)}</p>
                                  <p className="mt-1 text-[10px] text-base-content/60">
                                    {snapshot ? formatRankLabel(snapshot) : 'Unranked'}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-sm text-base-content/60">No ranked trend data is available for the current set selection yet.</p>
                )}
              </div>
            )}
          </article>
  ) : null;

  const topChampionCard = (
    <article className="rounded-3xl bg-base-100 p-6 shadow-xl">
      <h3 className="text-lg font-semibold">Top champion</h3>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-base-300 bg-base-200 p-4">
          <p className="text-xs text-base-content/60">Selected sets</p>
          <p className="mt-1 text-lg font-semibold">{filteredSummary?.topChampion ?? '—'}</p>
        </div>
        <div className="rounded-2xl border border-base-300 bg-base-200 p-4">
          <p className="text-xs text-base-content/60">All time</p>
          <p className="mt-1 text-lg font-semibold">{data?.summary.topChampion ?? 'Waiting for a search result…'}</p>
        </div>
      </div>
    </article>
  );

  return (
    <main className="min-h-screen bg-base-200 text-base-content">
      <section className="mx-auto flex min-h-screen max-w-7xl flex-col gap-8 px-6 py-10 lg:px-10">
        <header className="rounded-3xl bg-base-100 p-8 shadow-xl">
          <p className="text-sm uppercase tracking-[0.35em] text-primary">TFT Time</p>
          <h1 className="mt-3 text-4xl font-black md:text-5xl">Track your TFT hours, placements, and progress.</h1>
          <p className="mt-4 max-w-3xl text-base-content/80">
            This dashboard now loads a Riot stats response through the app route, with a demo fallback until your API key is configured.
          </p>
        </header>

        <article className="rounded-3xl bg-base-100 p-6 shadow-xl">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Search TFT stats</h2>
              <p className="text-sm text-base-content/70">Enter a summoner name to pull the latest time-based summary.</p>
            </div>
            <div className="flex flex-col gap-3 lg:flex-row">
              <input
                value={summoner}
                onChange={(event) => setSummoner(event.target.value)}
                className="input input-bordered w-full lg:w-80"
                placeholder="Summoner name"
              />
              <select
                value={region}
                onChange={(event) => setRegion(event.target.value)}
                className="select select-bordered w-full lg:w-40"
              >
                <option value="na1">NA</option>
                <option value="euw1">EUW</option>
                <option value="eun1">EUNE</option>
                <option value="kr">KR</option>
                <option value="jp1">JP</option>
                <option value="br1">BR</option>
                <option value="la1">LAN</option>
                <option value="la2">LAS</option>
                <option value="oc1">OC</option>
                <option value="tr1">TR</option>
                <option value="ru">RU</option>
              </select>
              <button className="btn btn-primary" onClick={() => void loadStats('auto')} disabled={loading}>
                {loading ? 'Loading…' : 'Load stats'}
              </button>
              <button className="btn btn-outline btn-warning" onClick={() => void resetCache()} disabled={loading}>
                {loading ? 'Clearing…' : 'Reset last 10'}
              </button>
              {hasMoreMatchesToAdd ? (
                <button
                  className="btn btn-outline btn-secondary"
                  onClick={() => void loadStats('fetch-missing')}
                  disabled={loading || !data}
                >
                  {trackingMore ? 'Adding matches…' : 'Add new matches'}
                </button>
              ) : (
                <button
                  className="btn btn-outline"
                  onClick={() => void loadStats('refresh')}
                  disabled={loading}
                  title="Ask Riot for brand-new games beyond what's cached"
                >
                  Check Riot for new games
                </button>
              )}
            </div>
          </div>
          {error ? <p className="mt-4 text-sm text-error">{error}</p> : null}
          <p className="mt-3 text-sm text-base-content/70">{loading ? 'Status: ' + statusMessage : statusMessage}</p>
        </article>

        <div role="tablist" className="tabs tabs-boxed w-fit bg-base-100 shadow">
          {([['overview', 'Overview'], ['analytics', 'Analytics']] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={pageView === key}
              className={`tab ${pageView === key ? 'tab-active' : ''}`}
              onClick={() => setPageView(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {pageView === 'analytics' ? (
          <>
            <article className="rounded-3xl bg-base-100 p-6 shadow-xl">
              {setFilter ?? <p className="text-sm text-base-content/70">Load stats to choose sets.</p>}
            </article>
            {topChampionCard}
            <EstimatedRankCard matches={data?.matches ?? []} />
            {rankedHistoryCard}
            <AnalyticsTab matches={filteredMatches} />
          </>
        ) : (
          <>
        <section className="grid gap-6 md:grid-cols-2 xl:grid-cols-5">
          {summaryCards.map(([label, value]) => (
            <article key={label} className="rounded-3xl bg-base-100 p-6 shadow-xl">
              <p className="text-sm text-base-content/70">{label}</p>
              <p className="mt-3 text-3xl font-bold">{value}</p>
            </article>
          ))}
          <article className="rounded-3xl bg-base-100 p-6 shadow-xl">
            <p className="text-sm text-base-content/70">Current Rank</p>
            <p className="mt-3">
              {data?.rank ? (
                <span className={`rounded-full px-3 py-1.5 text-lg font-bold ${tierBadgeClass(data.rank.tier)}`}>
                  {formatRankLabel(data.rank)}
                </span>
              ) : (
                <span className="rounded-full bg-base-300 px-3 py-1.5 text-lg font-semibold text-base-content/70">Unranked</span>
              )}
            </p>
          </article>
        </section>

        <section className="flex flex-col gap-6">
          {setFilter ? (
            <article className="rounded-3xl bg-base-100 p-6 shadow-xl">{setFilter}</article>
          ) : null}

          <article className="rounded-3xl bg-base-100 p-6 shadow-xl">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-xl font-semibold">Recent TFT Sessions</h2>
              <span className="badge badge-secondary">{data?.source ?? 'demo'}</span>
            </div>
            <p className="mt-2 text-sm text-base-content/70">
              {data ? `${formatSummonerLabel(data.summoner)} • ${data.region.toUpperCase()}` : 'No stats loaded yet.'}
            </p>
            {data?.warning ? (
              <p className="mt-2 text-xs text-warning">{data.warning}</p>
            ) : null}
            <p className="mt-2 text-xs text-base-content/60">{cacheStatusMessage(data)}</p>
            {cooldownSeconds > 0 ? (
              <p className="mt-2 text-xs text-base-content/60">Cooldown: next backfill in {cooldownSeconds} second{cooldownSeconds === 1 ? '' : 's'}.</p>
            ) : null}
            <p className="mt-2 text-xs text-base-content/60">
              {selectedSets.length
                ? `Showing ${Math.min(historyLimit, filteredMatches.length)} of ${data?.matches?.length ?? 0} games for ${selectedSets.map(formatSetLabel).join(', ')}.`
                : 'Select one or more sets to view recent matches.'}
            </p>
            <div role="tablist" className="tabs tabs-boxed mt-4 w-fit">
              {([10, 25, 50] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="tab"
                  aria-selected={historyLimit === n}
                  className={`tab ${historyLimit === n ? 'tab-active' : ''}`}
                  onClick={() => setHistoryLimit(n)}
                >
                  Last {n}
                </button>
              ))}
            </div>
            <div className="mt-4 space-y-2">
              {selectedSets.length ? (
                filteredMatches.slice(0, historyLimit).map((match) => (
                  <div key={match.id} className="flex items-stretch gap-4 rounded-2xl border border-base-300 p-4">
                    <div className={`flex w-14 shrink-0 flex-col items-center justify-center self-stretch rounded-xl text-sm font-black ${placementBadgeClass(match.placement)}`}>
                      <span className="text-lg leading-none">{match.placement}</span>
                      <span className="text-xs font-semibold opacity-80">{placementLabel(match.placement).slice(1)}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">{match.queue} · {formatSetLabel(match.patch)}</span>
                          {match.rankedSnapshot ? (
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tierBadgeClass(match.rankedSnapshot.tier)}`}>
                              {formatRankLabel(match.rankedSnapshot)}
                            </span>
                          ) : null}
                        </div>
                        <span className="shrink-0 text-sm tabular-nums text-base-content/60">{formatDuration(match.durationMinutes)}</span>
                      </div>
                      <p className="mt-1 text-xs text-base-content/60">Played {formatPlayedAt(match.playedAt)}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {[...match.champions]
                          .sort((a, b) => getChampionValueScore(b) - getChampionValueScore(a))
                          .map((champ) => {
                            const fixedChampName = fixName('champions', champ.name);
                            const stars = starCount(champ.tier);
                            const itemSlots = Math.max(3, champ.items?.length ?? 0);
                            return (
                              <div
                                key={champ.id || champ.name}
                                className="flex w-16 shrink-0 flex-col items-center gap-1 rounded-md bg-base-200 px-1 py-1.5 text-center text-xs text-base-content/80"
                              >
                                <div className="relative">
                                  {champ.id && (
                                    <img
                                      src={champ.icon ?? `https://cdn.communitydragon.org/latest/champion/${championIconId(champ.id)}/square.png`}
                                      alt={fixedChampName}
                                      className="h-9 w-9 rounded-md object-cover"
                                      referrerPolicy="no-referrer"
                                      onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                                    />
                                  )}
                                  {champ.chosen ? (
                                    <span className="absolute -right-1 -top-1 text-primary" title="Chosen unit">★</span>
                                  ) : null}
                                </div>
                                <span className="line-clamp-1 w-full text-[9px] font-medium leading-tight" title={fixedChampName}>
                                  {fixedChampName}
                                </span>
                                <div className="flex gap-0.5" title={`${stars} star unit`}>
                                  {Array.from({ length: stars }).map((_, i) => (
                                    <span key={i} className={`text-[10px] leading-none ${starColorClass(stars)}`}>★</span>
                                  ))}
                                </div>
                                <div className="flex gap-0.5">
                                  {Array.from({ length: itemSlots }).map((_, idx) => {
                                    const item = champ.items?.[idx];
                                    const iconSrc = champ.itemIcons?.[idx];
                                    if (item && iconSrc) {
                                      return (
                                        <img
                                          key={`${champ.id || champ.name}-item-${idx}`}
                                          src={iconSrc}
                                          alt=""
                                          title={fixName('items', item)}
                                          className="h-4 w-4 rounded-sm object-cover"
                                          referrerPolicy="no-referrer"
                                          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                                        />
                                      );
                                    }
                                    if (item) {
                                      return (
                                        <span
                                          key={`${champ.id || champ.name}-item-${idx}`}
                                          title={fixName('items', item)}
                                          className="h-4 w-4 rounded-sm bg-base-300 text-[7px] leading-4 text-base-content/70"
                                        >
                                          •
                                        </span>
                                      );
                                    }
                                    return (
                                      <span
                                        key={`${champ.id || champ.name}-item-${idx}`}
                                        className="h-4 w-4 rounded-sm border border-dashed border-base-content/20"
                                      />
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                      </div>
                      {match.traits && match.traits.some((t) => (t.tier_current ?? 0) > 0) ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {[...match.traits]
                            .filter((t) => (t.tier_current ?? 0) > 0)
                            .sort((a, b) => {
                              // "Unique" traits only ever have a single tier (no
                              // scaling breakpoints) — they carry no comparable
                              // magnitude, so they're always sorted after every
                              // trait that does scale, regardless of unit count.
                              const aUnique = (a.tier_total ?? 0) <= 1;
                              const bUnique = (b.tier_total ?? 0) <= 1;
                              if (aUnique !== bUnique) return aUnique ? 1 : -1;

                              const tierDiff = (b.tier_current ?? 0) - (a.tier_current ?? 0);
                              if (tierDiff !== 0) return tierDiff;
                              return (b.num_units ?? 0) - (a.num_units ?? 0);
                            })
                            .map((t) => {
                              const fixedTraitName = fixName('traits', t.name);
                              // Single-tier ("unique") traits get their own red look instead of
                              // whatever bronze/silver/gold style Riot reports for them.
                              const isUnique = typeof t.tier_total === 'number' && t.tier_total <= 1;
                              if (t.icon) {
                                return (
                                  <HexBadge
                                    key={t.name}
                                    style={t.style}
                                    unique={isUnique}
                                    title={`${fixedTraitName}${t.num_units ? ` (${t.num_units})` : ''}`}
                                    src={t.icon}
                                    alt={fixedTraitName}
                                    count={t.num_units}
                                  />
                                );
                              }
                              return (
                                <span key={t.name} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${isUnique ? 'bg-red-600 text-red-50' : traitStyleClass(t.style)}`}>
                                  {fixedTraitName}{t.num_units ? ` ${t.num_units}` : ''}
                                </span>
                              );
                            })}
                        </div>
                      ) : null}
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-base-content/60">
                        {typeof match.level === 'number' ? <span>Level {match.level}</span> : null}
                        {typeof match.lastRound === 'number' ? <span>Survived to {formatRoundLabel(match.lastRound)}</span> : null}
                        {typeof match.goldLeft === 'number' ? <span>{match.goldLeft} gold left</span> : null}
                      </div>
                    </div>
                  </div>
                ))
              ) : null}
            </div>
          </article>

        </section>
          </>
        )}
      </section>
    </main>
  );
}
