/**
 * « Profil » tab: choose / create / delete a local profile, link its Chess.com and
 * Lichess accounts, sync their games, and read its statistics (see
 * components/profile/stats/ProfileDashboard.tsx). Synced games and games imported
 * while a profile is active are attached to it (see
 * web/backend/services/profile_sync.py and importer.py).
 */
import type { Profiles } from '../hooks/useProfiles';
import { EmptyText, Page } from '../components/Page';
import { LinkedAccounts } from '../components/profile/LinkedAccounts';
import { ProfileList } from '../components/profile/ProfileList';
import { ProfileSync } from '../components/profile/ProfileSync';
import { ProfileDashboard } from '../components/profile/stats/ProfileDashboard';

const games = (n: number) => `${n} partie${n > 1 ? 's' : ''}`;

export function ProfileView({ profiles }: { profiles: Profiles }) {
  const details = profiles.activeProfileDetails;
  return (
    <Page
      eyebrow={details ? 'Profil actif' : undefined}
      title={details?.profile.username ?? 'Profils'}
      subtitle={details
        ? `${games(details.stats.analysed_games)} analysée${details.stats.analysed_games > 1 ? 's' : ''} · vos parties en ligne synchronisées et celles importées avec ce profil actif.`
        : 'Un profil suit votre précision au fil des parties que vous synchronisez ou importez.'}
    >
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[300px_minmax(0,1fr)]">
        <ProfileList profiles={profiles} />
        {details ? (
          <div className="flex min-w-0 flex-col gap-10">
            <ProfileSync details={details} profiles={profiles} />
            <ProfileDashboard details={details} />
            <LinkedAccounts details={details} profiles={profiles} />
          </div>
        ) : (
          <EmptyText>Choisissez un profil dans la liste ou créez-en un. Sans profil, les parties sont analysées mais pas conservées.</EmptyText>
        )}
      </div>
    </Page>
  );
}
