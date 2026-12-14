/**
 * « Profil » tab: choose / create / delete a local profile, link its Chess.com and
 * Lichess accounts, sync their games, and read its statistics (accuracy overall and
 * by colour, by time control, most played openings). Synced games and games
 * imported while a profile is active are attached to it (see
 * web/backend/services/profile_sync.py and importer.py).
 */
import type { Profiles } from '../hooks/useProfiles';
import type { ProfileDetails } from '../lib/types';
import { ListRow, RowList } from '../components/ListRow';
import { EmptyText, Page, Section, Zone } from '../components/Page';
import { LinkedAccounts } from '../components/profile/LinkedAccounts';
import { ProfileList } from '../components/profile/ProfileList';
import { ProfileSync } from '../components/profile/ProfileSync';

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
            <ProfileStats details={details} />
            <LinkedAccounts details={details} profiles={profiles} />
          </div>
        ) : (
          <EmptyText>Choisissez un profil dans la liste ou créez-en un. Sans profil, les parties sont analysées mais pas conservées.</EmptyText>
        )}
      </div>
    </Page>
  );
}

function ProfileStats({ details }: { details: ProfileDetails }) {
  const { stats } = details;
  const pct = (v: number, n: number) => (n > 0 ? v.toFixed(1) : '—');
  const big = [
    { label: 'Précision globale', value: pct(stats.overall_accuracy, stats.analysed_games), detail: games(stats.analysed_games), accent: true },
    { label: 'Avec les Blancs', value: pct(stats.accuracy_white, stats.games_as_white), detail: games(stats.games_as_white) },
    { label: 'Avec les Noirs', value: pct(stats.accuracy_black, stats.games_as_black), detail: games(stats.games_as_black) },
  ];
  return (
    <>
      <Zone>
        <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))' }}>
          {big.map((s) => (
            <div key={s.label} className="flex flex-col gap-1">
              <span className="section-label">{s.label}</span>
              <span className="font-display tabular text-[52px] font-bold leading-none"
                style={{ letterSpacing: '-0.04em', color: s.accent ? 'var(--accent)' : undefined }}>
                {s.value}
              </span>
              <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{s.detail}</span>
            </div>
          ))}
        </div>
      </Zone>

      <div className="grid gap-x-12 gap-y-10" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))' }}>
        <Section label="Précision par cadence">
          {stats.by_time_control.length === 0 ? <EmptyText>Pas encore de données.</EmptyText> : (
            <RowList>
              {stats.by_time_control.map((row) => (
                <ListRow key={row.time_control} title={row.time_control} detail={games(row.games)} trailing={row.accuracy.toFixed(1)} />
              ))}
            </RowList>
          )}
        </Section>
        <Section label="Ouvertures les plus jouées">
          {stats.top_openings.length === 0 ? <EmptyText>Pas encore de données.</EmptyText> : (
            <RowList>
              {stats.top_openings.map((op) => (
                <ListRow key={`${op.eco}-${op.name}`} title={op.name} detail={op.eco} trailing={games(op.games)} />
              ))}
            </RowList>
          )}
        </Section>
      </div>
    </>
  );
}
