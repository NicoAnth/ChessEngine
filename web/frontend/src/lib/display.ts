/**
 * French display text derived from API data — pure functions, no React.
 * The analysis panel, the move list, the eval chart and the report all read their
 * wording from here, so a sentence is changed in one place.
 */
import {
  Classification,
  ERROR_CLASSIFICATIONS,
  NOTABLE_CLASSIFICATIONS,
  countLabel,
} from './classifications';
import type { GameInfo, LastOpeningInfo, MoveInsight, SideStats, TrainingCard } from './types';
import { MINUS, formatScore, parseEval } from './utils';

export type Side = 'White' | 'Black';

export const SIDE_NAME: Record<Side, string> = { White: 'Blancs', Black: 'Noirs' };

// ── Moves ──

/** « 16. Nxb5 » for White, « 16… Nxb5 » for Black. */
export function moveLabel(insight: MoveInsight): string {
  return `${insight.move_num}${insight.side === 'White' ? '.' : '…'} ${insight.san}`;
}

/** A score in pawns that encodes a forced mate (see lib/utils.ts parseEval). */
function isMateScore(pawns: number): boolean {
  return parseEval(pawns).mateIn !== null;
}

/**
 * Eval change caused by a move, for the side that played it: « +0.4 », « −1.9 ».
 * Empty when negligible (under 0.3 pawn), for theory moves and around mates.
 */
export function moverDelta(insight: MoveInsight): string {
  if (insight.classification === Classification.THEORY) return '';
  if (isMateScore(insight.score_before) || isMateScore(insight.score_after)) return '';
  const change = insight.score_change ?? insight.score_after - insight.score_before;
  const rounded = Math.round(change * 10) / 10;
  if (Math.abs(rounded) < 0.3) return '';
  return `${rounded > 0 ? '+' : MINUS}${Math.abs(rounded).toFixed(1)}`;
}

/** Why the last move got its label, in one sentence ('' when there is nothing to add). */
export function verdictNote(insight: MoveInsight): string {
  if (insight.classification === Classification.UNKNOWN) return 'Coup non analysé : Stockfish était indisponible.';
  if (insight.best_move) return `Stockfish préférait ${insight.best_move}, indiqué par la flèche verte.`;
  if (insight.classification === Classification.THEORY) return 'Coup de théorie.';
  if (insight.player_move_rank === 0) return 'Premier choix du moteur.';
  return '';
}

// ── Evaluation (White's point of view, string or number in pawns) ──

/** The big number of the panel: « +1.3 », « M3 », « 1–0 » once mate is on the board. */
export function evalHeadline(score: string | number): string {
  const { pawns, mateIn } = parseEval(score);
  if (mateIn === 0) return pawns > 0 ? '1–0' : '0–1';
  return formatScore(score);
}

/** The sentence under the big number. */
export function evalCaption(score: string | number): string {
  const { pawns, mateIn } = parseEval(score);
  const leader = pawns > 0 ? 'Blancs' : 'Noirs';
  if (mateIn === 0) return 'Échec et mat';
  if (mateIn !== null) return `Mat en ${mateIn} pour les ${leader}`;
  if (Math.abs(pawns) <= 0.3) return 'Position équilibrée';
  return `Avantage aux ${leader}`;
}

// ── Players ──

/** « 1 super coup · 2 imprécisions », or « … · aucune erreur ». Empty without analysed moves. */
export function accuracySummary(stats: SideStats): string {
  if (!stats.total_moves) return '';
  const counts = stats.counts ?? {};
  const parts = NOTABLE_CLASSIFICATIONS
    .filter((c) => (counts[c] ?? 0) > 0)
    .map((c) => countLabel(c, counts[c]));
  if (ERROR_CLASSIFICATIONS.every((c) => !counts[c])) parts.push('aucune erreur');
  return parts.join(' · ');
}

/** « 96.8 », or « — » before any analysed move. */
export function formatAccuracy(stats: SideStats): string {
  return stats.total_moves && stats.accuracy !== undefined ? stats.accuracy.toFixed(1) : '—';
}

/** Player's name from the PGN headers, or « Blancs » / « Noirs ». */
export function playerName(info: GameInfo | null, side: Side): string {
  const name = side === 'White' ? info?.white : info?.black;
  return name && name !== '?' ? name : SIDE_NAME[side];
}

