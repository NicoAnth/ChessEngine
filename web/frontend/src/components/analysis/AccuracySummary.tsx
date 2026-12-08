import { accuracySummary, formatAccuracy, playerWithSide } from '../../lib/display';
import type { GameInfo, SideStats } from '../../lib/types';

type Props = {
  gameInfo: GameInfo | null;
  whiteStats: SideStats;
  blackStats: SideStats;
};

/** « Précision »: each side's accuracy as a large number, with its notable moves underneath. */
export function AccuracySummary({ gameInfo, whiteStats, blackStats }: Props) {
  const sides = [
    { side: 'White' as const, stats: whiteStats },
    { side: 'Black' as const, stats: blackStats },
  ];
  return (
    <div className="flex flex-col gap-3">
      <span className="section-label">Précision</span>
      <div className="grid gap-x-6 gap-y-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
        {sides.map(({ side, stats }) => (
          <div key={side} className="flex flex-col gap-1">
            <span className="font-display tabular text-[44px] font-bold leading-none" style={{ letterSpacing: '-0.03em' }}>
              {formatAccuracy(stats)}
            </span>
            <span className="mt-1 text-sm font-semibold">{playerWithSide(gameInfo, side)}</span>
            <span className="text-[13px] leading-[1.45]" style={{ color: 'var(--muted)' }}>{accuracySummary(stats)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
