'use client';

import { useMemo, useState } from 'react';
import {
  performanceStats,
  placementStats,
  rollingTrend,
  startOfWeek,
  timeStats,
  topTraits,
  topUnits,
  type AnalyticsMatch,
  type BucketRow,
  type UsageRow,
} from '@/lib/analytics';
import { formatRoundLabel } from '@/lib/tftFormat';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Placement 1 (best) → 8 (worst): gold, silver, bronze, then green for 4th and fading reds for the bottom half.
const PLACEMENT_COLORS = ['#facc15', '#cbd5e1', '#cd7f32', '#4ade80', '#fca5a5', '#f87171', '#ef4444', '#b91c1c'];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'a' : 'p'}`;
const hourRange = (h: number) => `${hourLabel(h).replace(/([ap])$/, ' $1m').toUpperCase()}`;
const placementColor = (p: number) => PLACEMENT_COLORS[Math.min(8, Math.max(1, Math.round(p))) - 1];
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <article className="rounded-3xl bg-base-100 p-6 shadow-xl">
      <h3 className="text-lg font-semibold">{title}</h3>
      {subtitle ? <p className="mt-1 text-xs text-base-content/60">{subtitle}</p> : null}
      <div className="mt-4">{children}</div>
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-base-300 bg-base-200 p-4">
      <p className="text-xs text-base-content/60">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

/** Vertical bar chart. Each bar carries a native tooltip (title) and a visible value. */
function Columns({ items, format = (v: number) => String(v) }: { items: Array<{ label: string; value: number; tip: string; color?: string; segments?: number[] }>; format?: (v: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="flex h-40 items-end gap-1.5" role="img" aria-label="Bar chart">
      {items.map((item) => (
        <div key={item.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={item.tip}>
          <span className="text-[10px] tabular-nums text-base-content/60">{item.value > 0 ? format(item.value) : ''}</span>
          {item.segments ? (
            // Stacked by placement: 1st at the top, 8th at the bottom (worse = lower).
            <div
              className="flex w-full flex-col overflow-hidden rounded-t-md"
              style={{ height: `${(item.value / max) * 100}%`, minHeight: item.value > 0 ? 3 : 0 }}
            >
              {item.segments.map((amount, i) =>
                amount > 0 ? <div key={i} style={{ flexGrow: amount, flexBasis: 0, backgroundColor: PLACEMENT_COLORS[i] }} /> : null,
              )}
            </div>
          ) : (
            <div
              className={`w-full rounded-t-md ${item.color ? '' : 'bg-primary'}`}
              style={{ height: `${(item.value / max) * 100}%`, minHeight: item.value > 0 ? 3 : 0, backgroundColor: item.color }}
            />
          )}
          <span className="flex h-3 w-0 justify-center whitespace-nowrap text-[10px] text-base-content/60">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Rolling-average line chart with a hover crosshair. 1st place is at the top. */
function TrendChart({ matches }: { matches: AnalyticsMatch[] }) {
  const points = useMemo(() => rollingTrend(matches, 10), [matches]);
  const [hover, setHover] = useState<number | null>(null);

  if (points.length < 2) {
    return <p className="text-sm text-base-content/60">Play at least 2 games in the selected sets to see a trend.</p>;
  }

  const W = 640;
  const H = 220;
  const pad = { l: 32, r: 12, t: 12, b: 24 };
  const x = (i: number) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r);
  // Placement axis: 1 (top) … 8 (bottom).
  const y = (placement: number) => pad.t + ((placement - 1) / 7) * (H - pad.t - pad.b);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.avgPlacement).toFixed(1)}`).join(' ');
  const active = hover !== null ? points[hover] : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label="Rolling average placement over the last 10 games, lower is better"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const rel = ((e.clientX - rect.left) / rect.width) * W;
          const idx = Math.round(((rel - pad.l) / (W - pad.l - pad.r)) * (points.length - 1));
          setHover(Math.min(points.length - 1, Math.max(0, idx)));
        }}
      >
        {[1, 4, 8].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className={v === 4 ? 'stroke-base-content/40' : 'stroke-base-content/15'} strokeDasharray={v === 4 ? '4 4' : undefined} />
            <text x={pad.l - 6} y={y(v) + 3} textAnchor="end" className="fill-base-content/60 text-[10px]">
              {v}
            </text>
          </g>
        ))}
        <path d={path} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {/* Each game: connector to the trend (green = beat the average, red = worse) and a dot colored by placement. */}
        {points.map((p, i) => (
          <g key={i}>
            <line
              x1={x(i)}
              x2={x(i)}
              y1={y(p.placement)}
              y2={y(p.avgPlacement)}
              stroke={p.placement < p.avgPlacement ? '#22c55e' : p.placement > p.avgPlacement ? '#ef4444' : 'transparent'}
              strokeWidth={1.5}
              strokeOpacity={0.7}
            />
            <circle cx={x(i)} cy={y(p.placement)} r={3.5} fill={placementColor(p.placement)} className="stroke-base-100" strokeWidth={1} />
          </g>
        ))}
        {active ? (
          <g>
            <line x1={x(active.index)} x2={x(active.index)} y1={pad.t} y2={H - pad.b} className="stroke-base-content/30" />
            <circle cx={x(active.index)} cy={y(active.avgPlacement)} r={4} className="fill-primary stroke-base-100" strokeWidth={2} />
            <circle cx={x(active.index)} cy={y(active.placement)} r={5} fill={placementColor(active.placement)} className="stroke-base-content" strokeWidth={1.5} />
          </g>
        ) : null}
        <text x={pad.l} y={H - 6} className="fill-base-content/60 text-[10px]">oldest</text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" className="fill-base-content/60 text-[10px]">latest</text>
      </svg>
      {active ? (
        <div className="pointer-events-none absolute right-2 top-0 rounded-lg border border-base-300 bg-base-100 px-3 py-2 text-xs shadow">
          <p className="font-semibold">{new Date(active.playedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · game {active.index + 1}</p>
          <p className="tabular-nums text-base-content/70">Placement {ORDINALS[active.placement - 1] ?? active.placement}</p>
          <p className="tabular-nums text-base-content/70">Avg placement {active.avgPlacement.toFixed(2)}</p>
          <p className="tabular-nums text-base-content/70">Top 4 rate {active.top4Rate.toFixed(0)}%</p>
        </div>
      ) : null}
    </div>
  );
}

