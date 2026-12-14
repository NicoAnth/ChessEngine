/**
 * Drawn over the board, never interactive (pointer-events: none):
 *   - the engine's preferred move as a green arrow, when the played move was not it;
 *   - the classification glyph in the top-right corner of the move's destination square.
 * Everything is in board units / percentages, so it follows the board's size.
 */
import type { MoveInsight } from '../../lib/types';
import ClassificationIcon from '../ClassificationIcon';
import { squareCell, squareCenter, type Orientation } from './boardGeometry';

type Props = {
  orientation: Orientation;
  /** The move that led to the displayed position (null at the start). */
  insight: MoveInsight | null;
};

const SQUARE_PCT = 12.5; // one square, in % of the board
const MARK_SIZE = 0.34; // glyph size, in squares
const MARK_INSET = 0.03; // gap from the square's corner, in squares

export function BoardOverlay({ orientation, insight }: Props) {
  if (!insight) return null;
  const destination = insight.uci.slice(2, 4);
  const best = insight.best_move_uci ?? '';

  return (
    <div className="on-board pointer-events-none absolute inset-0" style={{ zIndex: 20 }}>
      {best.length >= 4 && (
        <BestMoveArrow from={best.slice(0, 2)} to={best.slice(2, 4)} orientation={orientation} />
      )}
      <DestinationMark square={destination} orientation={orientation} classification={insight.classification} />
    </div>
  );
}

export function BestMoveArrow({ from, to, orientation }: { from: string; to: string; orientation: Orientation }) {
  const a = squareCenter(from, orientation);
  const b = squareCenter(to, orientation);
  if (!a || !b) return null;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 0.01) return null;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  // Tip just short of the centre, head 0.38 square long and 0.4 wide, shaft starts 0.3 off the origin.
  const tip = { x: b.x - ux * 0.08, y: b.y - uy * 0.08 };
  const base = { x: tip.x - ux * 0.38, y: tip.y - uy * 0.38 };
  const head = [
    `${tip.x},${tip.y}`,
    `${base.x - uy * 0.2},${base.y + ux * 0.2}`,
    `${base.x + uy * 0.2},${base.y - ux * 0.2}`,
  ].join(' ');

  return (
    <svg viewBox="0 0 8 8" className="absolute inset-0 h-full w-full" aria-hidden="true">
      <g style={{ opacity: 0.82 }}>
        <line
          x1={a.x + ux * 0.3}
          y1={a.y + uy * 0.3}
          x2={base.x}
          y2={base.y}
          style={{ stroke: 'var(--board-arrow)', strokeWidth: 0.2, strokeLinecap: 'round' }}
        />
        <polygon
          points={head}
          style={{ fill: 'var(--board-arrow)', stroke: 'var(--board-arrow)', strokeWidth: 0.06, strokeLinejoin: 'round' }}
        />
      </g>
    </svg>
  );
}

function DestinationMark({ square, orientation, classification }: {
  square: string;
  orientation: Orientation;
  classification: string;
}) {
  const cell = squareCell(square, orientation);
  if (!cell) return null;
  return (
    <span
      className="icon-halo absolute flex"
      style={{
        top: `${(cell.row + MARK_INSET) * SQUARE_PCT}%`,
        left: `${(cell.col + 1 - MARK_INSET - MARK_SIZE) * SQUARE_PCT}%`,
        width: `${MARK_SIZE * SQUARE_PCT}%`,
        height: `${MARK_SIZE * SQUARE_PCT}%`,
      }}
    >
      <ClassificationIcon classification={classification} style={{ width: '100%', height: '100%' }} />
    </span>
  );
}
