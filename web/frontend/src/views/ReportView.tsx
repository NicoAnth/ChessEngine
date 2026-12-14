/**
 * « Rapport » tab: the game's key moments first, each one to solve on the board
 * (components/report/KeyMoments), then the whole game at a glance — eval chart,
 * accuracy of each side, the detailed indicators, the move classification counts
 * side by side, the clock when the PGN had one, and the game's difficulty.
 * Clicking the chart opens that move in « Analyse ».
 */
import type { ChessGame } from '../hooks/useChessGame';
import { CLASSIFICATION_ORDER } from '../lib/classifications';
import {
  accuracySummary, formatAccuracy, formatClock, formatDuration, gameMetaLine, playerName, playerWithSide, type Side,
} from '../lib/display';
import type { SideStats, TimeSummary } from '../lib/types';
import ClassificationIcon from '../components/ClassificationIcon';
import { EvalChart } from '../components/analysis/EvalChart';
import { EmptyText, Page, Section, Zone } from '../components/Page';
import { ComparisonTable, type ComparisonRow } from '../components/report/ComparisonTable';
import { KeyMoments } from '../components/report/KeyMoments';

type Props = {
  game: ChessGame;
  /** Names of the active profile (lower case): its moves come first in the key moments. */
  ownerNames: string[];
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

/** The side the profile owner played, from the players' names (null when neither is them). */
function ownerSideOf(white: string | undefined, black: string | undefined, names: string[]): Side | null {
  if (white && names.includes(white.trim().toLowerCase())) return 'White';
  if (black && names.includes(black.trim().toLowerCase())) return 'Black';
  return null;
}

export function ReportView({ game, ownerNames, onOpenPly, onBackToAnalysis }: Props) {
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
        <EmptyText>Le rapport se remplit dès qu'une partie est jouée ou importée : courbe d'évaluation, précision, erreurs et difficulté.</EmptyText>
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
  const classificationRows: ComparisonRow[] = CLASSIFICATION_ORDER.map((c) => ({
    key: c,
    label: c,
    icon: <ClassificationIcon classification={c} size={20} />,
    white: String(game.whiteStats.counts?.[c] ?? 0),
    black: String(game.blackStats.counts?.[c] ?? 0),
  }));

  return (
    <Page eyebrow={gameMetaLine(info) || 'Partie libre'} title={title} subtitle={opening}>
      <KeyMoments
        initialFen={game.initialFen}
        moves={game.moveInsights}
        moments={game.keyMoments}
        ownerSide={ownerSideOf(info?.white, info?.black, ownerNames)}
        onOpenPly={onOpenPly}
      />

      <EvalChart
        insights={game.moveInsights}
        evalChart={game.evalChart}
        currentPly={game.currentPly}
        onSelectPly={onOpenPly}
        height={200}
      />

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

      <div className="grid gap-x-12 gap-y-10" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))' }}>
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
