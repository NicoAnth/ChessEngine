import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Merge Tailwind classes safely */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Engine scores arrive in pawns (string or number). A forced mate is encoded by
 * the backend as ±(MATE_PAWNS - n/100): 99.97 = mate in 3 for the side the score
 * favours, 100.00 = mate already on the board (see web/backend/schemas.py
 * AnalysisResponse). Mirrors ENGINE_ANALYSIS["mate_score"] / 100 in src/utils/config.py.
 */
export const MATE_PAWNS = 100;
const MATE_THRESHOLD = MATE_PAWNS - 1; // mates within 100 moves

export type ParsedEval = {
  pawns: number; // NaN-safe: 0 when the input is not a number
  mateIn: number | null; // moves to mate (0 = already mate), null when not a mate score
};

export function parseEval(score: string | number): ParsedEval {
  const pawns = typeof score === 'number' ? score : parseFloat(score);
  if (!Number.isFinite(pawns)) return { pawns: 0, mateIn: null };
  const magnitude = Math.abs(pawns);
  if (magnitude >= MATE_THRESHOLD) {
    return { pawns, mateIn: Math.round((MATE_PAWNS - magnitude) * 100) };
  }
  return { pawns, mateIn: null };
}

/** Eval bar fill (0-100) from White's perspective. */
export function scoreToBarPercent(score: string | number): number {
  const { pawns, mateIn } = parseEval(score);
  if (mateIn !== null) {
    if (mateIn === 0) return pawns > 0 ? 100 : 0;
    return pawns > 0 ? 98 : 2;
  }
  const k = 0.4; // sigmoid steepness: score in pawns → percentage
  const sigmoid = 1 / (1 + Math.exp(-k * pawns));
  return Math.max(2, Math.min(98, sigmoid * 100));
}

/** Display string: "+1.3", "-0.4", "M3" / "-M3" (mate in 3), "#" / "-#" (mate on board). */
export function formatScore(score: string | number): string {
  const { pawns, mateIn } = parseEval(score);
  const sign = pawns < 0 ? '-' : '';
  if (mateIn !== null) {
    return mateIn === 0 ? `${sign}#` : `${sign}M${mateIn}`;
  }
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}
