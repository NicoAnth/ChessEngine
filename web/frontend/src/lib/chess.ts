import { Chess, type Square } from 'chess.js';

export const START_FEN = new Chess().fen();

/** 'e7e8q' → chess.js move object. */
export function uciToMove(uci: string): { from: string; to: string; promotion?: string } {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined };
}

/** A chess.js game with full history: `startFen` then the given UCI moves (stops at the first illegal one). */
export function replayGame(startFen: string, ucis: string[]): Chess {
  const game = new Chess(startFen);
  for (const uci of ucis) {
    try {
      game.move(uciToMove(uci));
    } catch {
      break;
    }
  }
  return game;
}

/** Copy of a chess.js game, history included (so undo and pgn() keep working). */
export function cloneGame(source: Chess): Chess {
  const history = source.history({ verbose: true });
  const start = history.length > 0 ? history[0].before : source.fen();
  return replayGame(start, history.map((m) => m.from + m.to + (m.promotion ?? '')));
}

/** True when moving from→to is a pawn promotion (the UI must ask for the piece). */
export function isPromotionMove(game: Chess, from: string, to: string): boolean {
  try {
    return game.moves({ square: from as Square, verbose: true }).some((m) => m.to === to && !!m.promotion);
  } catch {
    return false;
  }
}

/** Number of games in a PGN text (one [Event] tag per game): 2+ goes to batch analysis. */
export function countPgnGames(pgn: string): number {
  return (pgn.match(/\[Event\b/gi) ?? []).length;
}
