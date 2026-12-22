/**
 * Pure aggregation helpers for the Analytics tab. Everything here takes the
 * (already set-filtered) match list and returns plain data, so it can be
 * unit-tested without React.
 */

export type AnalyticsMatch = {
    id: string;
    placement: number;
    playedAt: number;
    durationMinutes: number;
    level?: number;
    lastRound?: number;
    goldLeft?: number;
    champions: Array<{ id: string; name: string; icon?: string }>;
    traits?: Array<{ name?: string; icon?: string | null; tier_current?: number }>;
};

export const isTop4 = (placement: number) => placement >= 1 && placement <= 4;

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

// ── Placement ────────────────────────────────────────────────────────────────

export type PlacementStats = {
    games: number;
    avgPlacement: number;
    top4Rate: number; // 0-100
    winRate: number; // 0-100
    /** index 0 = 1st place … index 7 = 8th place */
    distribution: number[];
};

export function placementStats(matches: AnalyticsMatch[]): PlacementStats {
    const distribution = Array<number>(8).fill(0);
    for (const m of matches) {
        if (m.placement >= 1 && m.placement <= 8) distribution[m.placement - 1] += 1;
    }
    const games = matches.length;
    return {
        games,
        avgPlacement: mean(matches.map((m) => m.placement)),
        top4Rate: games ? (matches.filter((m) => isTop4(m.placement)).length / games) * 100 : 0,
        winRate: games ? (distribution[0] / games) * 100 : 0,
        distribution,
    };
}

export type TrendPoint = { index: number; playedAt: number; placement: number; avgPlacement: number; top4Rate: number };

/** Rolling average over the previous `window` games, oldest → newest. */
export function rollingTrend(matches: AnalyticsMatch[], window = 10): TrendPoint[] {
    const sorted = [...matches].sort((a, b) => a.playedAt - b.playedAt);
    return sorted.map((m, i) => {
        const slice = sorted.slice(Math.max(0, i - window + 1), i + 1);
        return {
            index: i,
            playedAt: m.playedAt,
            placement: m.placement,
            avgPlacement: mean(slice.map((s) => s.placement)),
            top4Rate: (slice.filter((s) => isTop4(s.placement)).length / slice.length) * 100,
        };
    });
}

// ── Units and traits ─────────────────────────────────────────────────────────

export type UsageRow = { name: string; icon?: string | null; games: number; avgPlacement: number; top4Rate: number };

function usageRows(entries: Map<string, { icon?: string | null; placements: number[] }>, minGames: number, limit: number): UsageRow[] {
    return [...entries.entries()]
        .map(([name, e]) => ({
            name,
            icon: e.icon,
            games: e.placements.length,
            avgPlacement: mean(e.placements),
            top4Rate: (e.placements.filter(isTop4).length / e.placements.length) * 100,
        }))
        .filter((row) => row.games >= minGames)
        .sort((a, b) => b.games - a.games || a.avgPlacement - b.avgPlacement)
        .slice(0, limit);
}

export function topUnits(matches: AnalyticsMatch[], minGames = 2, limit = 10): UsageRow[] {
    const map = new Map<string, { icon?: string | null; placements: number[] }>();
    for (const m of matches) {
        for (const name of new Set(m.champions.map((c) => c.name))) {
            const champ = m.champions.find((c) => c.name === name);
            const entry = map.get(name) ?? { icon: champ?.icon, placements: [] };
            entry.icon ??= champ?.icon;
            entry.placements.push(m.placement);
            map.set(name, entry);
        }
    }
    return usageRows(map, minGames, limit);
}

/** Only traits that were actually active (tier_current > 0) in the game count. */
export function topTraits(matches: AnalyticsMatch[], minGames = 2, limit = 10): UsageRow[] {
    const map = new Map<string, { icon?: string | null; placements: number[] }>();
    for (const m of matches) {
        const seen = new Set<string>();
        for (const t of m.traits ?? []) {
            if (!t.name || (t.tier_current ?? 0) <= 0 || seen.has(t.name)) continue;
            seen.add(t.name);
            const entry = map.get(t.name) ?? { icon: t.icon, placements: [] };
            entry.icon ??= t.icon;
            entry.placements.push(m.placement);
            map.set(t.name, entry);
        }
    }
    return usageRows(map, minGames, limit);
}

