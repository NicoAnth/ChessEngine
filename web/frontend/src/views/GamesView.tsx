/**
 * « Parties » tab: every list of games in one place.
 *   - the games of the last multi-game PGN import (each opens in « Analyse »);
 *   - the active profile's recent Chess.com / Lichess games, to analyse one;
 *   - the profile's history: a game whose moves are stored reopens at once in
 *     « Analyse » (no new analysis); the others fill in at the next sync.
 */
import { useState } from 'react';
import type { ChessGame } from '../hooks/useChessGame';
import type { Profiles } from '../hooks/useProfiles';
import { formatPgnDate, formatResult } from '../lib/display';
import type { BatchGameSummary, ExternalGame } from '../lib/types';
import { ListRow, RowList } from '../components/ListRow';
import { EmptyText, Page, Section } from '../components/Page';

type Props = {
  game: ChessGame;
  profiles: Profiles;
  /** Switch to « Analyse » (after a game was opened or imported). */
  onShowAnalysis: () => void;
  onShowProfile: () => void;
  /** Reopen a profile game from its stored moves (by source_key). */
  onOpenStoredGame: (sourceKey: string) => void;
};

type Platform = 'chesscom' | 'lichess';
const PLATFORM_NAME: Record<Platform, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };
const RESULT_WORD: Record<string, string> = { win: 'Victoire', loss: 'Défaite', draw: 'Nulle', aborted: 'Annulée' };
const COLOR_WORD: Record<string, string> = { white: 'avec les Blancs', black: 'avec les Noirs' };

const accuracy = (v?: number | null) => (typeof v === 'number' ? v.toFixed(1) : '—');

export function GamesView({ game, profiles, onShowAnalysis, onShowProfile, onOpenStoredGame }: Props) {
  const batch = game.batchResults ?? [];
  const details = profiles.activeProfileDetails;
  const history = details?.history ?? [];

  const openBatchGame = async (summary: BatchGameSummary) => {
    if (await game.loadBatchGame(summary)) onShowAnalysis();
  };

  return (
    <Page title="Parties" subtitle="Les parties importées en lot, vos parties en ligne et l'historique de votre profil.">
      <Section
        label="Dernier lot analysé"
        action={batch.length > 0 && <button type="button" className="btn btn-text" onClick={game.closeBatchResults}>Effacer la liste</button>}
      >
        {batch.length === 0 ? (
          <EmptyText>Importez un fichier PGN de plusieurs parties : chacune est analysée et listée ici, prête à être revue.</EmptyText>
        ) : (
          <RowList>
            {batch.map((g) => (
              <ListRow
                key={g.session_id}
                title={`${g.white} – ${g.black}`}
                detail={g.error ? `Échec de l'analyse : ${g.error}` : [formatPgnDate(g.date), g.opening, `${g.moves} coups`].filter(Boolean).join(' · ')}
                trailing={g.error ? undefined : (
                  <span className="flex items-baseline gap-4">
                    <span className="text-[13px] font-normal" title="Précision Blancs / Noirs" style={{ color: 'var(--muted)' }}>
                      {accuracy(g.white_accuracy)} / {accuracy(g.black_accuracy)}
                    </span>
                    {formatResult(g.result) || '*'}
                  </span>
                )}
                onClick={g.error ? undefined : () => void openBatchGame(g)}
                label={g.error ? undefined : `Revoir ${g.white} contre ${g.black}`}
              />
            ))}
          </RowList>
        )}
      </Section>

      <Section label="Parties en ligne">
        {!details ? (
          <div className="flex flex-col items-start gap-2">
            <EmptyText>Choisissez un profil pour retrouver vos parties Chess.com et Lichess.</EmptyText>
            <button type="button" className="btn btn-link" onClick={onShowProfile}>Aller au profil</button>
          </div>
        ) : !details.profile.chesscom_username && !details.profile.lichess_username ? (
          <div className="flex flex-col items-start gap-2">
            <EmptyText>Liez un compte Chess.com ou Lichess au profil {details.profile.username} pour voir vos parties récentes.</EmptyText>
            <button type="button" className="btn btn-link" onClick={onShowProfile}>Lier un compte</button>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {details.profile.chesscom_username && (
              <OnlineGames platform="chesscom" account={details.profile.chesscom_username}
                fetchGames={() => profiles.fetchChessComGames(details.profile.username)}
                onAnalyse={async (pgn) => { if (await game.importPgn(pgn)) onShowAnalysis(); }}
                isBusy={game.isBusy} />
            )}
            {details.profile.lichess_username && (
              <OnlineGames platform="lichess" account={details.profile.lichess_username}
                fetchGames={() => profiles.fetchLichessGames(details.profile.username)}
                onAnalyse={async (pgn) => { if (await game.importPgn(pgn)) onShowAnalysis(); }}
                isBusy={game.isBusy} />
            )}
          </div>
        )}
      </Section>

      {details && (
        <Section label={`Historique de ${details.profile.username}`}>
          {history.length === 0 ? (
            <EmptyText>Aucune partie importée avec ce profil pour l'instant.</EmptyText>
          ) : (
            <>
            <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>
              Les parties analysées coup par coup se rouvrent d'un clic, sans nouvelle analyse ; les autres se complètent à la prochaine synchronisation.
            </p>
            <RowList>
              {history.map((h) => (
                <ListRow
                  key={h.id}
                  title={`${h.white ?? '?'} – ${h.black ?? '?'}`}
                  detail={[h.user_result && RESULT_WORD[h.user_result], formatPgnDate(h.date), h.time_control, h.opening_name]
                    .filter(Boolean).join(' · ')}
                  trailing={accuracy(h.user_accuracy)}
                  onClick={h.has_moves && h.source_key ? () => onOpenStoredGame(h.source_key!) : undefined}
                  label={h.has_moves ? `Revoir ${h.white ?? '?'} contre ${h.black ?? '?'}` : undefined}
                />
              ))}
            </RowList>
            </>
          )}
        </Section>
      )}
    </Page>
  );
}

