import { getClassificationColor } from '../../lib/classifications';
import { moveLabel, moveTimeLine, moverDelta, verdictNote } from '../../lib/display';
import type { MoveInsight } from '../../lib/types';
import ClassificationIcon from '../ClassificationIcon';

/** « Dernier coup »: how the move that led to the displayed position was judged. */
export function LastMoveVerdict({ insight }: { insight: MoveInsight | null }) {
  if (!insight) {
    return (
      <div className="flex flex-col gap-2">
        <span className="section-label">Dernier coup</span>
        <span className="font-display min-h-10 text-2xl font-bold leading-10">Position initiale</span>
        <span className="text-[15px] font-semibold">Aucun coup joué</span>
      </div>
    );
  }
  const delta = moverDelta(insight);
  const note = verdictNote(insight);
  const time = moveTimeLine(insight);
  return (
    <div className="flex flex-col gap-2">
      <span className="section-label">Dernier coup</span>
      <div className="flex min-h-10 items-center gap-2.5">
        <ClassificationIcon classification={insight.classification} size={28} />
        <span className="font-display text-2xl font-bold leading-[1.1]" style={{ color: getClassificationColor(insight.classification) }}>
          {insight.classification}
        </span>
      </div>
      <span className="tabular text-[15px] font-semibold">{moveLabel(insight)}{delta && ` · ${delta}`}</span>
      {note && <span className="text-sm leading-[1.45]" style={{ color: 'var(--text-2)' }}>{note}</span>}
      {time && <span className="tabular text-[13px]" style={{ color: 'var(--muted)' }}>{time}</span>}
    </div>
  );
}
