import { useMemo } from 'react';
import { Chess } from 'chess.js';
import { uciToMove } from '../../lib/chess';
import { evalCaption, evalHeadline } from '../../lib/display';
import type { EngineStatus } from '../../lib/types';

type Props = {
  /** White-POV score in pawns. */
  score: string;
  depth: number | null;
  /** Engine's best move in the live position (UCI), '' when unknown. */
  bestMoveUci: string;
  fen: string;
  engineStatus: EngineStatus;
  isReviewMode: boolean;
};

/** SAN of a UCI move in `fen`, or '' if it does not apply. */
function toSan(fen: string, uci: string): string {
  if (uci.length < 4) return '';
  try {
    return new Chess(fen).move(uciToMove(uci)).san;
  } catch {
    return '';
  }
}

/** « Évaluation »: the big number, what it means, and where it comes from. */
export function EvalReadout({ score, depth, bestMoveUci, fen, engineStatus, isReviewMode }: Props) {
  const bestSan = useMemo(() => (isReviewMode ? '' : toSan(fen, bestMoveUci)), [isReviewMode, fen, bestMoveUci]);

  let source: string;
  if (engineStatus === 'offline') source = 'Stockfish indisponible';
  else if (isReviewMode) source = 'Stockfish, analyse de la partie';
  else if (depth !== null) source = `Stockfish, profondeur ${depth}${bestSan ? ` · meilleur coup ${bestSan}` : ''}`;
  else source = 'Stockfish';

  return (
    <div className="flex flex-col gap-1.5">
      <span className="section-label">Évaluation</span>
      <span className="font-display tabular text-[84px] font-bold leading-[0.95]"
        style={{ letterSpacing: '-0.04em', color: 'var(--accent)' }}>
        {evalHeadline(score)}
      </span>
      <span className="text-[15px] font-semibold">{evalCaption(score)}</span>
      <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{source}</span>
    </div>
  );
}
