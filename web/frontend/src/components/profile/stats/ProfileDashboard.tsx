/**
 * The profile statistics (GET /profiles/{u}/stats): filters (période, cadence,
 * plateforme) in one row, then a headline zone (accuracy, score, rating, results,
 * accuracy game by game) and the sections below. Every figure comes from the same
 * filtered games, so the numbers always agree. Refetches after each synced game.
 */
import { useState } from 'react';
import { useProfileStats } from '../../../hooks/useProfileStats';
import { CLASSIFICATION_ORDER, getClassificationColor } from '../../../lib/classifications';
import {
  RESULT_NAME, SIDE_NAME, formatDuration, formatScorePct, formatShortDate, formatSigned, formatStat, gamesCount, resultCount,
} from '../../../lib/display';
import type { CadenceKey, PlatformKey, ProfileDetails, ProfileStats, StatsFilters } from '../../../lib/types';
import ClassificationIcon from '../../ClassificationIcon';
import { ListRow, RowList } from '../../ListRow';
import { EmptyText, Section, Zone } from '../../Page';
import { AccuracyTrend } from './AccuracyTrend';
import { Figure, GroupTable, MeterList, Sparkline } from './StatParts';

const PERIODS: { days: number | null; label: string }[] = [
  { days: 7, label: '7 jours' }, { days: 30, label: '30 jours' }, { days: 90, label: '90 jours' },
  { days: 365, label: '1 an' }, { days: null, label: 'Tout' },
];
const SECTIONS_GRID = { gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))' };

export function ProfileDashboard({ details }: { details: ProfileDetails }) {
  const [filters, setFilters] = useState<StatsFilters>({ days: null, cadence: null, platform: null });
  const { stats, loading, failed } = useProfileStats(details.profile.username, filters, details.profile.updated_at);

  if (!stats) {
    return failed
      ? <p className="m-0 text-[15px]" style={{ color: 'var(--danger)' }}>Impossible de charger les statistiques.</p>
      : <EmptyText>Chargement des statistiques…</EmptyText>;
  }
  return (
    <div className="flex flex-col gap-10" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity 0.2s ease' }} aria-busy={loading}>
      <Filters stats={stats} filters={filters} onChange={setFilters} />
      {stats.results.games === 0 ? (
        <EmptyText>
          Aucune partie analysée {filters.days ? 'sur cette période' : 'pour ce profil'}. Synchronisez vos comptes ou
          élargissez les filtres.
        </EmptyText>
      ) : (
        <>
          <Overview stats={stats} />
          <div className="grid gap-x-12 gap-y-10" style={SECTIONS_GRID}>
            <MoveQuality stats={stats} />
            <Phases stats={stats} />
            <Situations stats={stats} />
            <TimeManagement stats={stats} />
            <Ratings stats={stats} />
            {stats.by_cadence.length > 1 && (
              <Section label="Par cadence"><GroupTable rows={stats.by_cadence} nameHeader="Cadence" /></Section>
            )}
            <Section label="Par couleur"><GroupTable rows={stats.colours.filter((c) => c.games > 0)} nameHeader="Couleur" /></Section>
            <Openings label="Ouvertures avec les Blancs" rows={stats.openings_white} />
            <Openings label="Ouvertures avec les Noirs" rows={stats.openings_black} />
            <Opponents stats={stats} />
            <Records stats={stats} />
          </div>
        </>
      )}
    </div>
  );
}

// ── Filters ──

function Choices<T extends string | number | null>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center">
      <span className="section-label mr-1.5">{label}</span>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className="btn filter-choice" aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Filters({ stats, filters, onChange }: { stats: ProfileStats; filters: StatsFilters; onChange: (f: StatsFilters) => void }) {
  // A chosen cadence or platform stays offered even if the period has none of it.
  const cadences = stats.cadences.map((c) => ({ value: c.key as CadenceKey, label: c.label }));
  if (filters.cadence && !cadences.some((c) => c.value === filters.cadence)) {
    cadences.push({ value: filters.cadence, label: filters.cadence });
  }
  const platforms = stats.platforms.map((p) => ({ value: p.key as PlatformKey, label: p.label }));
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-1">
      <Choices label="Période" value={filters.days}
        options={PERIODS.map((p) => ({ value: p.days, label: p.label }))}
        onChange={(days) => onChange({ ...filters, days })} />
      {(cadences.length > 1 || filters.cadence) && (
        <Choices<CadenceKey | null> label="Cadence" value={filters.cadence}
          options={[{ value: null, label: 'Toutes' }, ...cadences]}
          onChange={(cadence) => onChange({ ...filters, cadence })} />
      )}
      {(platforms.length > 1 || filters.platform) && (
        <Choices<PlatformKey | null> label="Plateforme" value={filters.platform}
          options={[{ value: null, label: 'Toutes' }, ...platforms]}
          onChange={(platform) => onChange({ ...filters, platform })} />
      )}
    </div>
  );
}

