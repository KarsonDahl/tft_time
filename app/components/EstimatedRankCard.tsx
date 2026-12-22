'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  DIVISIONS,
  LP_BY_PLACEMENT,
  TIERS,
  describePosition,
  estimateRankHistory,
  type RankBaseline,
} from '@/lib/rankEstimate';

const STORAGE_KEY = 'tft-rank-baseline';
const TIER_OPTIONS = [...TIERS, 'Master'];

const TIER_COLORS: Record<string, string> = {
  Iron: '#78716c',
  Bronze: '#b45309',
  Silver: '#94a3b8',
  Gold: '#eab308',
  Platinum: '#2dd4bf',
  Emerald: '#10b981',
  Diamond: '#60a5fa',
  Master: '#c084fc',
};

type Match = { id: string; queue: string; placement: number; playedAt: number };

const dateInputValue = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const startOfDay = (value: string) => {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

function load(): RankBaseline | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as RankBaseline) : null;
  } catch {
    return null;
  }
}

export default function EstimatedRankCard({ matches }: { matches: Match[] }) {
  const [baseline, setBaseline] = useState<RankBaseline | null>(null);
  const [editing, setEditing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [tier, setTier] = useState('Gold');
  const [division, setDivision] = useState('IV');
  const [lp, setLp] = useState('0');
  const [date, setDate] = useState(dateInputValue(Date.now()));

  useEffect(() => {
    const saved = load();
    if (saved) {
      setBaseline(saved);
      setTier(saved.tier);
      setDivision(saved.division || 'IV');
      setLp(String(saved.lp));
      setDate(dateInputValue(saved.asOf));
    } else {
      setEditing(true);
    }
    setLoaded(true);
  }, []);

  const result = useMemo(() => (baseline ? estimateRankHistory(matches, baseline) : null), [matches, baseline]);

  function save() {
    const next: RankBaseline = {
      tier,
      division: tier === 'Master' ? '' : division,
      lp: Math.max(0, Number(lp) || 0),
      asOf: startOfDay(date),
    };
    setBaseline(next);
    setEditing(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: estimate still works for this session */
    }
  }

  if (!loaded) return null;

  const current = result ? describePosition(result.current) : null;
  const peak = result ? describePosition(result.peak) : null;
  const recent = result ? result.points.slice(-10) : [];
  const recentDelta = recent.reduce((sum, p) => sum + p.delta, 0);

  return (
    <article className="rounded-3xl bg-base-100 p-6 shadow-xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">Estimated rank</h3>
          <p className="mt-1 text-xs text-base-content/60">
            Riot doesn&apos;t provide LP for this API key, so this is an estimate: ranked games after your starting rank move you by a typical LP amount for each placement
            ({LP_BY_PLACEMENT.map((v) => (v > 0 ? `+${v}` : v)).join(', ')} for 1st–8th). Re-enter your real rank any time to correct drift.
          </p>
        </div>
        {baseline && !editing ? (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(true)}>
            Set rank
          </button>
        ) : null}
      </div>

      {editing ? (
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="form-control text-xs">
            <span className="mb-1 text-base-content/60">Tier</span>
            <select className="select select-bordered select-sm" value={tier} onChange={(e) => setTier(e.target.value)}>
              {TIER_OPTIONS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          {tier !== 'Master' ? (
            <label className="form-control text-xs">
              <span className="mb-1 text-base-content/60">Division</span>
              <select className="select select-bordered select-sm" value={division} onChange={(e) => setDivision(e.target.value)}>
                {DIVISIONS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="form-control text-xs">
            <span className="mb-1 text-base-content/60">LP</span>
            <input className="input input-bordered input-sm w-20" type="number" min={0} value={lp} onChange={(e) => setLp(e.target.value)} />
          </label>
          <label className="form-control text-xs">
            <span className="mb-1 text-base-content/60">As of the start of</span>
            <input className="input input-bordered input-sm" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-sm btn-primary">
            Save
          </button>
          {baseline ? (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
          ) : null}
        </form>
      ) : null}

      {result && current && peak ? (
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="col-span-2 rounded-2xl border border-base-300 bg-base-200 p-4">
            <p className="text-xs text-base-content/60">Estimated now</p>
            <p className="mt-1 text-2xl font-bold" style={{ color: TIER_COLORS[current.tier] }}>
              {current.label}
            </p>
          </div>
          <div className="rounded-2xl border border-base-300 bg-base-200 p-4">
            <p className="text-xs text-base-content/60">Ranked games counted</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{result.points.length}</p>
          </div>
          <div className="rounded-2xl border border-base-300 bg-base-200 p-4">
            <p className="text-xs text-base-content/60">Last {recent.length || 10} games</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${recentDelta > 0 ? 'text-emerald-500' : recentDelta < 0 ? 'text-red-500' : ''}`}>
              {recentDelta > 0 ? `+${recentDelta}` : recentDelta} LP
            </p>
          </div>
          <p className="col-span-2 text-xs text-base-content/60 md:col-span-4">Peak since start: {peak.label}</p>
        </div>
      ) : null}

      {result && result.points.length >= 1 ? <RankLine start={result.start} points={result.points} /> : null}
    </article>
  );
}

function RankLine({ start, points }: { start: number; points: Array<{ pos: number; placement: number; id: string }> }) {
  const series = [start, ...points.map((p) => p.pos)];
  const lo = Math.min(...series);
  const hi = Math.max(...series);
  const span = Math.max(50, hi - lo);
  const W = 640;
  const H = 160;
  const pad = { l: 8, r: 8, t: 10, b: 10 };
  const x = (i: number) => pad.l + (i / Math.max(1, series.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / span) * (H - pad.t - pad.b);
  const path = series.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const first = describePosition(series[0]);
  const last = describePosition(series[series.length - 1]);
  return (
    <div className="mt-5">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Estimated rank progression from ${first.label} to ${last.label}`}>
        <path d={path} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={p.id} cx={x(i + 1)} cy={y(p.pos)} r={3} fill={p.placement <= 4 ? '#22c55e' : '#ef4444'}>
            <title>{`Game ${i + 1}: ${p.placement}${['st', 'nd', 'rd'][p.placement - 1] ?? 'th'} → ${describePosition(p.pos).label}`}</title>
          </circle>
        ))}
      </svg>
      <p className="mt-1 text-[10px] text-base-content/60">Estimated LP over your ranked games, oldest to newest (green = top 4).</p>
    </div>
  );
}
