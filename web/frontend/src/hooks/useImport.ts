import { useState, useCallback } from 'react';
import { api, isSessionLost } from '../lib/api';
import { countPgnGames } from '../lib/chess';
import type { AnalysisProgress, BatchGameSummary, BatchProgress } from '../lib/types';

type Options = {
  sessionId: string | null;
  profileUsername: string | null;
  onProfileDataChanged: () => Promise<void>;
  /** Show a server session on the board (fetches its insights + eval). */
  loadSession: (sid: string) => Promise<void>;
  setIsBusy: (busy: boolean) => void;
  setAnalysisError: (message: string) => void;
};

/**
 * Importing games: one PGN is analysed with per-move progress (SSE) into the
 * current session; a multi-game PGN goes to batch analysis, one session per game,
 * listed in `batchResults` so each can be opened for review.
 */
export function useImport({
  sessionId, profileUsername, onProfileDataChanged, loadSession, setIsBusy, setAnalysisError,
}: Options) {
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress | null>(null);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [batchResults, setBatchResults] = useState<BatchGameSummary[] | null>(null);
  const [batchActive, setBatchActive] = useState(false);

  /** Analyse one PGN into the current session (a fresh one if the backend lost it). */
  const importPgn = useCallback(async (pgnText: string): Promise<boolean> => {
    if (!pgnText.trim()) {
      setAnalysisError('Le fichier PGN est vide.');
      return false;
    }
    const streamInto = async (sid: string) => {
      let finished = false;
      await api.importGameStream(sid, pgnText, profileUsername, (event) => {
        if (event.type === 'progress') {
          setAnalysisProgress({
            current: event.current, total: event.total, side: event.side,
            san: event.san, classification: event.classification ?? '',
          });
        } else if (event.type === 'error') {
          throw new Error(event.message);
        } else if (event.type === 'done') {
          finished = true;
        }
      });
      if (!finished) throw new Error("L'analyse s'est interrompue avant la fin.");
    };

    try {
      setIsBusy(true);
      setAnalysisProgress(null);
      let sid = sessionId ?? (await api.newGame()).session_id;
      try {
        await streamInto(sid);
      } catch (e) {
        if (!isSessionLost(e)) throw e;
        sid = (await api.newGame()).session_id; // backend restarted: retry in a new session
        await streamInto(sid);
      }
      await loadSession(sid);
      if (profileUsername) await onProfileDataChanged();
      return true;
    } catch (e) {
      console.error('PGN import failed', e);
      setAnalysisError(e instanceof Error ? e.message : 'Erreur lors de l’import PGN.');
      return false;
    } finally {
      setIsBusy(false);
      setAnalysisProgress(null);
    }
  }, [sessionId, profileUsername, onProfileDataChanged, loadSession, setIsBusy, setAnalysisError]);

  /** Analyse every game of a multi-game PGN, accumulating results as they complete. */
  const importBatch = useCallback(async (pgnText: string): Promise<boolean> => {
    setIsBusy(true);
    setBatchActive(true);
    setBatchResults(null);
    setBatchProgress(null);
    const collected: BatchGameSummary[] = [];
    try {
      await api.importBatchStream(pgnText, profileUsername, (event) => {
        if (event.type === 'batch_progress') {
          setBatchProgress({
            gameCurrent: event.game_current, gameTotal: event.game_total, gameLabel: event.game_label ?? '',
            moveCurrent: event.move_current, moveTotal: event.move_total,
          });
        } else if (event.type === 'game_done') {
          collected.push(event.summary);
          setBatchResults([...collected]);
        } else if (event.type === 'game_error') {
          const [white, black] = (event.label ?? '? – ?').split(' – ');
          collected.push({
            index: event.index, session_id: `error-${event.index}`,
            white: white ?? '?', black: black ?? '?', result: '*', moves: 0, fen: '',
            error: event.message ?? 'Échec',
          });
          setBatchResults([...collected]);
        }
      });
      if (profileUsername) await onProfileDataChanged();
      return collected.length > 0;
    } catch (e) {
      console.error('Batch import failed', e);
      setAnalysisError(e instanceof Error ? e.message : 'Erreur lors de l’analyse du lot.');
      return false;
    } finally {
      setIsBusy(false);
      setBatchActive(false);
      setBatchProgress(null);
    }
  }, [profileUsername, onProfileDataChanged, setIsBusy, setAnalysisError]);

  /** Route an import: 2+ games → batch analysis, a single game → per-move review flow. */
  const importGames = useCallback(
    (text: string): Promise<boolean> => (countPgnGames(text) >= 2 ? importBatch(text) : importPgn(text)),
    [importBatch, importPgn],
  );

  /** Open one analysed game of a batch for review (each batch game is its own session).
   *  The batch list stays, so the next game can be opened from the « Parties » tab. */
  const loadBatchGame = useCallback(async (summary: BatchGameSummary): Promise<boolean> => {
    if (summary.error || !summary.session_id || summary.session_id.startsWith('error-')) return false;
    try {
      setIsBusy(true);
      await loadSession(summary.session_id);
      return true;
    } catch (e) {
      console.error('Failed to open batch game', e);
      setAnalysisError("Impossible d'ouvrir cette partie : la session a peut-être expiré.");
      return false;
    } finally {
      setIsBusy(false);
    }
  }, [loadSession, setIsBusy, setAnalysisError]);

  const closeBatchResults = useCallback(() => setBatchResults(null), []);

  return {
    analysisProgress,
    batchActive,
    batchProgress,
    batchResults,
    importPgn,
    importBatch,
    importGames,
    loadBatchGame,
    closeBatchResults,
  };
}
