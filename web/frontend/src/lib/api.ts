/**
 * Typed client for the backend API (web/backend/routers). Every HTTP call of the
 * app goes through here: one place for URLs, path encoding, errors and SSE parsing.
 */
import type {
  BatchGameSummary,
  EngineStatusResult,
  ExternalGame,
  GameInsights,
  MoveInsight,
  MoveResult,
  NewGameResult,
  PositionEval,
  ProfileDetails,
  ProfileStats,
  ProfileSummary,
  ReviewRating,
  ReviewResult,
  StatsFilters,
  TrainingOverview,
  TrainingSession,
  TrainingSummary,
  UndoResult,
} from './types';

// Backend origin: empty by default → same-origin (mono-process: FastAPI serves this
// build). In dev, .env.development sets VITE_API_URL=http://localhost:8000 so Vite
// (:5173) reaches the backend (:8000). Every route lives under /api.
export const API_URL = `${import.meta.env.VITE_API_URL ?? ''}/api`;

/** An HTTP error from the API; `status` lets callers react (404 = session expired). */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** True when the backend no longer knows the session (e.g. it restarted). */
export function isSessionLost(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

async function errorFrom(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => null);
  const detail = body && typeof body.detail === 'string' ? body.detail : `HTTP ${response.status}`;
  return new ApiError(response.status, detail);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw await errorFrom(response);
  return (await response.json()) as T;
}

const enc = encodeURIComponent;

/**
 * POST a JSON body to a Server-Sent Events endpoint and call `onEvent` for every
 * `data:` frame (parsed JSON), until the stream ends. Throws ApiError if the
 * request itself fails (the routes validate before streaming).
 */
async function streamEvents<E>(
  path: string, body: unknown, onEvent: (event: E) => void, signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw await errorFrom(response);
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError(0, 'No response body');

  const decoder = new TextDecoder();
  let buffer = '';
  const flushLines = (final: boolean) => {
    const lines = buffer.split('\n');
    buffer = final ? '' : (lines.pop() ?? '');
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      let event: E;
      try {
        event = JSON.parse(line.slice(6)) as E;
      } catch {
        continue; // skip a malformed frame
      }
      onEvent(event); // may throw to abort the stream (e.g. an 'error' event)
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    flushLines(false);
  }
  flushLines(true);
}

// ── SSE events (see routers/game.py) ──

export type ImportEvent =
  | { type: 'progress'; current: number; total: number; side: string; san: string; classification: string }
  | { type: 'done'; success: boolean; fen: string; turn: string; is_game_over: boolean; imported_moves: number; headers: Record<string, string> }
  | { type: 'error'; message: string };

export type BatchEvent =
  | { type: 'batch_start'; batch_id: string; total_games: number }
  | { type: 'batch_progress'; game_current: number; game_total: number; game_label: string; move_current: number; move_total: number }
  | { type: 'game_done'; index: number; summary: BatchGameSummary }
  | { type: 'game_error'; index: number; label: string; message: string }
  | { type: 'done'; batch_id: string; total_games: number; analyzed: number };

/** Profile sync (see web/backend/services/profile_sync.py run_sync). */
export type SyncEvent =
  | { type: 'fetching' }
  | { type: 'warning'; message: string }
  | { type: 'sync_start'; total: number; chesscom: number; lichess: number; refresh: number }
  | { type: 'sync_progress'; game_current: number; game_total: number; label: string; source: 'chesscom' | 'lichess'; time_control?: string; move_current: number; move_total: number }
  | { type: 'game_done'; game_current: number; game_total: number; label: string; source: 'chesscom' | 'lichess'; stored: boolean; refreshed: boolean; accuracy?: number | null; result?: string }
  | { type: 'game_error'; game_current: number; game_total: number; label: string; message: string }
  | { type: 'done'; added: number; refreshed: number; failed: number; total: number; cancelled: boolean };

// ── Endpoints ──

