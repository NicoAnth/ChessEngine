import { scoreToBarPercent } from '../../lib/utils';

type Props = {
  /** White-POV score in pawns (see lib/utils.ts parseEval). */
  score: string;
  /** Board seen from Black: White's share then grows from the top. */
  flipped: boolean;
};

/** Thin vertical evaluation bar beside the board. The number itself is shown in the panel. */
export function EvalBar({ score, flipped }: Props) {
  return (
    <div
      aria-hidden="true"
      className="flex w-2.5 flex-none flex-col overflow-hidden rounded-[5px]"
      style={{ background: 'var(--eval-black)', justifyContent: flipped ? 'flex-start' : 'flex-end' }}
    >
      <div
        style={{
          height: `${scoreToBarPercent(score)}%`,
          background: 'var(--eval-white)',
          transition: 'height 0.35s ease',
        }}
      />
    </div>
  );
}
