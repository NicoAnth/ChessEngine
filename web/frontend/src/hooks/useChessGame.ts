import { useState, useEffect, useCallback, useMemo } from 'react';
import { Chess } from 'chess.js';
import { api, isSessionLost } from '../lib/api';
import { START_FEN, cloneGame, isPromotionMove, replayGame, uciToMove } from '../lib/chess';
import type { EngineStatus, GameInfo, GameInsights, PositionEval } from '../lib/types';
import { useReviewNavigation } from './useReviewNavigation';
import { useImport } from './useImport';

const EMPTY_INSIGHTS: GameInsights = {
  initial_fen: START_FEN,
  opening: null,
  last_opening: null,
  moves: [],
  white_stats: {},
  black_stats: {},
  headers: {},
  eval_chart: [],
  difficulty: null,
  key_moments: { all: [], white: [], black: [] },
  report: {
    story: {
      plies: 0, segments: [], share: { white: 0, equal: 0, black: 0 }, best: { white: null, black: null },
      decided_at: null, winner: null, termination: null, comeback: false, against_eval: false, slipped: [],
    },
    opening: { book_until_ply: 0, end_ply: 0 },
    phases: { white: [], black: [] },
    errors: [],
    cadence: 'unknown',
  },
};

/** PGN headers → the banner's GameInfo (null when there is nothing to show). */
function toGameInfo(raw: Record<string, string> | undefined): GameInfo | null {
  if (!raw || Object.keys(raw).length === 0) return null;
  return {
    white: raw.White,
    black: raw.Black,
    whiteElo: raw.WhiteElo,
    blackElo: raw.BlackElo,
    event: raw.Event,
    site: raw.Site,
    date: raw.Date || raw.UTCDate,
    round: raw.Round,
    result: raw.Result,
    timeControl: raw.TimeControl,
    eco: raw.ECO,
  };
}

type Options = {
  /** Profile imported games are attached to (null = none). */
  profileUsername: string | null;
  /** Called after an import attached games to that profile. */
  onProfileDataChanged: () => Promise<void>;
};

/**
 * The game shown on the board, backed by a server session (web/backend/routers/game.py):
 * live play vs Stockfish, engine eval, per-move insights and stats, undo, and
 * restoring the session if the backend restarted. Review navigation lives in
 * useReviewNavigation, PGN/batch import in useImport.
 */