/** « Paul Morphy, Blancs », or just « Blancs » when the name is unknown. */
export function playerWithSide(info: GameInfo | null, side: Side): string {
  const name = playerName(info, side);
  return name === SIDE_NAME[side] ? name : `${name}, ${SIDE_NAME[side]}`;
}

// ── Game metadata ──

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** PGN date « 2024.03.05 » → « 5 mars 2024 », « 1858.??.?? » → « 1858 », unknown → ''. */
export function formatPgnDate(raw?: string): string {
  if (!raw) return '';
  const [year, month, day] = raw.split('.');
  if (!year || year.includes('?')) return '';
  const m = Number(month);
  const d = Number(day);
  if (!m || Number.isNaN(m) || m > 12) return year;
  if (!d || Number.isNaN(d)) return `${MONTHS[m - 1]} ${year}`;
  return `${d} ${MONTHS[m - 1]} ${year}`;
}

/** ISO-8601 instant → « 14 décembre à 13:05 » (the year only when it is not this one). */
export function formatDateTime(iso?: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear() === now.getFullYear() ? '' : ` ${date.getFullYear()}`;
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${year} à ${time}`;
}

/** « 1–0 », « 0–1 », « ½–½ »; '' for an unfinished game. */
export function formatResult(result?: string): string {
  if (result === '1-0') return '1–0';
  if (result === '0-1') return '0–1';
  if (result === '1/2-1/2') return '½–½';
  return '';
}

/** Line above the title: « Partie de l'Opéra · Paris · 1858 · 1–0 ». */
export function gameMetaLine(info: GameInfo | null): string {
  if (!info) return '';
  const known = (v?: string) => (v && v !== '?' ? v : '');
  return [known(info.event), known(info.site), formatPgnDate(info.date), formatResult(info.result)]
    .filter(Boolean)
    .join(' · ');
}

// ── Opening ──

/** Last ply that is still theory (0-based index into insights), -1 when none. */
export function lastTheoryIndex(insights: MoveInsight[]): number {
  let last = -1;
  insights.forEach((m, i) => { if (m.opening?.name) last = i; });
  return last;
}

export type OpeningStatus = {
  eco?: string;
  name: string;
  /** The displayed position is still in known theory. */
  inTheory: boolean;
  /** Move number of the first move out of theory, null while the game never left it. */
  theoryLeftAtMove: number | null;
};

/**
 * Opening of the position after `ply`: the move's own opening while in theory,
 * then the game's last theoretical opening. Null when no opening was recognised.
 */
export function openingStatus(
  insights: MoveInsight[],
  ply: number,
  lastOpening: LastOpeningInfo | null,
): OpeningStatus | null {
  const lastTheory = lastTheoryIndex(insights);
  const fallback = lastOpening?.name ? lastOpening : insights[lastTheory]?.opening;
  if (!fallback?.name) return null;

  const theoryLeftAtMove = lastTheory >= 0 && lastTheory < insights.length - 1
    ? Math.floor((lastTheory + 1) / 2) + 1
    : null;
  const current = ply > 0 ? insights[ply - 1]?.opening : null;
  if (current?.name) return { eco: current.eco, name: current.name, inTheory: true, theoryLeftAtMove };
  return { eco: fallback.eco, name: fallback.name, inTheory: ply === 0, theoryLeftAtMove };
}

/** « C41, dans la théorie » / « C41, théorie quittée au 11e coup ». */
export function openingLine(status: OpeningStatus): string {
  const tail = status.inTheory || status.theoryLeftAtMove === null
    ? 'dans la théorie'
    : `théorie quittée au ${status.theoryLeftAtMove === 1 ? '1er' : `${status.theoryLeftAtMove}e`} coup`;
  return status.eco ? `${status.eco}, ${tail}` : tail.charAt(0).toUpperCase() + tail.slice(1);
}

// ── Profile statistics ──

const SHORT_MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.',
  'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** ISO date or instant → « 14 déc. » (« 14 déc. 2025 » another year); '' if unreadable. */
export function formatShortDate(iso?: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const date = new Date(iso.replace(/\./g, '-'));
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear() === now.getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `${date.getDate()} ${SHORT_MONTHS[date.getMonth()]}${year}`;
}

/** A stat value with one decimal, or « — » when there is none. */
export function formatStat(value?: number | null): string {
  return typeof value === 'number' ? value.toFixed(1) : '—';
}

/** « +25 », « −12 », « 0 » (true minus sign). */
export function formatSigned(value: number): string {
  if (value > 0) return `+${value}`;
  if (value < 0) return `${MINUS}${Math.abs(value)}`;
  return '0';
}

export const RESULT_NAME: Record<'win' | 'loss' | 'draw', [singular: string, plural: string]> = {
  win: ['victoire', 'victoires'],
  draw: ['nulle', 'nulles'],
  loss: ['défaite', 'défaites'],
};

/** « 1 victoire », « 3 défaites ». */
export function resultCount(kind: 'win' | 'loss' | 'draw', count: number): string {
  return `${count} ${RESULT_NAME[kind][count > 1 ? 1 : 0]}`;
}

/** « 12 parties », « 1 partie ». */
export function gamesCount(count: number): string {
  return `${count} partie${count > 1 ? 's' : ''}`;
}

/** A score in % of the points: « 54 % », or « — » without decided games. */
export function formatScorePct(score: number | null): string {
  return score === null ? '—' : `${Math.round(score)}\u202f%`;
}

/** « 12 parties · 7 V · 1 N · 4 D ». */
export function recordLine(g: { games: number; wins: number; draws: number; losses: number }): string {
  return `${gamesCount(g.games)} · ${g.wins} V · ${g.draws} N · ${g.losses} D`;
}

// ── Clock ──

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Time a move took: « 0.4 s », « 12 s », « 1 min 05 ». */
export function formatDuration(seconds: number): string {
  if (seconds < 10) return `${seconds.toFixed(1)}\u202fs`;
  if (seconds < 60) return `${Math.round(seconds)}\u202fs`;
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}\u202fmin\u202f${pad2(rounded % 60)}`;
}

