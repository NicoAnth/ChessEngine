/**
 * « Rapport » tab, from the story to the details:
 *   1. the game told in a few sentences and the share of the game each side was
 *      better (components/report/GameSummary, facts from services/game_report.py);
 *   2. the key moments, each one to solve on the board (KeyMoments);
 *   3. the eval chart and, with clock times, the clock chart (ClockChart);
 *   4. accuracy and difficulty, then the owner's figures against their usual ones
 *      in the same cadence (VersusAverages);
 *   5. play phase by phase, every error of the game (ErrorList), the indicators,
 *      the classification counts and the clock, side by side.
 * Clicking the charts or an error opens that move in « Analyse ».
 */
import type { ChessGame } from '../hooks/useChessGame';
import { CLASSIFICATION_ORDER } from '../lib/classifications';
import {
  accuracySummary, formatAccuracy, formatClock, formatDuration, formatStat, gameMetaLine, phaseErrorMarks, phaseErrors,
  playerName, playerWithSide, type Side,
} from '../lib/display';
import type { PhasePlay, SideStats, TimeSummary } from '../lib/types';
import ClassificationIcon from '../components/ClassificationIcon';
import { EvalChart } from '../components/analysis/EvalChart';
import { EmptyText, Page, Section, Zone } from '../components/Page';
import { ClockChart } from '../components/report/ClockChart';
import { ComparisonTable, type ComparisonRow } from '../components/report/ComparisonTable';
import { ErrorList } from '../components/report/ErrorList';
import { GameSummary } from '../components/report/GameSummary';
import { KeyMoments } from '../components/report/KeyMoments';
import { VersusAverages } from '../components/report/VersusAverages';

type Props = {
  game: ChessGame;
  /** Names of the active profile (lower case): its moves come first in the key moments. */
  ownerNames: string[];
  /** The active profile, to compare the game with its usual figures. */
  profile: { username: string; updatedAt?: string } | null;
  /** Show this ply in the « Analyse » tab. */
  onOpenPly: (ply: number) => void;
  onBackToAnalysis: () => void;
};

const percent = (v?: number) => (v === undefined ? '—' : `${Math.round(v)} %`);

/** Indicators of src/analysis/player_stats.py, in reading order. */
const INDICATORS: { key: string; label: string; hint: string; value: (s: SideStats) => string }[] = [
  { key: 'best', label: 'Meilleurs coups', hint: 'Part des coups identiques au premier choix du moteur.', value: (s) => percent(s.best_move_percentage) },
  { key: 'precision', label: 'Précision pondérée', hint: "Qualité des coups pondérée par leur impact sur la position.", value: (s) => percent(s.precision) },
  { key: 'critical', label: 'Précision critique', hint: "Coups joués quand l'évaluation basculait ou que la position était complexe.", value: (s) => percent(s.critical_accuracy) },
  { key: 'acpl', label: 'Perte moyenne (ACPL)', hint: 'Centièmes de pion perdus par coup ; sous 30, c’est très bon.', value: (s) => (s.acpl === undefined ? '—' : String(Math.round(s.acpl))) },
  { key: 'consistency', label: 'Régularité', hint: 'Constance de la qualité des coups au fil de la partie.', value: (s) => percent(s.consistency) },
  { key: 't1', label: 'En avance', hint: "Précision en position favorable : savoir convertir l'avantage.", value: (s) => percent(s.t1_accuracy) },
  { key: 't2', label: 'En défense', hint: 'Précision en position difficile : résister sous la pression.', value: (s) => percent(s.t2_accuracy) },
];

/** « Facile » … « Très difficile » for a 0-10 difficulty. */
function difficultyWord(value: number): string {
  if (value >= 8) return 'Très difficile';
  if (value >= 6) return 'Difficile';
  if (value >= 4) return 'Moyenne';
  return 'Facile';
}

const oneDecimal = (v: number) => String(Math.round(v * 10) / 10);

