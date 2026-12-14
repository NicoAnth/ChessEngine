import { useState, useEffect, useCallback, useMemo } from 'react';
import { Chess } from 'chess.js';
import type { MoveInsight } from '../lib/types';

/** Position after each ply: [start, after move 1, after move 2, ...]. */
function buildTimeline(startFen: string, insights: MoveInsight[]): string[] {
  const timeline = [startFen];
  const replay = new Chess(startFen);
  for (const insight of insights) {
    try {
      replay.move(insight.uci);
      timeline.push(replay.fen());
    } catch {
      break;
    }
  }
  return timeline;
}

/**
 * Move-by-move review of the analysed game. `reviewPly === null` means "live": the
 * board shows the current game; a number shows the position after that many plies.
 * Arrow keys step through the game (ignored while typing in an input).
 */
export function useReviewNavigation(initialFen: string, moveInsights: MoveInsight[]) {
  const [reviewPly, setReviewPly] = useState<number | null>(null);

  const timelineFens = useMemo(() => buildTimeline(initialFen, moveInsights), [initialFen, moveInsights]);
  const maxPly = timelineFens.length - 1;
  // The last ply is the live position: reviewing it is the same as not reviewing.
  const clampedReviewPly = reviewPly === null || reviewPly >= maxPly ? null : reviewPly;
  const currentPly = clampedReviewPly ?? maxPly;

  const goToPly = useCallback((ply: number) => {
    const clamped = Math.max(0, Math.min(ply, maxPly));
    setReviewPly(clamped === maxPly ? null : clamped);
  }, [maxPly]);

  const goToPreviousMove = useCallback(() => {
    if (currentPly > 0) goToPly(currentPly - 1);
  }, [currentPly, goToPly]);

  const goToNextMove = useCallback(() => {
    if (currentPly < maxPly) goToPly(currentPly + 1);
  }, [currentPly, maxPly, goToPly]);

  const exitReview = useCallback(() => setReviewPly(null), []);
  /** Show a ply of a game that is still loading (not clamped to the current one). */
  const showPly = useCallback((ply: number) => setReviewPly(Math.max(0, ply)), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (tagName === 'input' || tagName === 'textarea' || target?.isContentEditable) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goToPreviousMove();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goToNextMove();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToPreviousMove, goToNextMove]);

  return {
    /** FEN shown while reviewing, or null in live mode. */
    reviewFen: clampedReviewPly === null ? null : timelineFens[clampedReviewPly],
    isReviewMode: clampedReviewPly !== null,
    currentPly,
    maxPly,
    goToPly,
    goToPreviousMove,
    goToNextMove,
    exitReview,
    showPly,
  };
}
