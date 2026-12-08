import { useState } from 'react';
import type { Profiles } from '../../hooks/useProfiles';
import type { ProfileDetails } from '../../lib/types';
import { ListRow, RowList } from '../ListRow';
import { Section } from '../Page';

type Platform = 'chesscom' | 'lichess';
const NAME: Record<Platform, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };

/** « Comptes liés »: the Chess.com / Lichess usernames of the profile, or a field to link one. */
export function LinkedAccounts({ details, profiles }: { details: ProfileDetails; profiles: Profiles }) {
  const { profile } = details;
  const linked: Record<Platform, string | undefined> = {
    chesscom: profile.chesscom_username,
    lichess: profile.lichess_username,
  };
  return (
    <Section label="Comptes liés">
      <RowList>
        {(['chesscom', 'lichess'] as const).map((platform) =>
          linked[platform] ? (
            <ListRow key={platform} title={NAME[platform]} detail={linked[platform]} trailing="Lié" />
          ) : (
            <li key={platform} className="px-3 py-1.5">
              <LinkForm platform={platform} onLink={(account) =>
                platform === 'chesscom'
                  ? profiles.linkChessComProfile(profile.username, account)
                  : profiles.linkLichessProfile(profile.username, account)} />
            </li>
          ),
        )}
      </RowList>
    </Section>
  );
}

function LinkForm({ platform, onLink }: { platform: Platform; onLink: (account: string) => Promise<void> }) {
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = `link-${platform}`;

  const submit = async () => {
    const name = account.trim();
    if (!name || busy) return;
    setBusy(true);
    setError('');
    try {
      await onLink(name);
      setAccount('');
    } catch {
      setError(`Compte ${NAME[platform]} introuvable ou service indisponible.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="w-24 text-[15px] font-semibold">{NAME[platform]}</label>
        <input id={id} className="text-input min-w-0 flex-1" placeholder={`Pseudo ${NAME[platform]}`}
          value={account} onChange={(e) => setAccount(e.target.value)} />
        <button type="submit" className="btn btn-text" style={{ color: 'var(--accent)' }} disabled={busy || !account.trim()}>
          {busy ? 'Liaison…' : 'Lier'}
        </button>
      </div>
      {error && <p className="m-0 text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
    </form>
  );
}