/** The clock of each side (services/clock.py), one measure per row. */
const CLOCK_ROWS: { key: string; label: string; hint: string; value: (t: TimeSummary) => string }[] = [
  { key: 'average', label: 'Temps moyen par coup', hint: 'Lu dans les temps de pendule du PGN.', value: (t) => formatDuration(t.average) },
  { key: 'opening', label: "Temps dans l'ouverture", hint: 'Part du temps de base passée dans la phase d’ouverture.', value: (t) => `${Math.round((100 * t.opening) / t.base)} %` },
  { key: 'trouble', label: 'Coups en zeitnot', hint: 'Joués avec moins de 10 % du temps de base (10 s au moins).', value: (t) => String(t.trouble_moves) },
  { key: 'trouble-errors', label: 'Erreurs en zeitnot', hint: 'Erreurs et grosses erreurs commises en zeitnot, sur toutes celles de la partie.', value: (t) => `${t.trouble_errors} / ${t.errors}` },
  { key: 'fast', label: 'Coups uniques joués vite', hint: 'Positions à un seul bon coup jouées en moins de la moitié du temps moyen.', value: (t) => `${t.only_moves_fast} / ${t.only_moves}` },
  { key: 'final', label: 'Pendule au dernier coup', hint: 'Temps restant après le dernier coup du camp.', value: (t) => (typeof t.final_clock === 'number' ? formatClock(t.final_clock) : '—') },
];

const PHASES: { phase: PhasePlay['phase']; label: string }[] = [
  { phase: 'opening', label: 'Ouverture' }, { phase: 'middlegame', label: 'Milieu de partie' }, { phase: 'endgame', label: 'Finale' },
];

/** One side's play in a phase: accuracy, then its errors on a second line. */
function phaseCell(play?: PhasePlay) {
  if (!play || !play.moves) return '—';
  return (
    <span className="flex flex-col items-end">
      <span>{formatStat(play.accuracy)}</span>
      <span className="font-body text-[12px] font-normal" style={{ color: 'var(--muted)' }} title={phaseErrors(play)}>
        {phaseErrorMarks(play)}
      </span>
    </span>
  );
}

/** « coups 1 à 9 », the moves both sides played in that phase. */
function phaseRange(white?: PhasePlay, black?: PhasePlay): string {
  const firsts = [white?.first_move, black?.first_move].filter((n): n is number => typeof n === 'number');
  const lasts = [white?.last_move, black?.last_move].filter((n): n is number => typeof n === 'number');
  return firsts.length ? `Coups ${Math.min(...firsts)} à ${Math.max(...lasts)}.` : 'Pas atteinte dans cette partie.';
}

/** The side the profile owner played, from the players' names (null when neither is them). */
function ownerSideOf(white: string | undefined, black: string | undefined, names: string[]): Side | null {
  if (white && names.includes(white.trim().toLowerCase())) return 'White';
  if (black && names.includes(black.trim().toLowerCase())) return 'Black';
  return null;
}

