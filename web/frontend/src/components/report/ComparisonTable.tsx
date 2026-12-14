import type { ReactNode } from 'react';

export type ComparisonRow = {
  key: string;
  label: string;
  /** One short line explaining the row, under the label. */
  hint?: string;
  icon?: ReactNode;
  white: ReactNode;
  black: ReactNode;
};

/** White vs Black, one row per measure. Rows are separated by space only; a long
 *  player name is cut in the header (the full name is its tooltip). */
export function ComparisonTable({ whiteName, blackName, rows }: {
  whiteName: string;
  blackName: string;
  rows: ComparisonRow[];
}) {
  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr>
          <th className="section-label pb-2 text-left font-medium" scope="col"><span className="sr-only">Mesure</span></th>
          <th className="section-label w-[24%] pb-2 pl-3 text-right font-medium" scope="col" title={whiteName}>
            <span className="block truncate">{whiteName}</span>
          </th>
          <th className="section-label w-[24%] pb-2 pl-3 text-right font-medium" scope="col" title={blackName}>
            <span className="block truncate">{blackName}</span>
          </th>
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