function UsageTable({ rows, emptyLabel }: { rows: UsageRow[]; emptyLabel: string }) {
  if (!rows.length) return <p className="text-sm text-base-content/60">{emptyLabel}</p>;
  const maxGames = Math.max(...rows.map((r) => r.games));
  return (
    <div className="overflow-x-auto">
      <table className="table table-sm">
        <thead>
          <tr className="text-xs text-base-content/60">
            <th>Name</th>
            <th className="text-right">Games</th>
            <th className="text-right">Avg</th>
            <th className="text-right">Top 4</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <td>
                <div className="flex items-center gap-2">
                  {row.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={row.icon}
                      alt=""
                      className="h-6 w-6 rounded object-cover"
                      referrerPolicy="no-referrer"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                    />
                  ) : null}
                  <span className="truncate text-sm">{row.name}</span>
                </div>
              </td>
              <td className="text-right">
                <div className="flex items-center justify-end gap-2">
                  <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-base-300 sm:block">
                    <div className="h-full bg-primary" style={{ width: `${(row.games / maxGames) * 100}%` }} />
                  </div>
                  <span className="tabular-nums">{row.games}</span>
                </div>
              </td>
              <td className="text-right tabular-nums">{row.avgPlacement.toFixed(2)}</td>
              <td className="text-right tabular-nums">{row.top4Rate.toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Horizontal bars of average placement (lower is better) per bucket. */
function BucketBars({ rows, emptyLabel }: { rows: BucketRow[]; emptyLabel: string }) {
  if (!rows.length) return <p className="text-sm text-base-content/60">{emptyLabel}</p>;
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-3 text-xs" title={`${row.label}: avg placement ${row.avgPlacement.toFixed(2)} over ${row.games} games`}>
          <span className="w-12 shrink-0 text-base-content/70">{row.label}</span>
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-base-300">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(row.avgPlacement / 8) * 100}%` }} />
          </div>
          <span className="w-10 shrink-0 text-right tabular-nums">{row.avgPlacement.toFixed(2)}</span>
          <span className="w-12 shrink-0 text-right tabular-nums text-base-content/50">{row.games} g</span>
        </div>
      ))}
    </div>
  );
}

