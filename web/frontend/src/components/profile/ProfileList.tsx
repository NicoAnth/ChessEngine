import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Profiles } from '../../hooks/useProfiles';
import { ListRow, RowList } from '../ListRow';
import { EmptyText, Section } from '../Page';

/** The local profiles: pick the active one, create one, delete one. */
export function ProfileList({ profiles }: { profiles: Profiles }) {
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const sorted = useMemo(
    () => [...profiles.profiles].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')),
    [profiles.profiles],
  );

  const create = async () => {
    const name = newName.trim();
    if (!name || creating) return;
    setCreating(true);
    if (await profiles.createProfile(name)) setNewName('');
    setCreating(false);
  };

  const remove = (username: string) => {
    if (window.confirm(`Supprimer le profil « ${username} » et ses statistiques ? Cette action est irréversible.`)) {
      void profiles.deleteProfile(username);
    }
  };

  return (
    <Section
      label="Profils"
      action={profiles.activeProfileUsername && (
        <button type="button" className="btn btn-text" onClick={() => void profiles.selectProfile(null)}>Sans profil</button>
      )}
    >
      {sorted.length === 0 ? (
        <EmptyText>Aucun profil pour l'instant.</EmptyText>
      ) : (
        <RowList>
          {sorted.map((p) => (
            <ListRow
              key={p.username}
              title={p.username}
              detail={[
                `${p.total_games} partie${p.total_games > 1 ? 's' : ''}`,
                p.chesscom_username && 'Chess.com',
                p.lichess_username && 'Lichess',
              ].filter(Boolean).join(' · ')}
              current={p.username === profiles.activeProfileUsername}
              onClick={() => void profiles.selectProfile(p.username)}
              label={`Choisir le profil ${p.username}`}
              action={
                <button type="button" className="btn btn-icon" aria-label={`Supprimer le profil ${p.username}`}
                  title="Supprimer le profil" onClick={() => remove(p.username)}>
                  <Trash2 size={18} strokeWidth={1.8} />
                </button>
              }
            />
          ))}
        </RowList>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <label className="sr-only" htmlFor="new-profile">Nom du nouveau profil</label>
        <input id="new-profile" className="text-input min-w-0 flex-1" placeholder="Nouveau profil"
          value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" className="btn btn-text" style={{ color: 'var(--accent)' }} disabled={creating || !newName.trim()}>
          Créer
        </button>
      </form>
    </Section>
  );
}