export function ReportView({ game, ownerNames, profile, onOpenPly, onBackToAnalysis }: Props) {
  const info = game.gameInfo;
  const white = playerName(info, 'White');
  const black = playerName(info, 'Black');
  const title = info?.white || info?.black ? `${white} – ${black}` : 'Rapport de partie';
  const opening = game.lastOpening?.name
    ? [game.lastOpening.eco, game.lastOpening.name].filter(Boolean).join(' · ')
    : undefined;

  if (game.moveInsights.length === 0) {
    return (
      <Page title="Rapport de partie">
        <EmptyText>
          Le rapport se remplit dès qu'une partie est jouée ou importée : le fil de la partie, ses moments clés à rejouer,
          la précision phase par phase, toutes les erreurs et la pendule.
        </EmptyText>
        <div><button type="button" className="btn btn-text" onClick={onBackToAnalysis}>Retour à l'analyse</button></div>
      </Page>
    );
  }

  const stats: Record<Side, SideStats> = { White: game.whiteStats, Black: game.blackStats };
  const difficulty = game.difficulty;
  const indicatorRows: ComparisonRow[] = INDICATORS.map((m) => ({
    key: m.key, label: m.label, hint: m.hint, white: m.value(game.whiteStats), black: m.value(game.blackStats),
  }));
  if (difficulty) {
    indicatorRows.push({
      key: 'difficulty', label: 'Difficulté rencontrée', hint: 'Complexité des positions que chaque camp a dû résoudre, sur 10.',
      white: oneDecimal(difficulty.white), black: oneDecimal(difficulty.black),
    });
  }
  const clockRows: ComparisonRow[] = game.whiteTime || game.blackTime
    ? CLOCK_ROWS.map((r) => ({
      key: r.key, label: r.label, hint: r.hint,
      white: game.whiteTime ? r.value(game.whiteTime) : '—',
      black: game.blackTime ? r.value(game.blackTime) : '—',
    }))
    : [];
  const report = game.report;
  const phaseRows: ComparisonRow[] = PHASES.map(({ phase, label }) => {
    const w = report.phases.white.find((p) => p.phase === phase);
    const b = report.phases.black.find((p) => p.phase === phase);
    return { key: phase, label, hint: phaseRange(w, b), white: phaseCell(w), black: phaseCell(b) };
  }).filter((row) => row.white !== '—' || row.black !== '—');
  const ownerSide = ownerSideOf(info?.white, info?.black, ownerNames);
  const ownerTime = ownerSide === 'White' ? game.whiteTime : ownerSide === 'Black' ? game.blackTime : null;
  const classificationRows: ComparisonRow[] = CLASSIFICATION_ORDER.map((c) => ({
    key: c,
    label: c,
    icon: <ClassificationIcon classification={c} size={20} />,
    white: String(game.whiteStats.counts?.[c] ?? 0),
    black: String(game.blackStats.counts?.[c] ?? 0),
  }));

  return (
    <Page eyebrow={gameMetaLine(info) || 'Partie libre'} title={title} subtitle={opening}>
      <GameSummary report={report} moves={game.moveInsights} />

      <KeyMoments
        initialFen={game.initialFen}
        moves={game.moveInsights}
        moments={game.keyMoments}
        ownerSide={ownerSide}
        onOpenPly={onOpenPly}
      />

      <EvalChart
        insights={game.moveInsights}
        evalChart={game.evalChart}
        currentPly={game.currentPly}
        onSelectPly={onOpenPly}
        height={200}
      />
      <ClockChart moves={game.moveInsights} base={game.whiteTime?.base ?? game.blackTime?.base} />

      <Zone>
        <Section label="Précision">
          <div className="grid gap-x-6 gap-y-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))' }}>
            {(['White', 'Black'] as const).map((side) => (
              <div key={side} className="flex flex-col gap-1">
                <span className="font-display tabular text-[64px] font-bold leading-none" style={{ letterSpacing: '-0.04em' }}>
                  {formatAccuracy(stats[side])}
                </span>
                <span className="mt-1.5 text-[15px] font-semibold">{playerWithSide(info, side)}</span>
                <span className="text-sm" style={{ color: 'var(--muted)' }}>{accuracySummary(stats[side])}</span>
              </div>
            ))}
            {difficulty && (
              <div className="flex flex-col gap-1">
                <span className="font-display tabular text-[64px] font-bold leading-none" style={{ letterSpacing: '-0.04em', color: 'var(--accent)' }}>
                  {oneDecimal(difficulty.overall)}<span className="text-2xl" style={{ color: 'var(--muted)' }}> / 10</span>
                </span>
                <span className="mt-1.5 text-[15px] font-semibold">Difficulté : {difficultyWord(difficulty.overall).toLowerCase()}</span>
                <span className="text-sm" style={{ color: 'var(--muted)' }}>Complexité de la partie pour les deux camps</span>
              </div>
            )}
          </div>
        </Section>
      </Zone>

      {ownerSide && profile && (
        <VersusAverages
          username={profile.username}
          version={profile.updatedAt}
          cadence={report.cadence}
          stats={stats[ownerSide]}
          time={ownerTime}
          phases={report.phases[ownerSide === 'White' ? 'white' : 'black']}
        />
      )}

      <div className="grid gap-x-12 gap-y-10" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))' }}>
        {phaseRows.length > 0 && (
          <Section label="Phases de jeu">
            <ComparisonTable whiteName={white} blackName={black} rows={phaseRows} />
          </Section>
        )}
        <ErrorList errors={report.errors} moves={game.moveInsights} ownerSide={ownerSide} onOpenPly={onOpenPly} />
        <Section label="Indicateurs">
          <ComparisonTable whiteName={white} blackName={black} rows={indicatorRows} />
        </Section>
        <Section label="Classification des coups">
          <ComparisonTable whiteName={white} blackName={black} rows={classificationRows} />
        </Section>
        {clockRows.length > 0 && (
          <Section label="Pendule">
            <ComparisonTable whiteName={white} blackName={black} rows={clockRows} />
          </Section>
        )}
      </div>
    </Page>
  );
}