// ── Time played ──────────────────────────────────────────────────────────────

export type TimeStats = {
    totalHours: number;
    avgGameMinutes: number;
    longestGameMinutes: number;
    /** index 0 = Sunday (Date#getDay) */
    byWeekday: Array<{ games: number; hours: number }>;
    byHour: number[]; // 24 buckets of game counts, by local start hour
    /** Last `weeks` calendar weeks (Mon-start), oldest → newest. */
    weekly: Array<{ weekStart: number; games: number; hours: number }>;
};

export function startOfWeek(timestamp: number): number {
    const d = new Date(timestamp);
    d.setHours(0, 0, 0, 0);
    const daysSinceMonday = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - daysSinceMonday);
    return d.getTime();
}

export function timeStats(matches: AnalyticsMatch[], weeks = 12): TimeStats {
    const byWeekday = Array.from({ length: 7 }, () => ({ games: 0, hours: 0 }));
    const byHour = Array<number>(24).fill(0);
    const weeklyMap = new Map<number, { games: number; hours: number }>();

    for (const m of matches) {
        if (!m.playedAt) continue;
        const d = new Date(m.playedAt);
        byWeekday[d.getDay()].games += 1;
        byWeekday[d.getDay()].hours += m.durationMinutes / 60;
        byHour[d.getHours()] += 1;
        const key = startOfWeek(m.playedAt);
        const w = weeklyMap.get(key) ?? { games: 0, hours: 0 };
        w.games += 1;
        w.hours += m.durationMinutes / 60;
        weeklyMap.set(key, w);
    }

    // Fill gaps so quiet weeks show as zero instead of disappearing.
    const weekly: TimeStats['weekly'] = [];
    const keys = [...weeklyMap.keys()];
    if (keys.length) {
        const last = Math.max(...keys);
        for (let i = weeks - 1; i >= 0; i--) {
            const d = new Date(last);
            d.setDate(d.getDate() - i * 7);
            const weekStart = startOfWeek(d.getTime());
            weekly.push({ weekStart, ...(weeklyMap.get(weekStart) ?? { games: 0, hours: 0 }) });
        }
    }

    const durations = matches.map((m) => m.durationMinutes);
    return {
        totalHours: durations.reduce((a, b) => a + b, 0) / 60,
        avgGameMinutes: mean(durations),
        longestGameMinutes: durations.length ? Math.max(...durations) : 0,
        byWeekday,
        byHour,
        weekly,
    };
}

// ── Level / round / gold ─────────────────────────────────────────────────────

export type BucketRow = { label: string; games: number; avgPlacement: number };

export type PerformanceStats = {
    avgLevel: number;
    avgLastRound: number;
    byLevel: BucketRow[];
    byGoldLeft: BucketRow[];
};

function bucketRows(matches: AnalyticsMatch[], keyOf: (m: AnalyticsMatch) => string | null, order: string[]): BucketRow[] {
    const groups = new Map<string, number[]>();
    for (const m of matches) {
        const key = keyOf(m);
        if (key === null) continue;
        groups.set(key, [...(groups.get(key) ?? []), m.placement]);
    }
    return order
        .filter((label) => groups.has(label))
        .map((label) => ({ label, games: groups.get(label)!.length, avgPlacement: mean(groups.get(label)!) }));
}

export function performanceStats(matches: AnalyticsMatch[]): PerformanceStats {
    const levels = matches.map((m) => m.level).filter((v): v is number => typeof v === 'number');
    const rounds = matches.map((m) => m.lastRound).filter((v): v is number => typeof v === 'number');

    const levelOrder = [...new Set(levels)].sort((a, b) => a - b).map((l) => `Lv ${l}`);
    const goldOrder = ['0', '1–9', '10–29', '30+'];
    const goldBucket = (m: AnalyticsMatch) => {
        if (typeof m.goldLeft !== 'number') return null;
        if (m.goldLeft <= 0) return '0';
        if (m.goldLeft < 10) return '1–9';
        if (m.goldLeft < 30) return '10–29';
        return '30+';
    };

    return {
        avgLevel: mean(levels),
        avgLastRound: mean(rounds),
        byLevel: bucketRows(matches, (m) => (typeof m.level === 'number' ? `Lv ${m.level}` : null), levelOrder),
        byGoldLeft: bucketRows(matches, goldBucket, goldOrder),
    };
}
