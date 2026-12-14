// Shapes of the backend API — mirror of web/backend/schemas.py (keep field names in sync).
import type { Classification } from './classifications';

export type OpeningInfo = {
  eco?: string;
  name?: string;
};

/** One analysed move (services/analysis.py build_insight). Scores are in pawns from
 *  the MOVER's point of view. A degraded insight (no engine) only has the first
 *  fields + classification 'Inconnu'. */
export type MoveInsight = {
  move_num: number;
  side: 'White' | 'Black';
  san: string;
  uci: string;
  classification: Classification;
  move_quality: number;
  score_before: number;
  score_after: number;
  score_change?: number;
  best_move?: string | null;
  best_move_uci?: string;
  opening?: OpeningInfo | null;
  player_move_rank?: number; // 0 = engine's best move, -1 = outside its top lines
  position_complexity?: number;
  top_moves_eval_drop?: number;
  is_capture?: boolean;
  is_critical?: boolean;
};

/** Eval of a position: White-POV pawns as a string (mates: see lib/utils.ts parseEval). */
export type PositionEval = {
  score: string;
  best_move: string;
  depth: number;
};

export type NewGameResult = {
  session_id: string;
  fen: string;
  turn: 'white' | 'black';
  is_game_over: boolean;
};

export type MoveResult = {
  success: boolean;
  fen: string;
  is_check: boolean;
  is_checkmate: boolean;
  message?: string | null;
  played_uci?: string | null;
  analysis?: PositionEval | null; // eval after the move
};

export type UndoResult = {
  fen: string;
  turn: 'white' | 'black';
  is_game_over: boolean;
  undone_uci: string | null;
};

/** GET /game/{session_id}/insights */
export type GameInsights = {
  initial_fen: string;
  opening: OpeningInfo | null;
  last_opening: LastOpeningInfo | null;
  moves: MoveInsight[];
  white_stats: SideStats;
  black_stats: SideStats;
  headers: Record<string, string>;
  eval_chart: EvalPoint[];
  difficulty: DifficultyInfo | null;
};

export type EngineStatusResult = {
  available: boolean;
  engine_path: string;
  error?: string | null;
};

export type LastOpeningInfo = {
  eco?: string;
  name?: string;
  move_index?: number;
};

export type SideStats = {
  accuracy?: number;
  precision?: number;
  acpl?: number;
  consistency?: number;
  best_move_percentage?: number;
  avg_expected_points_loss?: number;
  critical_accuracy?: number;
  t1_accuracy?: number;
  t2_accuracy?: number;
  total_moves?: number;
  counts?: Record<string, number>;
};

export type EvalPoint = {
  ply: number;
  score: number;
};

export type DifficultyInfo = {
  overall: number;
  white: number;
  black: number;
};

export type GameInfo = {
  white?: string;
  black?: string;
  whiteElo?: string;
  blackElo?: string;
  event?: string;
  site?: string;
  date?: string;
  round?: string;
  result?: string;
  timeControl?: string;
  eco?: string;
};

export type EngineStatus = 'checking' | 'ready' | 'offline';

export type BatchGameSummary = {
  index: number;
  session_id: string;
  white: string;
  black: string;
  result: string;
  date?: string;
  eco?: string;
  opening?: string;
  moves: number;
  white_accuracy?: number | null;
  black_accuracy?: number | null;
  fen: string;
  error?: string; // set instead of stats when the game failed to analyse
};

export type BatchProgress = {
  gameCurrent: number;
  gameTotal: number;
  gameLabel: string;
  moveCurrent: number;
  moveTotal: number;
};

export type ProfileSummary = {
  username: string;
  chesscom_username?: string;
  lichess_username?: string;
  created_at?: string;
  updated_at?: string;
  total_games: number;
};

export type ProfileTimeControlStat = {
  time_control: string;
  games: number;
  accuracy: number;
};

export type ProfileOpeningStat = {
  eco: string;
  name: string;
  games: number;
};

export type ProfileHistoryItem = {
  id: string;
  imported_at: string;
  event?: string;
  site?: string;
  date?: string;
  round?: string;
  result?: string;
  time_control?: string;
  eco?: string;
  opening_name?: string;
  white?: string;
  black?: string;
  white_elo?: string;
  black_elo?: string;
  moves?: number;
  /** ISO-8601, from the PGN headers (games stored since the profile sync). */
  played_at?: string | null;
  /** From the profile owner's point of view, decided with the linked accounts. */
  user_side?: 'White' | 'Black' | 'Unknown';
  user_accuracy?: number | null;
  user_result?: 'win' | 'loss' | 'draw' | null;
  user_elo?: string | null;
  opponent?: string | null;
  opponent_elo?: string | null;
  user_precision?: number;
  user_best_move_percentage?: number;
};

export type ExternalGame = {
  uuid: string;
  source: 'chesscom' | 'lichess';
  /** Same identity as the stored game once analysed. */
  source_key?: string | null;
  url?: string;
  pgn?: string;
  time_control?: string;
  time_class?: string | null;
  end_time: number;
  rated: boolean;
  fen?: string;
  user_color: string;
  user_result: string;
  user_rating?: number | null;
  opponent_username: string;
  opponent_rating?: number;
  /** Already analysed and stored in the profile. */
  analysed: boolean;
};

/** State of a profile sync (see useProfiles.syncProfile). */
export type SyncProgress = {
  phase: 'fetching' | 'analysing';
  gameCurrent: number;
  gameTotal: number;
  label: string;
  source: 'chesscom' | 'lichess' | null;
  moveCurrent: number;
  moveTotal: number;
  added: number;
};

/** How the last sync ended, shown until the next one starts. */
export type SyncOutcome = {
  added: number;
  failed: number;
  total: number;
  cancelled: boolean;
  warnings: string[];
  error?: string;
};

export type ProfileDetails = {
  profile: {
    username: string;
    chesscom_username?: string;
    lichess_username?: string;
    created_at?: string;
    updated_at?: string;
    last_synced_at?: string | null;
    total_games: number;
  };
  stats: {
    /** Games of the owner with an accuracy for their side: what the stats count. */
    analysed_games: number;
    overall_accuracy: number;
    accuracy_white: number;
    accuracy_black: number;
    games_as_white: number;
    games_as_black: number;
    by_time_control: ProfileTimeControlStat[];
    top_openings: ProfileOpeningStat[];
  };
  history: ProfileHistoryItem[];
};

/** Progress of a single-game import (SSE `progress` events of /game/import/stream). */
export type AnalysisProgress = {
  current: number;
  total: number;
  side: string;
  san: string;
  classification: string;
};
