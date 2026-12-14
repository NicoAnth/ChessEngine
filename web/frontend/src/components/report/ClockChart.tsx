/**
 * « La pendule au fil de la partie »: each side's remaining time after each of its
 * moves (PGN [%clk], services/clock.py), the time-trouble line (10 % of the base
 * time, 10 s at least) and the errors (Erreur, Grosse erreur) where they were
 * played, so hurried mistakes stand out. Nothing without clock times.
 */
import { formatClock, moveLabel } from '../../lib/display';
import type { MoveInsight } from '../../lib/types';
import ClassificationIcon from '../ClassificationIcon';

type Props = {
  moves: MoveInsight[];
  /** Base time of the game in seconds (from the clock summary), when known. */
  base?: number | null;
  height?: number;
};

const ERRORS = ['Erreur', 'Grosse erreur'];
const LINE = { White: 'var(--text)', Black: 'var(--accent)' } as const;

export function ClockChart({ moves, base, height = 150 }: Props) {
  const clocks = moves.map((m) => (typeof m.clock === 'number' ? m.clock : null));
  if (!clocks.some((c) => c !== null)) return null;
  const plies = moves.length;
  const top = Math.max(base ?? 0, ...clocks.map((c) => c ?? 0), 1);
  const trouble = Math.max(10, 0.1 * (base ?? top));
  const x = (ply: number) => (ply * 100) / plies;
  const y = (clock: number) => 100 - (clock * 100) / top;
  const pct = (v: number) => `${Math.round(v * 100) / 100}%`;

  const line = (side: 'White' | 'Black') => {
    const start = base ? [`${x(0)},${y(base)}`] : [];
    const points = moves.flatMap((m, i) => (m.side === side && clocks[i] !== null ? [`${x(i + 1)},${y(clocks[i]!)}`] : []));
    return [...start, ...points].join(' ');
  };
  const last = (side: 'White' | 'Black') => {
    const i = moves.map((m, k) => (m.side === side && clocks[k] !== null ? k : -1)).filter((k) => k >= 0).pop();
    return i === undefined ? null : clocks[i];
  };
  const marks = moves.flatMap((m, i) => (ERRORS.includes(m.classification) && clocks[i] !== null ? [{ move: m, ply: i + 1, clock: clocks[i]! }] : []));
  const ends = (['White', 'Black'] as const).map((side) => {
    const end = last(side);
    return end === null ? null : `${side === 'White' ? 'Blancs' : 'Noirs'} ${formatClock(end)}`;
  }).filter(Boolean);

  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="section-label">La pendule au fil de la partie</span>
        <span className="tabular text-[13px]" style={{ color: 'var(--text-2)' }}>À la fin : {ends.join(' · ')}</span>
      </div>
      <div className="relative" style={{ height }}>
        <div className="absolute inset-0 overflow-hidden rounded-xl" style={{ background: 'var(--raise)' }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full">
            <line x1="0" y1={y(trouble)} x2="100" y2={y(trouble)} vectorEffect="non-scaling-stroke"
              style={{ stroke: 'var(--danger)', strokeWidth: 1, strokeDasharray: '3 4', opacity: 0.7 }} />
            {(['White', 'Black'] as const).map((side) => (
              <polyline key={side} points={line(side)} vectorEffect="non-scaling-stroke"
                style={{ fill: 'none', stroke: LINE[side], strokeWidth: 2, strokeLinejoin: 'round', opacity: 0.9 }} />
            ))}
          </svg>
        </div>
        <span className="pointer-events-none absolute right-2 text-[11px]" style={{ top: `calc(${pct(y(trouble))} - 16px)`, color: 'var(--danger)' }}>
          zeitnot
        </span>
        {marks.map(({ move, ply, clock }) => (
          <span key={ply} className="icon-halo absolute -ml-[9px] -mt-[9px] flex" title={`${moveLabel(move)} · ${move.classification} · ${formatClock(clock)}`}
            style={{ left: pct(x(ply)), top: pct(y(clock)) }}>
            <ClassificationIcon classification={move.classification} size={18} />
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]" style={{ color: 'var(--text-2)' }}>
        {(['White', 'Black'] as const).map((side) => (
          <span key={side} className="flex items-center gap-2">
            <span aria-hidden="true" className="inline-block h-0.5 w-5 rounded-full" style={{ background: LINE[side] }} />
            {side === 'White' ? 'Blancs' : 'Noirs'}
          </span>
        ))}
        <span>Les erreurs sont marquées là où elles ont été jouées.</span>
      </div>
    </section>
  );
}
