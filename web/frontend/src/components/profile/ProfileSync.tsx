import { useState } from 'react';
import type { Profiles } from '../../hooks/useProfiles';
import { formatDateTime } from '../../lib/display';
import type { ProfileDetails, SyncOutcome, SyncProgress } from '../../lib/types';
import { Section } from '../Page';

const PLATFORM: Record<string, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };
const LIMITS = [20, 50, 100, 200];
/** « 1 partie ajoutée », « 3 parties ajoutées »: every word of `words` agrees with `n`. */
const plural = (n: number, words: string) => `${n} ${n > 1 ? words.split(' ').map((w) => `${w}s`).join(' ') : words}`;

/**
 * « Synchronisation »: analyses the linked accounts' games that the profile does not
 * have yet, or has without their moves (stored before the move-by-move analysis),
 * newest first, `limit` per run. The progress stays inline (the rest of the app
 * remains usable) and the stats fill in after each analysed game.
 */
export function ProfileSync({ details, profiles }: { details: ProfileDetails; profiles: Profiles }) {
  const [limit, setLimit] = useState(50);
  const { profile } = details;
  const accounts = [profile.chesscom_username && 'Chess.com', profile.lichess_username && 'Lichess'].filter(Boolean);
  if (accounts.length === 0) return null;
  const progress = profiles.syncProgress;

  const action = progress ? (
    <button type="button" className="btn btn-text" onClick={profiles.stopSync}>Arrêter</button>
  ) : (
    <div className="flex items-center gap-2">
      <label htmlFor="sync-limit" className="sr-only">Nombre de parties à analyser</label>
      <select id="sync-limit" className="text-input" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
        {LIMITS.map((n) => <option key={n} value={n}>{n} parties</option>)}
      </select>
      <button type="button" className="btn btn-text" style={{ color: 'var(--accent)' }}
        onClick={() => void profiles.syncProfile(limit)}>
        Synchroniser
      </button>
    </div>
  );

  return (
    <Section label="Synchronisation" action={action}>
      {progress
        ? <ProgressLine progress={progress} accounts={accounts.join(' et ')} />
        : <IdleLine outcome={profiles.syncOutcome} lastSyncedAt={profile.last_synced_at} accounts={accounts.join(' et ')} />}
    </Section>
  );
}

function ProgressLine({ progress, accounts }: { progress: SyncProgress; accounts: string }) {
  const { gameCurrent, gameTotal, moveCurrent, moveTotal } = progress;
  const fraction = gameTotal
    ? (Math.max(0, gameCurrent - 1) + (moveTotal ? moveCurrent / moveTotal : 0)) / gameTotal
    : 0;
  const percent = Math.round(Math.min(1, fraction) * 100);
  const text = progress.phase === 'fetching'
    ? `Recherche des nouvelles parties sur ${accounts}…`
    : gameTotal === 0
      ? 'Aucune nouvelle partie.'
      : [`Partie ${gameCurrent} sur ${gameTotal}`, progress.label, progress.source && PLATFORM[progress.source]]
        .filter(Boolean).join(' · ');
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2">
      <span className="text-[15px]">{text}</span>
      <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--raise)' }}>
        <div className="h-full rounded-full" style={{ width: `${percent}%`, background: 'var(--accent)', transition: 'width 0.3s ease' }} />
      </div>
      <span className="tabular text-[13px]" style={{ color: 'var(--muted)' }}>
        {progress.phase === 'fetching'
          ? 'Préparation…'
          : `${percent} % · ${[plural(progress.added, 'partie ajoutée'), progress.refreshed ? plural(progress.refreshed, 'partie complétée') : '']
            .filter(Boolean).join(', ')}, les statistiques se mettent à jour au fil de l'analyse`}
      </span>
    </div>
  );
}

function outcomeText(outcome: SyncOutcome): string {
  const done = [plural(outcome.added, 'nouvelle partie analysée')];
  if (outcome.refreshed) done.push(`${plural(outcome.refreshed, 'partie')} du profil complétée${outcome.refreshed > 1 ? 's' : ''} coup par coup`);
  const added = done.join(', ');
  const failed = outcome.failed
    ? ` ${plural(outcome.failed, 'partie')} n'${outcome.failed > 1 ? 'ont' : 'a'} pas pu être ${outcome.failed > 1 ? 'analysées' : 'analysée'}.`
    : '';
  if (outcome.cancelled) return `Synchronisation arrêtée : ${added}.${failed}`;
  if (outcome.total === 0) return 'Aucune nouvelle partie : le profil est à jour.';
  return `${added[0].toUpperCase()}${added.slice(1)}.${failed}`;
}

function IdleLine({ outcome, lastSyncedAt, accounts }: { outcome: SyncOutcome | null; lastSyncedAt?: string | null; accounts: string }) {
  const last = formatDateTime(lastSyncedAt);
  return (
    <div className="flex flex-col gap-1.5">
      {outcome?.error ? (
        <p className="m-0 text-[15px]" style={{ color: 'var(--danger)' }}>{outcome.error}</p>
      ) : outcome ? (
        <p className="m-0 text-[15px]">{outcomeText(outcome)}</p>
      ) : null}
      {outcome?.warnings.map((w) => <p key={w} className="m-0 text-[15px]" style={{ color: 'var(--danger)' }}>{w}</p>)}
      <p className="m-0 max-w-xl text-[13px] leading-relaxed" style={{ color: 'var(--muted)' }}>
        {last ? `Dernière synchronisation le ${last}. ` : ''}
        Analyse vos parties {accounts} les plus récentes qui ne sont pas encore dans le profil, ou pas encore
        analysées coup par coup avec la pendule, environ 7 secondes chacune. Relancez pour remonter plus loin dans
        l'historique.
      </p>
    </div>
  );
}