/** Recent games of one linked account, fetched on demand. */
function OnlineGames({ platform, account, fetchGames, onAnalyse, isBusy }: {
  platform: Platform;
  account: string;
  fetchGames: () => Promise<ExternalGame[]>;
  onAnalyse: (pgn: string) => Promise<void>;
  isBusy: boolean;
}) {
  const [games, setGames] = useState<ExternalGame[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setGames(await fetchGames());
    } catch {
      setError(`Impossible de récupérer les parties ${PLATFORM_NAME[platform]}.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[15px] font-semibold">
          {PLATFORM_NAME[platform]} <span className="font-normal" style={{ color: 'var(--muted)' }}>· {account}</span>
        </span>
        <button type="button" className="btn btn-text" disabled={loading} onClick={() => void load()}>
          {loading ? 'Récupération…' : games ? 'Actualiser' : 'Récupérer les parties'}
        </button>
      </div>
      {error && <p className="m-0 text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
      {games && games.length === 0 && <EmptyText>Aucune partie récente.</EmptyText>}
      {games && games.length > 0 && (
        <RowList>
          {games.map((g) => (
            <ListRow
              key={g.uuid}
              title={`contre ${g.opponent_username}${g.opponent_rating ? ` (${g.opponent_rating})` : ''}`}
              detail={[
                new Date(g.end_time * 1000).toLocaleDateString('fr-FR'),
                g.time_control,
                COLOR_WORD[g.user_color] ?? '',
                g.analysed ? 'déjà dans le profil' : '',
              ].filter(Boolean).join(' · ')}
              trailing={RESULT_WORD[g.user_result] ?? g.user_result}
              action={
                <button type="button" className="btn btn-text" style={{ color: 'var(--accent)' }}
                  disabled={!g.pgn || isBusy} onClick={() => g.pgn && void onAnalyse(g.pgn)}>
                  Analyser
                </button>
              }
            />
          ))}
        </RowList>
      )}
    </div>
  );
}
