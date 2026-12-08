import { useEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { lastTheoryIndex, moveLabel, moverDelta } from '../../lib/display';
import type { MoveInsight } from '../../lib/types';
import ClassificationIcon from '../ClassificationIcon';

type Props = {
  insights: MoveInsight[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  onOpenReport: () => void;
};

/** A move and the ply it leads to (1 = position after the first move of the list). */
type PlacedMove = { move: MoveInsight; ply: number };
type Row = { moveNum: number; white?: PlacedMove; black?: PlacedMove };

/** One row per move number (a game set up with Black to move starts with an empty White cell). */
function toRows(insights: MoveInsight[]): Row[] {
  const rows: Row[] = [];
  insights.forEach((move, index) => {
    let row = rows[rows.length - 1];
    if (!row || row.moveNum !== move.move_num) {
      row = { moveNum: move.move_num };
      rows.push(row);
    }
    row[move.side === 'White' ? 'white' : 'black'] = { move, ply: index + 1 };
  });
  return rows;
}

/** « Coups »: the game's moves with their glyph and eval change; the current one is highlighted. */
export function MoveList({ insights, currentPly, onSelectPly, onOpenReport }: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const lastTheory = lastTheoryIndex(insights);
  // The « Fin de la théorie » line goes under the row of the last theory move, if the game left theory.
  const theoryEndMove = lastTheory >= 0 && lastTheory < insights.length - 1 ? insights[lastTheory].move_num : null;

  // Keep the current move visible inside the scrolling list (without scrolling the page).
  useEffect(() => {
    const list = listRef.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !current) return;
    const top = current.offsetTop;
    const bottom = top + current.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [currentPly, insights.length]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="section-label">Coups</span>
        <button type="button" className="btn btn-link" disabled={insights.length === 0} onClick={onOpenReport}>
          Rapport complet
          <ArrowRight size={20} strokeWidth={1.8} />
        </button>
      </div>
      {insights.length === 0 ? (
        <p className="m-0 text-sm" style={{ color: 'var(--muted)' }}>Aucun coup pour l'instant.</p>
      ) : (
        <div ref={listRef} className="relative -mx-2.5 flex max-h-[308px] flex-col overflow-y-auto">
          {toRows(insights).map((row) => (
            <div key={row.moveNum}>
              <div className="grid items-center gap-x-1 pl-2.5" style={{ gridTemplateColumns: '34px minmax(0, 1fr) minmax(0, 1fr)' }}>
                <span className="tabular text-[13px]" style={{ color: 'var(--muted)' }}>{row.moveNum}.</span>
                {row.white ? <MoveCell {...row.white} currentPly={currentPly} onSelectPly={onSelectPly} /> : <span />}
                {row.black && <MoveCell {...row.black} currentPly={currentPly} onSelectPly={onSelectPly} />}
              </div>
              {row.moveNum === theoryEndMove && (
                <span className="block pb-2 pl-[54px] pr-2.5 pt-1.5 text-xs font-medium" style={{ color: 'var(--cls-theory)' }}>
                  Fin de la théorie
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MoveCell({ move, ply, currentPly, onSelectPly }: PlacedMove & {
  currentPly: number;
  onSelectPly: (ply: number) => void;
}) {
  return (
    <button
      type="button"
      className="btn move-cell"
      aria-current={ply === currentPly ? 'step' : undefined}
      aria-label={`${moveLabel(move)}, ${move.classification}`}
      onClick={() => onSelectPly(ply)}
    >
      <ClassificationIcon classification={move.classification} size={16} />
      <span className="san">{move.san}</span>
      <span className="delta">{moverDelta(move)}</span>
    </button>
  );
}
