/**
 * « Évolution de la partie »: White's winning share move by move (light area above
 * the middle line = White better), the current move as an accent cursor, notable
 * moves as glyphs on the curve, the time each move took as bars under the curve
 * (when the PGN had clock times), then the notable moves as clickable « moments ».
 * Hovering shows a move's eval (and time) in the readout; clicking goes to that move.
 */
import { useId, useState } from 'react';
import { NOTABLE_CLASSIFICATIONS } from '../../lib/classifications';
import { monotoneCurvePath, type Point } from '../../lib/chartPath';
import { formatDuration, moveLabel } from '../../lib/display';
import type { EvalPoint, MoveInsight } from '../../lib/types';
import { formatScore, scoreToBarPercent } from '../../lib/utils';
import ClassificationIcon from '../ClassificationIcon';

type Props = {
  insights: MoveInsight[];
  /** White-POV eval after each ply (GET /game/{id}/insights `eval_chart`). */
  evalChart: EvalPoint[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  height?: number;
};

/** Move numbers written under the chart: 1, then every `step` moves, then the last one. */
function tickMoves(totalMoves: number): number[] {
  const step = totalMoves <= 20 ? 5 : totalMoves <= 50 ? 10 : 20;
  const ticks = [1];
  for (let m = step; m <= totalMoves; m += step) ticks.push(m);
  if (totalMoves - ticks[ticks.length - 1] >= step / 2) ticks.push(totalMoves);
  return ticks;
}

export function EvalChart({ insights, evalChart, currentPly, onSelectPly, height = 136 }: Props) {
  const [hoveredPly, setHoveredPly] = useState<number | null>(null);
  const clipId = `eval-chart${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`; // safe inside url(#…)
  const plies = Math.min(evalChart.length, insights.length);

  if (plies === 0) {
    return (
      <section className="flex flex-col gap-2.5">
        <span className="section-label">Évolution de la partie</span>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          La courbe apparaît dès le premier coup analysé.
        </p>
      </section>
    );
  }

  // Chart space: x 0-100 (ply / plies), y 0-100 (0 = White winning).
  const whiteShare = (ply: number) => (ply === 0 ? 50 : scoreToBarPercent(evalChart[ply - 1].score));
  const x = (ply: number) => (ply * 100) / plies;
  const y = (ply: number) => 100 - whiteShare(ply);
  const pct = (v: number) => `${Math.round(v * 100) / 100}%`;

  const points: Point[] = Array.from({ length: plies + 1 }, (_, ply) => [x(ply), y(ply)]);
  const curve = monotoneCurvePath(points);
  const area = `M0,50 L${curve.slice(1)} L100,50 Z`;

  const describe = (ply: number) => {
    if (ply === 0) return 'Position initiale · 0.0';
    const move = insights[ply - 1];
    const time = typeof move.time_spent === 'number' ? ` · ${formatDuration(move.time_spent)}` : '';
    return `${moveLabel(move)} · ${move.classification} · ${formatScore(evalChart[ply - 1].score)}${time}`;
  };

  // Time per move (seconds), on a square-root scale so one long think does not flatten the rest.
  const times = insights.slice(0, plies).map((m) => (typeof m.time_spent === 'number' ? m.time_spent : null));
  const longest = Math.max(1, ...times.map((t) => t ?? 0));

  const shownPly = Math.min(currentPly, plies);
  const notable = insights
    .slice(0, plies)
    .map((move, i) => ({ move, ply: i + 1 }))
    .filter(({ move }) => NOTABLE_CLASSIFICATIONS.includes(move.classification));
  const zoneWidth = 100 / plies;

  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="section-label">Évolution de la partie</span>
        <span className="tabular text-[13px]" style={{ color: 'var(--text-2)' }}>
          {describe(hoveredPly ?? shownPly)}
        </span>
      </div>

      <div className="relative" style={{ height }}>
        <div className="absolute inset-0 overflow-hidden rounded-xl" style={{ background: 'var(--raise)' }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full">
            <defs>
              <clipPath id={`${clipId}-top`}><rect x="0" y="0" width="100" height="50" /></clipPath>
              <clipPath id={`${clipId}-bottom`}><rect x="0" y="50" width="100" height="50" /></clipPath>
            </defs>
            <path d={area} clipPath={`url(#${clipId}-top)`} style={{ fill: 'var(--eval-white)', opacity: 0.9 }} />
            <path d={area} clipPath={`url(#${clipId}-bottom)`} style={{ fill: '#000', opacity: 0.45 }} />
            <line x1="0" y1="50" x2="100" y2="50" vectorEffect="non-scaling-stroke"
              style={{ stroke: 'var(--muted)', strokeWidth: 1, strokeDasharray: '3 4', opacity: 0.6 }} />
            <path d={curve} vectorEffect="non-scaling-stroke"
              style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2, opacity: 0.55 }} />
          </svg>
        </div>

        {hoveredPly !== null && hoveredPly !== shownPly && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px"
            style={{ left: pct(x(hoveredPly)), background: 'var(--text-2)', opacity: 0.7 }} />
        )}
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 -ml-px w-0.5"
          style={{ left: pct(x(shownPly)), background: 'var(--accent)' }} />
        <span aria-hidden="true" className="pointer-events-none absolute -ml-1.5 -mt-1.5 h-3 w-3 rounded-full"
          style={{ left: pct(x(shownPly)), top: pct(y(shownPly)), background: 'var(--accent)', boxShadow: '0 0 0 2px var(--ring)' }} />

        {notable.map(({ move, ply }) => (
          <span key={ply} aria-hidden="true" className="icon-halo pointer-events-none absolute -ml-[9px] -mt-[9px] flex"
            style={{ left: pct(x(ply)), top: pct(y(ply)) }}>
            <ClassificationIcon classification={move.classification} size={18} />
          </span>
        ))}

        {/* One invisible button per ply, centred on its x (ply 0 = start position). */}
        <div className="absolute inset-y-0 flex" onMouseLeave={() => setHoveredPly(null)}
          style={{ left: pct(-zoneWidth / 2), width: pct(100 + zoneWidth) }}>
          {points.map((_, ply) => (
            <button
              key={ply}
              type="button"
              tabIndex={-1}
              className="btn chart-zone"
              aria-label={describe(ply)}
              title={describe(ply)}
              onClick={() => onSelectPly(ply)}
              onMouseEnter={() => setHoveredPly(ply)}
            />
          ))}
        </div>
      </div>

      {times.some((t) => t !== null) && (
        <div className="relative h-7" role="img" aria-label="Temps passé sur chaque coup" title="Temps passé sur chaque coup">
          {times.map((t, i) => t !== null && (
            <span key={i} aria-hidden="true" className="absolute bottom-0 rounded-sm"
              style={{
                left: pct(x(i + 1) - zoneWidth * 0.35),
                width: pct(zoneWidth * 0.7),
                height: `${Math.max(6, 100 * Math.sqrt(t / longest))}%`,
                background: i + 1 === (hoveredPly ?? shownPly) ? 'var(--accent)' : 'var(--muted)',
                opacity: i + 1 === (hoveredPly ?? shownPly) ? 1 : 0.45,
              }} />
          ))}
        </div>
      )}

      <div aria-hidden="true" className="tabular relative h-3.5 text-[11px]" style={{ color: 'var(--muted)' }}>
        {tickMoves(Math.ceil(plies / 2)).map((move) => (
          <span key={move} className="absolute top-0 -translate-x-1/2" style={{ left: pct(x(Math.min(2 * move - 1, plies))) }}>
            {move}
          </span>
        ))}
      </div>

      {notable.length > 0 && (
        <div className="-ml-2.5 flex flex-wrap gap-x-1.5 gap-y-0.5">
          {notable.map(({ move, ply }) => (
            <button key={ply} type="button" className="btn moment" aria-current={ply === currentPly ? 'step' : undefined}
              onClick={() => onSelectPly(ply)}>
              <ClassificationIcon classification={move.classification} size={16} />
              <span className="tabular font-semibold">{moveLabel(move)}</span>
              <span style={{ color: 'var(--muted)' }}>{move.classification}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
