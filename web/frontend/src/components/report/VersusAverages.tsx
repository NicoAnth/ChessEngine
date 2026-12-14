/**
 * « Par rapport à vos parties »: when the game is the active profile's, its owner's
 * figures next to their usual ones in the same cadence (GET /profiles/{u}/stats),
 * each with a plain verdict (better, worse, faster… or as usual). Hidden with fewer than
 * MIN_GAMES games to compare with.
 */
import { useProfileStats } from '../../hooks/useProfileStats';
import { Classification } from '../../lib/classifications';
import { formatDuration, formatStat, gamesCount } from '../../lib/display';
import type { CadenceKey, PhasePlay, SideStats, TimeSummary } from '../../lib/types';
import { ListRow, RowList } from '../ListRow';
import { Section } from '../Page';

const MIN_GAMES = 3;

type Props = {
  username: string;
  /** The profile's updated_at: refetch after a sync. */
  version?: string;
  cadence: CadenceKey;
  stats: SideStats;
  time: TimeSummary | null;
  phases: PhasePlay[];
};

/** What a figure below / above the usual one means. */
const HIGHER_IS_BETTER: [string, string] = ['moins bien que d’habitude', 'mieux que d’habitude'];
const LOWER_IS_BETTER: [string, string] = ['mieux que d’habitude', 'moins bien que d’habitude'];
const SPEED: [string, string] = ['plus vite que d’habitude', 'plus lentement que d’habitude'];

type Row = { key: string; title: string; game: number; average: number; words: [string, string]; tolerance: number; format: (v: number) => string };

function verdict(row: Row): string {
  const diff = row.game - row.average;
  if (Math.abs(diff) <= row.tolerance) return 'comme d’habitude';
  return row.words[diff < 0 ? 0 : 1];
}

export function VersusAverages({ username, version, cadence, stats: game, time, phases }: Props) {
  const { stats } = useProfileStats(username, { days: null, cadence, platform: null }, version);
  if (!stats || stats.results.games < MIN_GAMES || !game.total_moves) return null;
  const label = stats.cadences.find((c) => c.key === cadence)?.label ?? 'cette cadence';
  const per100 = (label: string) => (100 * (game.counts?.[label] ?? 0)) / (game.total_moves ?? 1);
  const endgame = phases.find((p) => p.phase === 'endgame');
  const usualEndgame = stats.phases.find((p) => p.phase === 'endgame');

  const rows: Row[] = [];
  if (typeof game.accuracy === 'number' && stats.accuracy !== null) {
    rows.push({ key: 'accuracy', title: 'Précision', game: game.accuracy, average: stats.accuracy, words: HIGHER_IS_BETTER, tolerance: 2, format: formatStat });
  }
  if (stats.quality.blunders_per_100 !== null) {
    rows.push({ key: 'blunders', title: 'Grosses erreurs pour 100 coups', game: per100(Classification.BLUNDER),
      average: stats.quality.blunders_per_100, words: LOWER_IS_BETTER, tolerance: 0.5, format: formatStat });
  }
  if (stats.quality.mistakes_per_100 !== null) {
    rows.push({ key: 'mistakes', title: 'Erreurs pour 100 coups', game: per100(Classification.MISTAKE),
      average: stats.quality.mistakes_per_100, words: LOWER_IS_BETTER, tolerance: 0.5, format: formatStat });
  }
  if (endgame?.accuracy != null && usualEndgame?.accuracy != null && endgame.moves >= 3) {
    rows.push({ key: 'endgame', title: 'Précision en finale', game: endgame.accuracy, average: usualEndgame.accuracy,
      words: HIGHER_IS_BETTER, tolerance: 3, format: formatStat });
  }
  if (time && stats.time.average_move_time !== null) {
    rows.push({ key: 'time', title: 'Temps moyen par coup', game: time.average, average: stats.time.average_move_time,
      words: SPEED, tolerance: 0.1 * stats.time.average_move_time, format: formatDuration });
  }
  if (rows.length === 0) return null;

  return (
    <Section label={`Par rapport à vos parties en ${label.toLowerCase()}`}>
      <RowList>
        {rows.map((r) => (
          <ListRow key={r.key} wrapDetail title={r.title}
            detail={`${verdict(r)} · moyenne ${r.format(r.average)} sur ${gamesCount(stats.results.games)}`}
            trailing={r.format(r.game)} />
        ))}
      </RowList>
    </Section>
  );
}