export function useChessGame({ profileUsername, onProfileDataChanged }: Options) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [game, setGame] = useState(() => new Chess()); // live game, history included
  const [insights, setInsights] = useState<GameInsights>(EMPTY_INSIGHTS);
  const [gameInfo, setGameInfo] = useState<GameInfo | null>(null);
  const [analysis, setAnalysis] = useState<PositionEval | null>(null);
  const [analysisError, setAnalysisError] = useState('');
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('checking');
  const [isBusy, setIsBusy] = useState(false);
  const [boardOrientation, setBoardOrientation] = useState<'white' | 'black'>('white');

  const review = useReviewNavigation(insights.initial_fen, insights.moves);

  // ── Server sync ──

  const fetchAnalysis = useCallback(async (sid: string) => {
    try {
      setAnalysis(await api.analyze(sid));
      setAnalysisError('');
    } catch (e) {
      console.error('Analysis failed', e);
      setAnalysisError('Analyse Stockfish indisponible pour cette position.');
    }
  }, []);

  const fetchInsights = useCallback(async (sid: string): Promise<GameInsights | null> => {
    try {
      const data = await api.insights(sid);
      setInsights(data);
      const info = toGameInfo(data.headers);
      if (info) setGameInfo(info);
      return data;
    } catch (e) {
      console.error('Insights failed', e);
      return null;
    }
  }, []);

  /** Point the board at an existing server session (import, batch game, restore). */
  const loadSession = useCallback(async (sid: string) => {
    setSessionId(sid);
    review.exitReview();
    setAnalysisError('');
    const data = await fetchInsights(sid);
    if (data) setGame(replayGame(data.initial_fen, data.moves.map((m) => m.uci)));
    await fetchAnalysis(sid);
  }, [fetchInsights, fetchAnalysis, review]);

  /**
   * New server session holding `liveGame`'s moves (re-analysed through /game/import).
   * Used when the backend lost the session, e.g. after a restart.
   */
  const restoreSession = useCallback(async (liveGame: Chess): Promise<string> => {
    const { session_id: sid } = await api.newGame();
    if (liveGame.history().length > 0) await api.importGame(sid, liveGame.pgn());
    setSessionId(sid);
    return sid;
  }, []);

  /** Run a session call; if the backend lost the session, restore it once and retry. */
  const withSession = useCallback(async <T,>(liveGame: Chess, run: (sid: string) => Promise<T>): Promise<T> => {
    if (sessionId) {
      try {
        return await run(sessionId);
      } catch (e) {
        if (!isSessionLost(e)) throw e;
      }
    }
    return run(await restoreSession(liveGame));
  }, [sessionId, restoreSession]);

  // ── Actions ──

  const startNewGame = useCallback(async () => {
    try {
      setIsBusy(true);
      const data = await api.newGame();
      setSessionId(data.session_id);
      setGame(new Chess(data.fen));
      setInsights({ ...EMPTY_INSIGHTS, initial_fen: data.fen });
      setGameInfo(null);
      setAnalysis(null);
      setAnalysisError('');
      review.exitReview();
      await fetchAnalysis(data.session_id);
    } catch (error) {
      console.error('Error starting new game:', error);
      setAnalysisError('Échec de création de partie côté backend.');
    } finally {
      setIsBusy(false);
    }
  }, [fetchAnalysis, review]);

  /** True when from→to is a promotion: the board must ask which piece first. */
  const needsPromotionChoice = useCallback(
    (from: string, to: string) => isPromotionMove(game, from, to), [game]);

  /** Optimistic: the move shows at once and is rolled back if the server refuses it. */
  const makeMove = useCallback(
    (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n'): boolean => {
      if (review.isReviewMode) {
        setAnalysisError('Revenez au dernier coup pour jouer une nouvelle suite.');
        return false;
      }
      const previousGame = game;
      const next = cloneGame(game);
      let move;
      try {
        move = next.move({ from, to, promotion: promotion ?? 'q' });
      } catch {
        return false;
      }
      setGame(next);

      const uci = move.from + move.to + (move.promotion ?? '');
      void withSession(previousGame, async (sid) => {
        const result = await api.move(sid, uci);
        if (result.success) await fetchInsights(sid);
        return result;
      })
        .then((result) => {
          if (!result.success) {
            setGame(previousGame);
            setAnalysisError(result.message ?? 'Coup refusé par le serveur.');
            return;
          }
          setAnalysisError('');
          if (result.analysis) setAnalysis(result.analysis);
        })
        .catch((e) => {
          console.error('Move error', e);
          setGame(previousGame);
          setAnalysisError('Erreur réseau pendant le coup.');
        });

      return true;
    },
    [review.isReviewMode, game, withSession, fetchInsights],
  );

  const playComputerMove = useCallback(async () => {
    const previousGame = game;
    try {
      setIsBusy(true);
      const result = await withSession(previousGame, async (sid) => {
        const r = await api.bestMove(sid);
        if (r.success) await fetchInsights(sid);
        return r;
      });
      if (!result.success || !result.played_uci) {
        setAnalysisError(result.message ?? "Le moteur n'a pas pu jouer.");
        return;
      }
      const next = cloneGame(previousGame);
      try {
        next.move(uciToMove(result.played_uci));
        setGame(next);
      } catch {
        setGame(new Chess(result.fen));
      }
      review.exitReview();
      setAnalysisError('');
      if (result.analysis) setAnalysis(result.analysis);
    } catch (e) {
      console.error('Engine move failed', e);
      setAnalysisError('Erreur moteur pendant le calcul du meilleur coup.');
    } finally {
      setIsBusy(false);
    }
  }, [game, withSession, fetchInsights, review]);

  /** Take the last move back, on the board AND in the server session. */
  const undoMove = useCallback(async () => {
    if (review.isReviewMode) {
      review.exitReview();
      return;
    }
    if (game.history().length === 0) return;
    const previousGame = game;
    const undone = cloneGame(game);
    undone.undo();
    setGame(undone);
    try {
      await withSession(previousGame, async (sid) => {
        await api.undo(sid);
        await Promise.all([fetchInsights(sid), fetchAnalysis(sid)]);
      });
      setAnalysisError('');
    } catch (e) {
      console.error('Undo failed', e);
      setGame(previousGame);
      setAnalysisError("Impossible d'annuler le coup côté serveur.");
    }
  }, [review, game, withSession, fetchInsights, fetchAnalysis]);

  /** Reopen a profile game from its stored moves (instant, no analysis), at `ply`. */
  const openStoredGame = useCallback(async (username: string, sourceKey: string, ply?: number): Promise<boolean> => {
    try {
      setIsBusy(true);
      const { session_id: sid } = await api.openStoredGame(username, sourceKey);
      await loadSession(sid);
      if (ply !== undefined) review.showPly(ply);
      return true;
    } catch (e) {
      console.error('Opening a stored game failed', e);
      setAnalysisError("Impossible de rouvrir cette partie : ses coups ne sont pas enregistrés.");
      return false;
    } finally {
      setIsBusy(false);
    }
  }, [loadSession, review]);

  const imports = useImport({
    sessionId,
    profileUsername,
    onProfileDataChanged,
    loadSession,
    setIsBusy,
    setAnalysisError,
  });

  const flipBoard = useCallback(() => setBoardOrientation((c) => (c === 'white' ? 'black' : 'white')), []);
  const clearGameInfo = useCallback(() => setGameInfo(null), []);

  // ── Derived display state ──

  const fen = review.reviewFen ?? game.fen();
  const displayedGame = useMemo(() => new Chess(fen), [fen]);

  // Live: the engine eval of the current position. Review: the stored eval of the
  // reviewed position (score_before of the next move, flipped to White's view).
  const displayedAnalysis = useMemo(() => {
    const insight = insights.moves[review.currentPly];
    if (!review.isReviewMode || !insight) {
      return {
        score: analysis?.score ?? '0.00',
        depth: analysis && analysis.depth > 0 ? analysis.depth : null,
        bestMove: analysis?.best_move ?? '',
      };
    }
    const whiteView = insight.side === 'Black' ? -insight.score_before : insight.score_before;
    return { score: whiteView.toFixed(2), depth: null, bestMove: insight.best_move ?? '' };
  }, [review.isReviewMode, review.currentPly, insights.moves, analysis]);

  // ── Init ──

  useEffect(() => {
    void api.engineStatus()
      .then((status) => {
        setEngineStatus(status.available ? 'ready' : 'offline');
        if (!status.available && status.error) setAnalysisError(`Engine indisponible: ${status.error}`);
      })
      .catch(() => {
        setEngineStatus('offline');
        setAnalysisError('Impossible de contacter le backend moteur.');
      });
    void startNewGame();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    // Board
    fen,
    boardOrientation,
    turn: displayedGame.turn() === 'w' ? 'White' : 'Black',
    moveCount: displayedGame.moveNumber(),
    isGameOver: displayedGame.isGameOver(),
    // Engine / analysis panel
    engineStatus,
    isBusy,
    analysisError,
    displayedAnalysisScore: displayedAnalysis.score,
    displayedAnalysisDepth: displayedAnalysis.depth,
    displayedAnalysisBestMove: displayedAnalysis.bestMove,
    // Server insights
    moveInsights: insights.moves,
    lastOpening: insights.last_opening,
    whiteStats: insights.white_stats,
    blackStats: insights.black_stats,
    evalChart: insights.eval_chart,
    difficulty: insights.difficulty,
    keyMoments: insights.key_moments,
    report: insights.report,
    whiteTime: insights.white_time ?? null,
    blackTime: insights.black_time ?? null,
    initialFen: insights.initial_fen,
    gameInfo,
    // Review navigation
    currentPly: review.currentPly,
    maxPly: review.maxPly,
    isReviewMode: review.isReviewMode,
    goToPly: review.goToPly,
    goToPreviousMove: review.goToPreviousMove,
    goToNextMove: review.goToNextMove,
    // Import (single PGN, batch)
    ...imports,
    // Actions
    startNewGame,
    openStoredGame,
    makeMove,
    needsPromotionChoice,
    playComputerMove,
    undoMove,
    flipBoard,
    clearGameInfo,
  };
}

/** Everything the views read from and do to the current game. */
export type ChessGame = ReturnType<typeof useChessGame>;
