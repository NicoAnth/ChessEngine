import type { ReactNode } from 'react';

export type ComparisonRow = {
  key: string;
  label: string;
  /** One short line explaining the row, under the label. */
  hint?: string;
  icon?: ReactNode;
  white: string;
  black: string;
};

/** White vs Black, one row per measure. Rows are separated by space only. */
export function ComparisonTable({ whiteName, blackName, rows }: {
  whiteName: string;
  blackName: string;
  rows: ComparisonRow[];
}) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          <th className="section-label pb-2 text-left font-medium" scope="col"><span className="sr-only">Mesure</span></th>
          <th className="section-label w-[22%] pb-2 text-right font-medium" scope="col">{whiteName}</th>
          <th className="section-label w-[22%] pb-2 text-right font-medium" scope="col">{blackName}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <th scope="row" className="py-2.5 pr-4 text-left align-top font-normal">
              <span className="flex items-center gap-2.5">
                {row.icon}
                <span className="flex flex-col">
                  <span className="text-[15px] font-semibold">{row.label}</span>
                  {row.hint && <span className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>{row.hint}</span>}
                </span>
              </span>
            </th>
            <td className="font-display tabular py-2.5 text-right align-top text-xl font-semibold">{row.white}</td>
            <td className="font-display tabular py-2.5 text-right align-top text-xl font-semibold">{row.black}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
