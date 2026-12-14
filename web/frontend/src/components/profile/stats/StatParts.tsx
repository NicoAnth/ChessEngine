/**
 * Building blocks of the profile statistics: a big figure, a meter list (name,
 * bar, value), a score / accuracy table and a sparkline. No borders or cards:
 * bars sit on the --raise track, rows get --raise on hover only.
 */
import type { ReactNode } from 'react';
import { formatScorePct, formatStat, recordLine } from '../../../lib/display';
import type { GroupStat } from '../../../lib/types';

/** A headline number: label, value, one line of detail. */
export function Figure({ label, value, detail, accent }: { label: string; value: string; detail?: ReactNode; accent?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="section-label">{label}</span>
      <span className="font-display text-[52px] font-bold leading-none"
        style={{ letterSpacing: '-0.04em', color: accent ? 'var(--accent)' : undefined }}>
        {value}
      </span>
      {detail && <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{detail}</span>}
    </div>
  );
}

export type MeterRow = {
  key: string;
  name: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  /** 0-1: share of the bar that is filled. */
  fraction: number;
  value: string;
  /** Bar colour (a CSS variable); the accent by default. */
  color?: string;
};

/** Rows of « name · bar · value », bars aligned. Names and details wrap, never cut. */
export function MeterList({ rows }: { rows: MeterRow[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {rows.map((row) => (
        <li key={row.key} className="grid items-center gap-x-4"
          style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(56px, 30%) 3.5rem' }}>
          <span className="flex min-w-0 items-center gap-2.5">
            {row.icon}
            <span className="flex min-w-0 flex-col">
              <span className="text-[15px] font-semibold leading-snug">{row.name}</span>
              {row.detail && <span className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>{row.detail}</span>}
            </span>
          </span>
          <span className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--raise)' }} aria-hidden="true">
            <span className="block h-full rounded-full" style={{
              width: `${Math.round(Math.min(1, Math.max(0, row.fraction)) * 1000) / 10}%`,
              background: row.color ?? 'var(--accent)',
              transition: 'width 0.3s ease',
            }} />
          </span>
          <span className="tabular text-right text-[15px] font-semibold">{row.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Score and accuracy of groups of games (cadence, colour, opening, opponents). */
export function GroupTable({ rows, nameHeader, detail = recordLine }: {
  rows: GroupStat[];
  nameHeader: string;
  detail?: (row: GroupStat) => ReactNode;
}) {
  return (
    <table className="-mx-3 border-collapse" style={{ width: 'calc(100% + 1.5rem)' }}>
      <thead>
        <tr>
          <th scope="col" className="section-label px-3 pb-1 text-left">{nameHeader}</th>
          <th scope="col" className="section-label w-16 px-3 pb-1 text-right">Score</th>
          <th scope="col" className="section-label w-20 px-3 pb-1 text-right">Précision</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="list-row">
            <td className="max-w-0 px-3 py-2">
              <div className="truncate text-[15px] font-semibold">{row.label}</div>
              <div className="truncate text-[13px]" style={{ color: 'var(--muted)' }}>{detail(row)}</div>
            </td>
            <td className="tabular px-3 py-2 text-right text-[15px] font-semibold">{formatScorePct(row.score)}</td>
            <td className="tabular px-3 py-2 text-right text-[15px]" style={{ color: 'var(--text-2)' }}>{formatStat(row.accuracy)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A small trend line: muted, its last point in the accent. */
export function Sparkline({ values, width = 96, height = 28, label }: { values: number[]; width?: number; height?: number; label: string }) {
  if (values.length < 2) return <span style={{ width }} aria-hidden="true" />;
  const min = Math.min(...values);
  const span = Math.max(1, Math.max(...values) - min);
  const pad = 4;
  const x = (i: number) => pad + (i * (width - 2 * pad)) / (values.length - 1);
  const y = (v: number) => height - pad - ((v - min) * (height - 2 * pad)) / span;
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = values.length - 1;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="shrink-0">
      <path d={path} fill="none" stroke="var(--muted)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last])} r={4} fill="var(--accent)" stroke="var(--ground)" strokeWidth={2} />
    </svg>
  );
}