export default function AnalyticsTab({ matches }: { matches: AnalyticsMatch[] }) {
  const placement = useMemo(() => placementStats(matches), [matches]);
  const units = useMemo(() => topUnits(matches), [matches]);
  const traits = useMemo(() => topTraits(matches), [matches]);
  const time = useMemo(() => timeStats(matches), [matches]);
  const perf = useMemo(() => performanceStats(matches), [matches]);
  // Per-bucket placement mix so the time charts can be colored by how those games went.
  const mix = useMemo(() => {
    const weekly = new Map<number, number[]>();
    const weekday = Array.from({ length: 7 }, () => Array<number>(8).fill(0));
    const hour = Array.from({ length: 24 }, () => Array<number>(8).fill(0));
    for (const m of matches) {
      if (!m.playedAt || m.placement < 1 || m.placement > 8) continue;
      const d = new Date(m.playedAt);
      const wk = startOfWeek(m.playedAt);
      const arr = weekly.get(wk) ?? Array<number>(8).fill(0);
      arr[m.placement - 1] += m.durationMinutes / 60;
      weekly.set(wk, arr);
      weekday[d.getDay()][m.placement - 1] += 1;
      hour[d.getHours()][m.placement - 1] += 1;
    }
    return { weekly, weekday, hour };
  }, [matches]);

  if (!matches.length) {
    return (
      <article className="rounded-3xl bg-base-100 p-6 text-sm text-base-content/70 shadow-xl">
        No games to analyze. Load stats and select at least one set above.
      </article>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Games" value={String(placement.games)} />
        <Stat label="Avg placement" value={placement.avgPlacement.toFixed(2)} />
        <Stat label="Top 4 rate" value={`${placement.top4Rate.toFixed(1)}%`} />
        <Stat label="Win rate" value={`${placement.winRate.toFixed(1)}%`} />
      </section>

      <Card title="Placement trend" subtitle="Each dot is a game, colored by placement. Lines link it to your rolling 10-game average: green if you beat it, red if you finished worse. Higher is better; the dashed line is 4th place.">
        <TrendChart matches={matches} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Placement distribution" subtitle="How often you finish in each position.">
          <Columns
            items={placement.distribution.map((count, i) => ({
              label: ORDINALS[i],
              color: placementColor(i + 1),
              value: count,
              tip: `${ORDINALS[i]}: ${count} game${count === 1 ? '' : 's'} (${placement.games ? ((count / placement.games) * 100).toFixed(0) : 0}%)`,
            }))}
          />
        </Card>

        <Card title="Level, rounds and gold" subtitle="Lower average placement is better.">
          <div className="mb-4 grid grid-cols-2 gap-3">
            <Stat label="Avg final level" value={perf.avgLevel ? perf.avgLevel.toFixed(1) : '—'} />
            <Stat label="Avg survival" value={perf.avgLastRound ? formatRoundLabel(Math.round(perf.avgLastRound)) : '—'} />
          </div>
          <p className="mb-2 text-xs font-semibold text-base-content/70">By final level</p>
          <BucketBars rows={perf.byLevel} emptyLabel="No level data in these games." />
          <p className="mb-2 mt-4 text-xs font-semibold text-base-content/70">By gold left at the end</p>
          <BucketBars rows={perf.byGoldLeft} emptyLabel="No gold data in these games." />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Most played units" subtitle="Units you've fielded at least twice, by games played.">
          <UsageTable rows={units} emptyLabel="Not enough games yet." />
        </Card>
        <Card title="Most played traits" subtitle="Only counts traits that were active at the end of the game.">
          <UsageTable rows={traits} emptyLabel="Not enough games yet." />
        </Card>
      </div>

      <Card
        title="Time played"
        subtitle={`${time.totalHours.toFixed(1)} h total · avg game ${time.avgGameMinutes.toFixed(0)} min · longest ${time.longestGameMinutes.toFixed(0)} min`}
      >
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-base-content/60">
          <span>Bars colored by placement:</span>
          {ORDINALS.map((o, i) => (
            <span key={o} className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: PLACEMENT_COLORS[i] }} />
              {o}
            </span>
          ))}
        </div>
        <p className="mb-2 text-xs font-semibold text-base-content/70">Hours per week (last 12 weeks)</p>
        <Columns
          format={(v) => v.toFixed(1)}
          items={time.weekly.map((w) => {
            const label = new Date(w.weekStart).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
            return { label, value: w.hours, segments: mix.weekly.get(w.weekStart), tip: `Week of ${label}: ${w.hours.toFixed(1)} h, ${w.games} games` };
          })}
        />
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-semibold text-base-content/70">Games by weekday</p>
            <Columns
              items={time.byWeekday.map((d, i) => ({
                label: WEEKDAYS[i],
                value: d.games,
                segments: mix.weekday[i],
                tip: `${WEEKDAYS[i]}: ${d.games} games, ${d.hours.toFixed(1)} h`,
              }))}
            />
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold text-base-content/70">Games by start hour</p>
            <Columns
              items={time.byHour.map((count, h) => ({
                label: h % 3 === 0 ? hourLabel(h) : '',
                value: count,
                segments: mix.hour[h],
                tip: `${hourRange(h)}–${hourRange((h + 1) % 24)}: ${count} game${count === 1 ? '' : 's'}`,
              }))}
              format={() => ''}
            />
          </div>
        </div>
      </Card>
    </div>
  );
}