/** A clock reading: « 2:31 », « 1:05:00 ». */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h ? `${h}:${pad2(m)}:${pad2(total % 60)}` : `${m}:${pad2(total % 60)}`;
}

/** « Joué en 12 s · 2:31 à la pendule », '' without clock data. */
export function moveTimeLine(insight: MoveInsight): string {
  const parts = [];
  if (typeof insight.time_spent === 'number') parts.push(`Joué en ${formatDuration(insight.time_spent)}`);
  if (typeof insight.clock === 'number') parts.push(`${formatClock(insight.clock)} à la pendule`);
  return parts.join(' · ');
}

// ── Key moments and training ──

/** Winning chances in %: « 74 % ». */
export function formatChance(value: number): string {
  return `${Math.round(value)}\u202f%`;
}

/** « Blancs » / « Noirs » as the subject of a sentence about chances. */
export function chancesSentence(side: Side, before: number, after: number): string {
  return `Les chances des ${SIDE_NAME[side]} passent de ${formatChance(before)} à ${formatChance(after)}.`;
}

/** An engine line with its move numbers, from the position `fen`: « 18. Bxe6 Rxe6 19. Qd5 ». */
export function numberedLine(fen: string, san: string[]): string {
  const [, turn, , , , fullmove] = fen.split(' ');
  let number = Number(fullmove) || 1;
  let white = turn !== 'b';
  return san.map((move, i) => {
    const prefix = white ? `${number}. ` : i === 0 ? `${number}… ` : '';
    if (!white) number += 1;
    white = !white;
    return `${prefix}${move}`;
  }).join(' ');
}

export const CARD_KIND: Record<TrainingCard['kind'], string> = {
  blunder: 'Grosse erreur',
  mistake: 'Erreur',
  missed: 'Occasion manquée',
};

/** « dans 3 jours », « demain », « dans 2 mois ». */
export function formatInterval(days: number): string {
  if (days < 1.5) return 'demain';
  if (days < 45) return `dans ${Math.round(days)} jours`;
  const months = Math.round(days / 30);
  return months < 12 ? `dans ${months} mois` : `dans ${Math.round(days / 365)} an${days >= 730 ? 's' : ''}`;
}