export const api = {
  engineStatus: () => request<EngineStatusResult>('GET', '/engine/status'),

  newGame: () => request<NewGameResult>('POST', '/game/new'),
  move: (sessionId: string, uci: string) =>
    request<MoveResult>('POST', '/game/move', { session_id: sessionId, uci }),
  bestMove: (sessionId: string) => request<MoveResult>('POST', '/game/bestmove', { session_id: sessionId }),
  undo: (sessionId: string) => request<UndoResult>('POST', '/game/undo', { session_id: sessionId }),
  analyze: (sessionId: string) => request<PositionEval>('POST', '/game/analyze', { session_id: sessionId }),
  insights: (sessionId: string) => request<GameInsights>('GET', `/game/${enc(sessionId)}/insights`),

  /** Rebuild a session from a PGN without streaming (used to restore a lost session). */
  importGame: (sessionId: string, pgn: string) =>
    request<{ fen: string }>('POST', '/game/import', { session_id: sessionId, pgn }),
  importGameStream: (sessionId: string, pgn: string, profile: string | null, onEvent: (e: ImportEvent) => void) =>
    streamEvents<ImportEvent>('/game/import/stream', { session_id: sessionId, pgn, profile_username: profile }, onEvent),
  importBatchStream: (pgn: string, profile: string | null, onEvent: (e: BatchEvent) => void) =>
    streamEvents<BatchEvent>('/game/batch/import/stream', { pgn, profile_username: profile }, onEvent),

  listProfiles: () => request<ProfileSummary[]>('GET', '/profiles'),
  getProfile: (username: string) => request<ProfileDetails>('GET', `/profiles/${enc(username)}`),
  createProfile: (username: string) => request<ProfileSummary>('POST', '/profiles', { username }),
  deleteProfile: (username: string) => request<{ message: string }>('DELETE', `/profiles/${enc(username)}`),
  linkChessCom: (username: string, chesscomUsername: string) =>
    request<{ message: string }>('PUT', `/profiles/${enc(username)}/link/chesscom`, { chesscom_username: chesscomUsername }),
  linkLichess: (username: string, lichessUsername: string) =>
    request<{ message: string }>('PUT', `/profiles/${enc(username)}/link/lichess`, { lichess_username: lichessUsername }),
  chessComGames: (username: string) => request<ExternalGame[]>('GET', `/profiles/${enc(username)}/chesscom/games`),
  lichessGames: (username: string) => request<ExternalGame[]>('GET', `/profiles/${enc(username)}/lichess/games`),
  profileStats: (username: string, filters: StatsFilters) => {
    const query = new URLSearchParams();
    if (filters.days) query.set('days', String(filters.days));
    if (filters.cadence) query.set('cadence', filters.cadence);
    if (filters.platform) query.set('platform', filters.platform);
    const qs = query.toString();
    return request<ProfileStats>('GET', `/profiles/${enc(username)}/stats${qs ? `?${qs}` : ''}`);
  },
  /** Analyse up to `limit` games of the linked accounts that the profile does not have yet. */
  syncProfileStream: (username: string, limit: number, onEvent: (e: SyncEvent) => void, signal?: AbortSignal) =>
    streamEvents<SyncEvent>(`/profiles/${enc(username)}/sync/stream`, { limit }, onEvent, signal),
  cancelSync: (username: string) => request<{ cancelled: boolean }>('DELETE', `/profiles/${enc(username)}/sync`),
  /** New session holding a profile game rebuilt from its stored moves (no analysis). */
  openStoredGame: (username: string, sourceKey: string) =>
    request<{ session_id: string }>('POST', `/profiles/${enc(username)}/games/open`, { source_key: sourceKey }),

  /** A move tried in a position, judged like a game move (Rapport moments, Entraînement). */
  attempt: (fen: string, uci: string) => request<MoveInsight>('POST', '/position/attempt', { fen, uci }),
  trainingSummary: (username: string) => request<TrainingSummary>('GET', `/profiles/${enc(username)}/training`),
  trainingOverview: (username: string) => request<TrainingOverview>('GET', `/profiles/${enc(username)}/training/overview`),
  /** Today's cards, or the cards of one theme ('motif:fork', 'situation:convert'…). */
  trainingSession: (username: string, theme?: string | null) =>
    request<TrainingSession>('GET', `/profiles/${enc(username)}/training/session${theme ? `?theme=${enc(theme)}` : ''}`),
  reviewCard: (username: string, sourceKey: string, ply: number, rating: ReviewRating) =>
    request<ReviewResult>('POST', `/profiles/${enc(username)}/training/review`, { source_key: sourceKey, ply, rating }),
};
