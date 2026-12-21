/**
 * Best-effort regex-based display-name formatters for Riot's TFT apiName
 * ids (e.g. "TFT17_ShieldTank").
 *
 * These are only a FALLBACK for when the real name isn't available from
 * CommunityDragon (see lib/tftData.ts) — many apiNames have no textual
 * relationship to their actual in-client display name (e.g.
 * "TFT17_ShieldTank" is really called "Vanguard"), so this formatting is
 * frequently wrong. It's kept only so the app degrades gracefully instead of
 * showing raw ids when the CommunityDragon lookup is unavailable.
 */

export function formatChampionName(characterId?: string) {
    if (!characterId) return 'Unknown';
    return characterId
        .replace(/^TFT[0-9]+_/, '')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function formatItemName(itemId?: string) {
    if (!itemId) return 'Unknown Item';
    return itemId
        .replace(/^(?:TFT[0-9]*_Item_|DA_(?:[0-9]+_)?)/, '')
        .replace(/_/g, ' ')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .trim();
}

export function formatTraitName(traitId?: string) {
    if (!traitId) return 'Unknown Trait';
    return traitId
        .replace(/^(?:TFT[0-9]*_|DA_(?:[0-9]+_)?)/, '')
        .replace(/_/g, ' ')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .trim();
}

export function formatRoundLabel(round?: number) {
    if (typeof round !== 'number' || !Number.isFinite(round) || round < 1) {
        return 'Unknown';
    }

    if (round <= 4) {
        return `1-${round}`;
    }

    const stage = Math.floor((round - 5) / 7) + 2;
    const roundInStage = ((round - 5) % 7) + 1;
    return `${stage}-${roundInStage}`;
}


/**
 * Display names for TFT sets, keyed by set number. Add new sets here as they
 * ship; unknown numbers fall back to "Set N".
 */
export const TFT_SET_NAMES: Record<number, string> = {
    7: 'Dragonlands',
    8: 'Monsters Attack!',
    9: 'Runeterra Reforged',
    10: 'Remix Rumble',
    11: 'Inkborn Fables',
    12: 'Magic n\' Mayhem',
    13: 'Into the Arcane',
    14: 'Cyber City',
    15: 'K.O. Coliseum',
    16: 'Lore & Legends',
    17: 'Space Gods',
    18: 'Enchanted Wilds',
    19: 'Prismatic Tour',
};

/** "TFTSet17" / "TFTSet13_Evolved" -> "Space Gods (17)". */
export function formatSetLabel(coreName?: string) {
    const num = coreName?.match(/^TFTSet(\d+)/i)?.[1];
    if (!num) return coreName || 'Unknown set';
    const n = Number(num);
    const name = TFT_SET_NAMES[n];
    return name ? `${name} (${n})` : `Set ${n}`;
}
