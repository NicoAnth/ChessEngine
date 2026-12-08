import { gameMetaLine, openingLine, playerName, type OpeningStatus } from '../../lib/display';
import type { GameInfo } from '../../lib/types';

type Props = {
  gameInfo: GameInfo | null;
  opening: OpeningStatus | null;
  hasMoves: boolean;
  /** Last engine / server error, shown as plain text under the title. */
  error: string;
};

/** Top of the analysis panel: game metadata, opening name as the title, theory status. */
export function GameHeading({ gameInfo, opening, hasMoves, error }: Props) {
  const players = gameInfo?.white || gameInfo?.black
    ? `${playerName(gameInfo, 'White')} – ${playerName(gameInfo, 'Black')}`
    : '';
  const title = opening?.name ?? (players || 'Nouvelle partie');
  const subtitle = opening
    ? openingLine(opening)
    : hasMoves ? 'Ouverture non répertoriée' : "Jouez un coup sur l'échiquier ou importez une partie.";

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{gameMetaLine(gameInfo) || 'Partie libre'}</span>
      <h1 className="font-display m-0 text-[40px] font-bold leading-[1.05]" style={{ letterSpacing: '-0.03em' }}>{title}</h1>
      <span className="text-sm" style={{ color: 'var(--text-2)' }}>{subtitle}</span>
      {error && <p className="m-0 mt-1 text-sm" style={{ color: 'var(--danger)' }} role="status">{error}</p>}
    </div>
  );
}
