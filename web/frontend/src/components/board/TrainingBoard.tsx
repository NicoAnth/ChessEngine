/**
 * The board of a « find the move » exercise (Rapport moments, Entraînement): the
 * position to solve with the opponent's last move highlighted, the hint (the
 * piece to play, ringed in the accent) and, once solved or shown, the solution as
 * the green arrow. Pieces move only while `canMove`; a pawn reaching the last rank
 * asks for its piece first.
 */
import { useId, useMemo, useState, type CSSProperties } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { useIsShown } from '../../hooks/useIsShown';
import { isPromotionMove } from '../../lib/chess';
import { BestMoveArrow } from './BoardOverlay';
import { PromotionPicker, type PromotionPiece } from './PromotionPicker';
import { caissaPieces } from './caissaPieces';
import type { Orientation } from './boardGeometry';

type Props = {
  fen: string;
  orientation: Orientation;
  canMove: boolean;
  /** Move that led to `fen` (highlighted), when known. */
  lastMoveUci?: string | null;
  /** Square of the piece to play, shown as a hint. */
  hintSquare?: string | null;
  /** Move drawn as the green arrow (the solution). */
  arrowUci?: string | null;
  /** A legal move was played (UCI); return false to put the piece back. */
  onMove: (uci: string) => boolean;
};

const highlight = (percent: number) => `color-mix(in srgb, var(--board-highlight) ${percent}%, transparent)`;
const NOTATION: CSSProperties = { fontSize: 10, fontWeight: 600, opacity: 0.8, lineHeight: 1 };

function squareStyles(lastMoveUci?: string | null, hintSquare?: string | null): Record<string, CSSProperties> {
  const styles: Record<string, CSSProperties> = {};
  if (lastMoveUci && lastMoveUci.length >= 4) {
    styles[lastMoveUci.slice(0, 2)] = { background: highlight(34) };
    styles[lastMoveUci.slice(2, 4)] = { background: highlight(58) };
  }
  if (hintSquare) {
    styles[hintSquare] = { ...styles[hintSquare], boxShadow: 'inset 0 0 0 4px var(--accent)' };
  }
  return styles;
}

export function TrainingBoard({ fen, orientation, canMove, lastMoveUci, hintSquare, arrowUci, onMove }: Props) {
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string; color: 'w' | 'b' } | null>(null);
  const styles = useMemo(() => squareStyles(lastMoveUci, hintSquare), [lastMoveUci, hintSquare]);
  const position = useMemo(() => new Chess(fen), [fen]);
  // react-chessboard finds its squares by DOM id: each board on the page needs its own.
  const boardId = `training${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [boardRef, shown] = useIsShown<HTMLDivElement>();

  return (
    <div ref={boardRef} className="relative w-full min-w-0" style={{ borderRadius: 14, boxShadow: 'var(--board-shadow)' }}>
      <Chessboard
        options={{
          id: boardId,
          showAnimations: shown,
          position: fen,
          boardOrientation: orientation,
          pieces: caissaPieces,
          allowDragging: canMove,
          boardStyle: { borderRadius: 14 },
          lightSquareStyle: { backgroundColor: 'var(--board-light)' },
          darkSquareStyle: { backgroundColor: 'var(--board-dark)' },
          lightSquareNotationStyle: { ...NOTATION, color: 'var(--board-ink-light)' },
          darkSquareNotationStyle: { ...NOTATION, color: 'var(--board-ink-dark)' },
          numericNotationStyle: { position: 'absolute', top: 5, left: 6, userSelect: 'none' },
          alphaNotationStyle: { position: 'absolute', bottom: 5, right: 6, userSelect: 'none' },
          squareStyles: styles,
          dropSquareStyle: { boxShadow: 'inset 0 0 0 3px var(--board-highlight)' },
          onPieceDrop: ({ piece, sourceSquare, targetSquare }) => {
            if (!canMove || !targetSquare || sourceSquare === targetSquare) return false;
            if (isPromotionMove(position, sourceSquare, targetSquare)) {
              setPendingPromotion({ from: sourceSquare, to: targetSquare, color: piece.pieceType.startsWith('w') ? 'w' : 'b' });
              return false;
            }
            const legal = position.moves({ verbose: true }).some((m) => m.from === sourceSquare && m.to === targetSquare);
            return legal && onMove(sourceSquare + targetSquare);
          },
        }}
      />
      {arrowUci && arrowUci.length >= 4 && (
        <div className="on-board pointer-events-none absolute inset-0" style={{ zIndex: 20 }}>
          <BestMoveArrow from={arrowUci.slice(0, 2)} to={arrowUci.slice(2, 4)} orientation={orientation} />
        </div>
      )}
      {pendingPromotion && (
        <PromotionPicker
          color={pendingPromotion.color}
          onPick={(piece: PromotionPiece) => {
            onMove(pendingPromotion.from + pendingPromotion.to + piece);
            setPendingPromotion(null);
          }}
          onCancel={() => setPendingPromotion(null)}
        />
      )}
    </div>
  );
}
