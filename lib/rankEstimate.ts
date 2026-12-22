// Riot's API doesn't give per-game LP for this key, so ranked standing is
// estimated: the player records a starting rank, then each later ranked game
// moves them up or down by a typical LP amount for that placement.

export const TIERS = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond'] as const;
export const DIVISIONS = ['IV', 'III', 'II', 'I'] as const;

/** Approximate LP change for placements 1st → 8th. Real values vary with MMR and lobby. */
export const LP_BY_PLACEMENT = [35, 25, 15, 5, -5, -15, -25, -35];

const MASTER_BASE = TIERS.length * 400; // linear position where Master starts

export type RankBaseline = { tier: string; division: string; lp: number; asOf: number };
export type EstimatedPoint = { id: string; playedAt: number; placement: number; delta: number; pos: number };

export function toPosition(tier: string, division: string, lp: number): number {
  if (tier === 'Master') return MASTER_BASE + Math.max(0, lp);
  const t = Math.max(0, TIERS.indexOf(tier as (typeof TIERS)[number]));
  const d = Math.max(0, DIVISIONS.indexOf(division as (typeof DIVISIONS)[number]));
  return t * 400 + d * 100 + Math.min(99, Math.max(0, lp));
}

export function describePosition(pos: number): { tier: string; division: string; lp: number; label: string } {
  if (pos >= MASTER_BASE) {
    const lp = Math.round(pos - MASTER_BASE);
    return { tier: 'Master', division: '', lp, label: `Master · ${lp} LP` };
  }
  const t = Math.floor(pos / 400);
  const d = Math.floor((pos % 400) / 100);
  const lp = Math.round(pos % 100);
  return { tier: TIERS[t], division: DIVISIONS[d], lp, label: `${TIERS[t]} ${DIVISIONS[d]} · ${lp} LP` };
}

function applyDelta(pos: number, delta: number): number {
  const next = pos + delta;
  if (delta >= 0) return next;
  const floor = Math.floor(pos / 100) * 100;
  if (next >= floor) return next;
  // Dropped out of the division: land at 75 LP in the one below (no lower than Iron IV).
  return floor === 0 ? 0 : floor - 25;
}

/** Replays ranked games played after the baseline, oldest first. */
export function estimateRankHistory(
  matches: Array<{ id: string; queue: string; placement: number; playedAt: number }>,
  baseline: RankBaseline,
): { start: number; points: EstimatedPoint[]; current: number; peak: number } {
  const start = toPosition(baseline.tier, baseline.division, baseline.lp);
  const games = matches
    .filter((m) => m.queue === 'Ranked TFT' && m.playedAt >= baseline.asOf && m.placement >= 1 && m.placement <= 8)
    .sort((a, b) => a.playedAt - b.playedAt);
  let pos = start;
  let peak = start;
  const points = games.map((m) => {
    const delta = LP_BY_PLACEMENT[m.placement - 1];
    pos = applyDelta(pos, delta);
    peak = Math.max(peak, pos);
    return { id: m.id, playedAt: m.playedAt, placement: m.placement, delta, pos };
  });
  return { start, points, current: pos, peak };
}
