/**
 * The board: react-chessboard with the Caissa pieces on the Glacier squares, the
 * last move highlighted, a red halo under a king in check, the overlay (best-move
 * arrow, classification glyph) and the promotion picker. Scales with its container.
 */
import { useMemo, useState, type CSSProperties } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { useIsShown } from '../../hooks/useIsShown';
import type { MoveInsight } from '../../lib/types';
import { BoardOverlay } from './BoardOverlay';
import { PromotionPicker, type PromotionPiece } from './PromotionPicker';
import { caissaPieces } from './caissaPieces';
import type { Orientation } from './boardGeometry';

type Props = {
  fen: string;
  orientation: Orientation;
  /** The move that led to `fen` (null at the start): highlight, glyph, arrow. */
  insight: MoveInsight | null;
  /** Reviewing an earlier position: pieces cannot be moved. */
  isReviewMode: boolean;
  needsPromotionChoice: (from: string, to: string) => boolean;
  onMove: (from: string, to: string, promotion?: PromotionPiece) => boolean;
};

const highlight = (percent: number) => `color-mix(in srgb, var(--board-highlight) ${percent}%, transparent)`;
const CHECK_HALO =
  'radial-gradient(circle at 50% 56%, rgba(255,64,64,.95) 0%, rgba(255,64,64,.5) 36%, rgba(255,64,64,0) 70%)';

/** Per-square backgrounds, layered over the square colour by react-chessboard. */
function squareStyles(fen: string, insight: MoveInsight | null): Record<string, CSSProperties> {
  const layers: Record<string, string[]> = {};
  const add = (square: string, layer: string) => { (layers[square] ??= []).push(layer); };

  const position = new Chess(fen);
  if (position.inCheck()) {
    const [king] = position.findPiece({ type: 'k', color: position.turn() });
    if (king) add(king, CHECK_HALO);
  }
  if (insight && insight.uci.length >= 4) {
    add(insight.uci.slice(0, 2), highlight(34));
    add(insight.uci.slice(2, 4), highlight(58));
  }
  return Object.fromEntries(
    Object.entries(layers).map(([square, list]) => [square, { background: list.join(', ') }]),
  );
}

const NOTATION: CSSProperties = { fontSize: 10, fontWeight: 600, opacity: 0.8, lineHeight: 1 };

export function GameBoard({ fen, orientation, insight, isReviewMode, needsPromotionChoice, onMove }: Props) {
  // A pawn dropped on the last rank waits here until the piece is chosen.
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string; color: 'w' | 'b' } | null>(null);
  const styles = useMemo(() => squareStyles(fen, insight), [fen, insight]);
  // A game loaded while « Analyse » is hidden must not be animated (see useIsShown).
  const [boardRef, shown] = useIsShown<HTMLDivElement>();

  return (
    <div ref={boardRef} className="relative min-w-0 flex-1" style={{ borderRadius: 14, boxShadow: 'var(--board-shadow)' }}>
      <Chessboard
        options={{
          id: 'analysis', // unique on the page: react-chessboard finds its squares by DOM id
          showAnimations: shown,
          position: fen,
          boardOrientation: orientation,
          pieces: caissaPieces,
          allowDragging: !isReviewMode,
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
            if (isReviewMode || !targetSquare) return false;
            if (needsPromotionChoice(sourceSquare, targetSquare)) {
              const color = piece.pieceType.startsWith('w') ? 'w' : 'b';
              setPendingPromotion({ from: sourceSquare, to: targetSquare, color });
              return false;
            }
            return onMove(sourceSquare, targetSquare);
          },
        }}
      />
      <BoardOverlay orientation={orientation} insight={insight} />
      {pendingPromotion && (
        <PromotionPicker
          color={pendingPromotion.color}
          onPick={(piece) => {
            onMove(pendingPromotion.from, pendingPromotion.to, piece);
            setPendingPromotion(null);
          }}
          onCancel={() => setPendingPromotion(null)}
        />
      )}
    </div>
  );
}
