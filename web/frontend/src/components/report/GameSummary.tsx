/**
 * « Le fil de la partie »: the game told in a few sentences (who was better and
 * when, where it was decided, a win let slip, how it ended) and the share of the
 * game each side was better. Facts from services/game_report.py, wording from
 * lib/display.ts.
 */
import { formatChance, storyHeadline, storySentences } from '../../lib/display';
import type { GameReport, MoveInsight } from '../../lib/types';
import { Zone } from '../Page';
import { Figure } from '../profile/stats/StatParts';

export function GameSummary({ report, moves }: { report: GameReport; moves: MoveInsight[] }) {
  const { story, opening } = report;
  if (!story.plies) return null;
  const sentences = storySentences(story, opening, moves);
  return (
    <Zone>
      <div className="flex flex-col gap-3">
        <span className="section-label">Le fil de la partie</span>
        <h2 className="font-display m-0 text-[30px] font-bold leading-tight" style={{ letterSpacing: '-0.02em' }}>
          {storyHeadline(story, moves)}
        </h2>
        <div className="flex max-w-3xl flex-col gap-2">
          {sentences.map((s) => <p key={s} className="m-0 text-[15px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{s}</p>)}
        </div>
      </div>
      <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))' }}>
        <Figure label="Les Blancs mieux" value={formatChance(story.share.white)} detail="de la partie" />
        <Figure label="Équilibre" value={formatChance(story.share.equal)} detail="de la partie" />
        <Figure label="Les Noirs mieux" value={formatChance(story.share.black)} detail="de la partie" />
      </div>
    </Zone>
  );
}