// ── Headline zone ──

function Overview({ stats }: { stats: ProfileStats }) {
  const { results } = stats;
  const main = stats.ratings[0];
  return (
    <Zone>
      <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))' }}>
        <Figure label="Précision moyenne" value={formatStat(stats.accuracy)} detail={gamesCount(results.games)} accent />
        <Figure label="Score" value={formatScorePct(results.score)}
          detail={`${results.wins} V · ${results.draws} N · ${results.losses} D`} />
        {main && (
          <Figure label={`Classement ${main.label}`} value={String(main.current)}
            detail={`${formatSigned(main.change)} sur ${gamesCount(main.games)}`} />
        )}
      </div>
      <ResultsBar stats={stats} />
      <AccuracyTrend points={stats.trend} window={stats.trend_window} />
    </Zone>
  );
}

/** Wins, draws and losses as one thin bar, with its legend in words. */
function ResultsBar({ stats }: { stats: ProfileStats }) {
  const { wins, draws, losses } = stats.results;
  const total = wins + draws + losses;
  if (total === 0) return null;
  const parts = ([['win', wins], ['draw', draws], ['loss', losses]] as const).filter(([, n]) => n > 0);
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex h-2 gap-[2px]" role="img"
        aria-label={parts.map(([kind, n]) => `${resultCount(kind, n)} (${Math.round((100 * n) / total)} %)`).join(', ')}>
        {parts.map(([kind, n]) => (
          <span key={kind} className="h-full rounded-full" style={{ flexGrow: n, flexBasis: 0, background: `var(--result-${kind})` }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]" style={{ color: 'var(--text-2)' }}>
        {parts.map(([kind, n]) => (
          <span key={kind} className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: `var(--result-${kind})` }} aria-hidden="true" />
            {resultCount(kind, n)} · {Math.round((100 * n) / total)} %
          </span>
        ))}
      </div>
    </div>
  );
}

// ── Sections ──

function MoveQuality({ stats }: { stats: ProfileStats }) {
  const { quality } = stats;
  if (quality.moves === 0) return null;
  const byLabel = new Map(quality.rows.map((r) => [r.classification, r]));
  const rows = CLASSIFICATION_ORDER.map((label) => byLabel.get(label)).filter((r) => r && r.count > 0);
  const top = Math.max(...rows.map((r) => r!.share));
  return (
    <Section label="Qualité des coups">
      <MeterList rows={rows.map((r) => ({
        key: r!.classification,
        name: r!.classification,
        detail: `${r!.count} coups`,
        icon: <ClassificationIcon classification={r!.classification} size={20} />,
        fraction: top ? r!.share / top : 0,
        value: `${r!.share.toFixed(1)} %`,
        color: getClassificationColor(r!.classification),
      }))} />
      <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>
        Pour 100 coups : {formatStat(quality.blunders_per_100)} grosses erreurs, {formatStat(quality.mistakes_per_100)} erreurs,{' '}
        {formatStat(quality.inaccuracies_per_100)} imprécisions · {quality.moves} coups sur {gamesCount(quality.games)}.
      </p>
    </Section>
  );
}

function Phases({ stats }: { stats: ProfileStats }) {
  const phases = stats.phases.filter((p) => p.moves > 0);
  if (phases.length === 0) return null;
  return (
    <Section label="Par phase de jeu">
      <MeterList rows={phases.map((p) => ({
        key: p.phase,
        name: p.label,
        detail: `${p.moves} coups · ${formatStat(p.blunders_per_100)} grosses erreurs / 100 coups`,
        fraction: (p.accuracy ?? 0) / 100,
        value: formatStat(p.accuracy),
      }))} />
    </Section>
  );
}

function Situations({ stats }: { stats: ProfileStats }) {
  const { critical, ahead, behind } = stats.situations;
  const rows = [
    { key: 'critical', name: 'Positions critiques', detail: 'les coups qui décident de la partie', value: critical },
    { key: 'ahead', name: 'Quand vous êtes mieux', detail: 'évaluation de +0,5 ou plus', value: ahead },
    { key: 'behind', name: 'Quand vous êtes moins bien', detail: 'évaluation de −0,5 ou moins', value: behind },
  ].filter((r) => r.value !== null);
  if (rows.length === 0) return null;
  return (
    <Section label="Précision selon la situation">
      <MeterList rows={rows.map((r) => ({ ...r, fraction: (r.value ?? 0) / 100, value: formatStat(r.value) }))} />
    </Section>
  );
}

