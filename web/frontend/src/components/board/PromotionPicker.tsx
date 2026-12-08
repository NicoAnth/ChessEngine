import { PIECE_IMAGES } from './caissaPieces';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

type Props = {
  color: 'w' | 'b';
  onPick: (piece: PromotionPiece) => void;
  onCancel: () => void;
};

const CHOICES: { piece: PromotionPiece; label: string }[] = [
  { piece: 'q', label: 'Dame' },
  { piece: 'r', label: 'Tour' },
  { piece: 'b', label: 'Fou' },
  { piece: 'n', label: 'Cavalier' },
];

/** Choice of the promotion piece, shown over the board when a pawn reaches the last rank. */
export function PromotionPicker({ color, onPick, onCancel }: Props) {
  return (
    <div
      className="absolute inset-0 flex items-center justify-center rounded-[14px]"
      style={{ zIndex: 30, background: 'rgba(0, 0, 0, 0.45)' }}
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-label="Choisir la pièce de promotion"
        className="flex flex-col items-center gap-3 rounded-[20px] p-5"
        style={{ background: 'var(--panel)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="section-label">Promotion</span>
        <div className="flex gap-2">
          {CHOICES.map(({ piece, label }) => (
            <button
              key={piece}
              type="button"
              title={label}
              aria-label={label}
              onClick={() => onPick(piece)}
              className="btn flex h-16 w-16 items-center justify-center rounded-xl"
              style={{ background: 'var(--board-light)' }}
            >
              <img src={PIECE_IMAGES[`${color}${piece.toUpperCase()}`]} alt="" className="h-14 w-14" draggable={false} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
