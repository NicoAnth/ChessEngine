/**
 * One line of a list (games, profiles, statistics): title and detail on the left,
 * a value on the right, an optional action. No border or card: only hover and the
 * current row get the --raise surface. Use inside <RowList>.
 */
import type { ReactNode } from 'react';

type Props = {
  title: ReactNode;
  detail?: ReactNode;
  /** Right-aligned value (result, accuracy, count). */
  trailing?: ReactNode;
  /** Makes the row's text a button. */
  onClick?: () => void;
  /** Accessible name of that button when the visible text is not enough. */
  label?: string;
  current?: boolean;
  /** Extra control at the far right (e.g. « Analyser », delete). */
  action?: ReactNode;
  /** Let a long detail wrap instead of cutting it (a sentence rather than a list of facts). */
  wrapDetail?: boolean;
};

export function ListRow({ title, detail, trailing, onClick, label, current, action, wrapDetail }: Props) {
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-semibold">{title}</span>
        {detail && (
          <span className={wrapDetail ? 'text-[13px] leading-snug' : 'truncate text-[13px]'} style={{ color: 'var(--muted)' }}>{detail}</span>
        )}
      </span>
      {trailing !== undefined && <span className="tabular shrink-0 text-right text-[15px] font-semibold">{trailing}</span>}
    </>
  );
  return (
    <li className="list-row flex min-h-14 items-center gap-3 px-3 py-1.5" aria-current={current ? 'true' : undefined}>
      {onClick ? (
        <button type="button" className="btn flex min-h-11 min-w-0 flex-1 items-center gap-4 text-left" aria-label={label} onClick={onClick}>
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-4">{body}</div>
      )}
      {action}
    </li>
  );
}

export function RowList({ children }: { children: ReactNode }) {
  return <ul className="-mx-3 my-0 flex list-none flex-col p-0">{children}</ul>;
}