/** « Gestion du temps »: what the clock of the synced games says (services/clock.py). */
function TimeManagement({ stats }: { stats: ProfileStats }) {
  const t = stats.time;
  if (t.games === 0) return null;
  const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v)}\u202f%`);
  return (
    <Section label="Gestion du temps">
      <RowList>
        <ListRow wrapDetail title="Temps moyen par coup" detail={`${gamesCount(t.games)} avec la pendule · ${t.moves} coups`}
          trailing={t.average_move_time === null ? '—' : formatDuration(t.average_move_time)} />
        <ListRow wrapDetail title="Temps passé dans l'ouverture" detail="part du temps de base, en moyenne" trailing={pct(t.opening_share)} />
        {t.trouble_moves > 0 && (
          <ListRow wrapDetail title="Erreurs en zeitnot"
            detail={`pour 100 coups joués en zeitnot, contre ${formatStat(t.normal_errors_per_100)} le reste du temps · ${pct(t.trouble_error_share)} de vos erreurs`}
            trailing={formatStat(t.trouble_errors_per_100)} />
        )}
        {t.only_moves > 0 && (
          <ListRow wrapDetail title="Coups uniques joués vite"
            detail={t.fast_miss_rate !== null && t.slow_miss_rate !== null
              ? `ratés ${pct(t.fast_miss_rate)} du temps, contre ${pct(t.slow_miss_rate)} en prenant votre temps`
              : 'positions à un seul bon coup jouées en moins de la moitié de votre temps moyen'}
            trailing={pct(t.only_moves_fast_share)} />
        )}
      </RowList>
    </Section>
  );
}

function Ratings({ stats }: { stats: ProfileStats }) {
  if (stats.ratings.length === 0) return null;
  return (
    <Section label="Classement">
      <RowList>
        {stats.ratings.map((r) => (
          <li key={`${r.platform}-${r.cadence}`} className="list-row flex min-h-14 items-center gap-4 px-3 py-1.5">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[15px] font-semibold">{r.label}</span>
              <span className="truncate text-[13px]" style={{ color: 'var(--muted)' }}>
                {formatSigned(r.change)} sur {gamesCount(r.games)}
              </span>
            </span>
            <Sparkline values={r.points.map((p) => p.rating)} label={`Évolution du classement ${r.label}`} />
            <span className="tabular w-14 shrink-0 text-right text-[15px] font-semibold">{r.current}</span>
          </li>
        ))}
      </RowList>
    </Section>
  );
}

function Openings({ label, rows }: { label: string; rows: ProfileStats['openings_white'] }) {
  if (rows.length === 0) return null;
  return (
    <Section label={label}>
      <GroupTable rows={rows} nameHeader="Ouverture"
        detail={(o) => [o.eco, gamesCount(o.games), `${o.wins} V · ${o.draws} N · ${o.losses} D`].filter(Boolean).join(' · ')} />
    </Section>
  );
}

function Opponents({ stats }: { stats: ProfileStats }) {
  const { opponents } = stats;
  if (opponents.groups.length === 0) return null;
  return (
    <Section label="Face à vos adversaires">
      <GroupTable rows={opponents.groups} nameHeader="Niveau (écart de 50 points)" />
      {opponents.average_elo !== null && opponents.average_gap !== null && (
        <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>
          Adversaire moyen : {opponents.average_elo} ({formatSigned(opponents.average_gap)} par rapport à vous).
        </p>
      )}
    </Section>
  );
}

function Records({ stats }: { stats: ProfileStats }) {
  const { current, best_win_streak: bestStreak, best_game: best } = stats.streaks;
  return (
    <Section label="Séries et records">
      <RowList>
        {current.kind && (
          <ListRow title="Série en cours" detail="parties consécutives au même résultat"
            trailing={resultCount(current.kind, current.length)} />
        )}
        <ListRow title="Meilleure série de victoires" detail="sur la période choisie" trailing={resultCount('win', bestStreak)} />
        {best && (
          <ListRow title="Meilleure partie"
            detail={[`contre ${best.opponent ?? '?'}${best.opponent_elo ? ` (${best.opponent_elo})` : ''}`,
              formatShortDate(best.played_at), `avec les ${SIDE_NAME[best.side]}`,
              best.result && RESULT_NAME[best.result][0]].filter(Boolean).join(' · ')}
            trailing={formatStat(best.accuracy)} />
        )}
      </RowList>
    </Section>
  );
}
