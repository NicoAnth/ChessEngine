export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

type PromotionPickerProps = {
  color: 'w' | 'b';
  onPick: (piece: PromotionPiece) => void;
  onCancel: () => void;
};

const PIECES: { piece: PromotionPiece; label: string; white: string; black: string }[] = [
  { piece: 'q', label: 'Dame', white: '♕', black: '♛' },
  { piece: 'r', label: 'Tour', white: '♖', black: '♜' },
  { piece: 'b', label: 'Fou', white: '♗', black: '♝' },
  { piece: 'n', label: 'Cavalier', white: '♘', black: '♞' },
];

/** Choice of the promotion piece, shown over the board when a pawn reaches the last rank. */
export function PromotionPicker({ color, onPick, onCancel }: PromotionPickerProps) {
  return (
    <div
      className="absolute inset-0 z-20 flex items-center justify-center"
      style={{ background: 'rgba(0, 0, 0, 0.45)' }}
      onClick={onCancel}
    >
      <div
        className="glass-panel flex flex-col items-center gap-3 p-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Choisir la pièce de promotion"
      >
        <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          Promotion
        </span>
        <div className="flex gap-2">
          {PIECES.map(({ piece, label, white, black }) => (
            <button
              key={piece}
              type="button"
              title={label}
              aria-label={label}
              onClick={() => onPick(piece)}
              className="flex items-center justify-center rounded-lg transition-transform hover:scale-110"
              style={{
                width: 56,
                height: 56,
                fontSize: 40,
                lineHeight: 1,
                background: 'var(--board-light)',
                color: '#111',
              }}
            >
              {color === 'w' ? white : black}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
