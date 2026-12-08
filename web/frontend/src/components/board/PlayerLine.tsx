type Props = {
  name: string;
  /** « Blancs » / « Noirs », with the rating when known. */
  detail: string;
  /** This side is to move in the displayed position. */
  toMove: boolean;
};

/** Player name above / below the board, aligned with the board (past the eval bar). */
export function PlayerLine({ name, detail, toMove }: Props) {
  return (
    <div className="flex items-baseline gap-2.5 pl-[22px]">
      <span className="truncate text-[15px] font-semibold" title={name}>{name}</span>
      <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{detail}</span>
      {toMove && (
        <span className="ml-auto text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>Au trait</span>
      )}
    </div>
  );
}
