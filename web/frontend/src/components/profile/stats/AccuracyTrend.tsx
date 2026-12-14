/**
 * « Précision partie par partie »: one muted dot per game (oldest left), the
 * rolling average as the accent line. Hovering (or the arrow keys once focused)
 * snaps a crosshair to the nearest game and shows it in a tooltip. Every game is
 * also listed, with its accuracy, in the « Parties » tab history.
 */
import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { monotoneCurvePath, type Point } from '../../../lib/chartPath';
import { RESULT_NAME, SIDE_NAME, formatShortDate, formatStat } from '../../../lib/display';
import type { TrendPoint } from '../../../lib/types';

const HEIGHT = 200;
const PAD = { top: 12, right: 12, bottom: 26, left: 34 };

/** Width of an element, followed as it resizes (callback ref: works when it mounts late). */
function useWidth() {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!el) return;
    observer.current = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.current.observe(el);
  }, []);
  return [ref, width] as const;
}

/** Clean ticks for the accuracy axis: its floor rounded down to 10, up to 100. */
function axis(points: TrendPoint[]) {
  const low = Math.min(...points.map((p) => p.accuracy));
  const min = Math.max(0, Math.min(60, Math.floor(low / 10) * 10));
  const step = 100 - min > 40 ? 20 : 10;
  const ticks = [];
  for (let t = 100; t >= min; t -= step) ticks.push(t);
  return { min, ticks };
}

export function AccuracyTrend({ points, window }: { points: TrendPoint[]; window: number }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);

  if (points.length === 0) return null;
  const { min, ticks } = axis(points);
  const plotW = Math.max(1, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length === 1 ? plotW / 2 : (i * plotW) / (points.length - 1));
  const y = (v: number) => PAD.top + ((100 - v) * plotH) / (100 - min);
  const average: Point[] = points.map((p, i) => [x(i), y(p.average)]);
  const dotR = points.length > 120 ? 2.5 : 3.5;

  const nearest = (clientX: number, el: SVGSVGElement) => {
    const left = el.getBoundingClientRect().left;
    const i = Math.round(((clientX - left - PAD.left) / plotW) * (points.length - 1));
    return Math.min(points.length - 1, Math.max(0, i));
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => setHover(nearest(e.clientX, e.currentTarget));
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const from = hover ?? points.length - 1;
    setHover(Math.min(points.length - 1, Math.max(0, from + (e.key === 'ArrowRight' ? 1 : -1))));
  };

  const shown = hover === null ? null : points[hover];
  const last = points[points.length - 1];
  const summary = `Précision de vos ${points.length} dernières parties analysées, de ${formatShortDate(points[0].played_at)} `
    + `à ${formatShortDate(last.played_at)} ; moyenne glissante actuelle ${formatStat(last.average)}.`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <span className="section-label">Précision partie par partie</span>
        <span className="flex items-center gap-4 text-[13px]" style={{ color: 'var(--muted)' }}>
          <span className="flex items-center gap-1.5">
            <svg width="8" height="8" aria-hidden="true"><circle cx="4" cy="4" r="3.5" fill="var(--muted)" /></svg>
            Une partie
          </span>
          <span className="flex items-center gap-1.5">
            <svg width="16" height="8" aria-hidden="true"><line x1="1" y1="4" x2="15" y2="4" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" /></svg>
            Moyenne sur {window} parties
          </span>
        </span>
      </div>
      <div ref={ref} className="relative" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={summary} tabIndex={0}
            className="block outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{ outlineColor: 'var(--accent)', touchAction: 'pan-y' }}
            onPointerMove={onMove} onPointerLeave={() => setHover(null)} onKeyDown={onKey} onBlur={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--raise)" strokeWidth={1} />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={12} fill="var(--muted)" className="tabular">{t}</text>
              </g>
            ))}
            <text x={PAD.left} y={HEIGHT - 6} fontSize={12} fill="var(--muted)">{formatShortDate(points[0].played_at)}</text>
            <text x={width - PAD.right} y={HEIGHT - 6} fontSize={12} fill="var(--muted)" textAnchor="end">{formatShortDate(last.played_at)}</text>
            {points.map((p, i) => (
              <circle key={p.id ?? i} cx={x(i)} cy={y(p.accuracy)} r={dotR} fill="var(--muted)" opacity={0.55} />
            ))}
            <path d={monotoneCurvePath(average)} fill="none" stroke="var(--accent)" strokeWidth={2}
              strokeLinejoin="round" strokeLinecap="round" />
            {shown && hover !== null && (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--text-2)" strokeWidth={1} opacity={0.6} />
                <circle cx={x(hover)} cy={y(shown.accuracy)} r={5} fill="var(--text)" stroke="var(--panel)" strokeWidth={2} />
                <circle cx={x(hover)} cy={y(shown.average)} r={4} fill="var(--accent)" stroke="var(--panel)" strokeWidth={2} />
              </g>
            )}
          </svg>
        )}
        {shown && hover !== null && (
          <div role="status" className="pointer-events-none absolute top-0 flex w-60 flex-col gap-0.5 rounded-xl px-3 py-2 text-[13px]"
            style={{
              background: 'var(--raise)',
              // Beside the crosshair, on the side with more room, so the hovered game stays visible.
              left: x(hover) > width / 2 ? Math.max(0, x(hover) - 252) : Math.min(x(hover) + 12, Math.max(0, width - 240)),
            }}>
            <span className="flex items-baseline gap-2">
              <span className="tabular text-[17px] font-bold">{formatStat(shown.accuracy)}</span>
              <span style={{ color: 'var(--text-2)' }}>moyenne {formatStat(shown.average)}</span>
            </span>
            <span className="truncate" style={{ color: 'var(--text-2)' }}>
              contre {shown.opponent ?? '?'}{shown.opponent_elo ? ` (${shown.opponent_elo})` : ''}
            </span>
            <span style={{ color: 'var(--muted)' }}>
              {[formatShortDate(shown.played_at), `avec les ${SIDE_NAME[shown.side]}`,
                shown.result && RESULT_NAME[shown.result][0]].filter(Boolean).join(' · ')}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
