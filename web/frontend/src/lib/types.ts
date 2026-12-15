// Shapes of the backend API — mirror of web/backend/schemas.py (keep field names in sync).
import type { Classification } from './classifications';

export type OpeningInfo = {
  eco?: string;
  name?: string;
};

/** An engine line (8 plies at most) and its score in pawns, MOVER's point of view. */
export type EngineLine = {
  uci: string[];
  san: string[];
  score: number;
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
  /** The engine's top lines in the position before the move. */
  lines?: EngineLine[] | null;
  /** The engine's best line after the move: the punishment of an error. */
  refutation?: EngineLine | null;
  /** Mover's clock after the move and the time it took, in seconds (PGN [%clk]). */
  clock?: number | null;
  time_spent?: number | null;
};

/** One side's time management in one game (services/clock.py), in seconds. */
export type TimeSummary = {
  base: number;
  increment: number;
  moves: number;
  total: number;
  average: number;
  opening: number;
  trouble_moves: number;
  trouble_errors: number;
  errors: number;
  only_moves: number;
  only_moves_fast: number;
  only_moves_missed: number;
  only_moves_fast_missed: number;
  final_clock?: number | null;
};

/** A turning point of the game (services/key_moments.py), chances in %. */
export type KeyMoment = {
  /** 1-based: the move is moves[ply - 1]. */
  ply: number;
  side: 'White' | 'Black';
  win_before: number;
  win_after: number;
  loss: number;
  /** The move missed the chance to punish an opponent's error. */
  missed: boolean;
};

export type KeyMoments = { all: KeyMoment[]; white: KeyMoment[]; black: KeyMoment[] };

// ── The Rapport's story of the game (services/game_report.py); chances in % ──

export type AdvantageState = 'white_winning' | 'white' | 'equal' | 'black' | 'black_winning';

export type GameStory = {
  plies: number;
  /** Stretches of one state, White's point of view, plies 1-based. */
  segments: { from_ply: number; to_ply: number; state: AdvantageState }[];
  /** % of the plies with White better, balanced, Black better. */
  share: { white: number; equal: number; black: number };
  /** Each side's best moment: its own winning chances. */
  best: { white: { ply: number; chance: number } | null; black: { ply: number; chance: number } | null };
  /** From this ply on, the winner never fell under 70 %. */
  decided_at: number | null;
  winner: 'White' | 'Black' | null;
  termination: 'time' | 'resignation' | 'checkmate' | 'abandoned' | null;
  /** The winner was under 30 % at some point. */
  comeback: boolean;
  /** The winner was worse after the last move (time, resignation in a won position…). */
  against_eval: boolean;
  /** A side that was winning (85 %) and did not win. */
  slipped: { side: 'White' | 'Black'; ply: number; chance: number }[];
};

export type OpeningFacts = {
  eco?: string | null;
  name?: string | null;
  /** Last move still in the opening book (0 = none). */
  book_until_ply: number;
  left_by?: 'White' | 'Black' | null;
  end_ply: number;
  /** White's chances when the opening phase is over. */
  chance_at_end?: number | null;
};

export type PhasePlay = {
  phase: 'opening' | 'middlegame' | 'endgame';
  moves: number;
  first_move?: number | null;
  last_move?: number | null;
  accuracy?: number | null;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
};

export type GameError = KeyMoment & {
  /** The opponent's reply was the right one. */
  punished: boolean;
  /** Erreur or Grosse erreur (else Imprécision). */
  serious: boolean;
};

export type GameReport = {
  story: GameStory;
  opening: OpeningFacts;
  phases: { white: PhasePlay[]; black: PhasePlay[] };
  errors: GameError[];
  cadence: CadenceKey;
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
  key_moments: KeyMoments;
  white_time?: TimeSummary | null;
  black_time?: TimeSummary | null;
  report: GameReport;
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
  /** source_key: the game's identity across imports. */
  source_key?: string | null;
  /** Every move is stored: the game reopens at once (POST /profiles/{u}/games/open). */
  has_moves?: boolean;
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
  /** Games already in the profile, analysed again for their moves. */
  refreshed: number;
};

/** How the last sync ended, shown until the next one starts. */
export type SyncOutcome = {
  added: number;
  refreshed: number;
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
  /** Header summary; the full statistics come from GET /profiles/{u}/stats (ProfileStats). */
  stats: {
    /** Games of the owner with an accuracy for their side: what the stats count. */
    analysed_games: number;
    overall_accuracy: number;
    accuracy_white: number;
    accuracy_black: number;
    games_as_white: number;
    games_as_black: number;
  };
  history: ProfileHistoryItem[];
};

// ── Profile statistics (GET /profiles/{username}/stats, mirror of schemas.py) ──

export type CadenceKey = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence' | 'unknown';
export type PlatformKey = 'chesscom' | 'lichess' | 'pgn';
export type GameResult = 'win' | 'loss' | 'draw';

export type StatsFilters = { days: number | null; cadence: CadenceKey | null; platform: PlatformKey | null };

export type FilterOption = { key: string; label: string; games: number };

export type ResultCounts = { games: number; wins: number; draws: number; losses: number; score: number | null };

/** The owner's games of one colour, cadence, opening or opponent level. */
export type GroupStat = ResultCounts & { key: string; label: string; accuracy: number | null; eco?: string | null };

export type TrendPoint = {
  id?: string | null;
  played_at?: string | null;
  accuracy: number;
  /** Rolling mean of the last games. */
  average: number;
  result?: GameResult | null;
  opponent?: string | null;
  opponent_elo?: number | null;
  side: 'White' | 'Black';
  cadence: CadenceKey;
};

export type RatingSeries = {
  platform: PlatformKey;
  cadence: CadenceKey;
  label: string;
  games: number;
  current: number;
  change: number;
  points: { played_at?: string | null; rating: number }[];
};

export type PhaseStat = {
  phase: 'opening' | 'middlegame' | 'endgame';
  label: string;
  games: number;
  moves: number;
  accuracy: number | null;
  blunders_per_100: number | null;
  mistakes_per_100: number | null;
};

export type ProfileStats = {
  days: number | null;
  cadence: CadenceKey | null;
  platform: PlatformKey | null;
  cadences: FilterOption[];
  platforms: FilterOption[];
  results: ResultCounts;
  accuracy: number | null;
  situations: { critical: number | null; ahead: number | null; behind: number | null };
  colours: GroupStat[];
  /** Oldest first. */
  trend: TrendPoint[];
  /** Games in each point's rolling average. */
  trend_window: number;
  ratings: RatingSeries[];
  quality: {
    games: number;
    moves: number;
    rows: { classification: string; count: number; share: number }[];
    blunders_per_100: number | null;
    mistakes_per_100: number | null;
    inaccuracies_per_100: number | null;
  };
  phases: PhaseStat[];
  by_cadence: GroupStat[];
  openings_white: GroupStat[];
  openings_black: GroupStat[];
  opponents: { average_elo: number | null; average_gap: number | null; groups: GroupStat[] };
  time: TimeStats;
  streaks: {
    current: { kind: GameResult | null; length: number };
    best_win_streak: number;
    best_game: {
      id?: string | null; played_at?: string | null; accuracy: number; opponent?: string | null;
      opponent_elo?: number | null; result?: GameResult | null; side: 'White' | 'Black';
    } | null;
  };
};

/** The owner's time management over the games with clock data (services/clock.py). */
export type TimeStats = {
  games: number;
  moves: number;
  average_move_time: number | null;
  /** % of the base time spent in the opening. */
  opening_share: number | null;
  trouble_games: number;
  trouble_moves: number;
  trouble_errors_per_100: number | null;
  normal_errors_per_100: number | null;
  /** % of the errors made in time trouble. */
  trouble_error_share: number | null;
  only_moves: number;
  only_moves_fast_share: number | null;
  fast_miss_rate: number | null;
  slow_miss_rate: number | null;
};

// ── Training (services/training.py) ──

export type TrainingSummary = {
  total: number;
  due: number;
  new: number;
  new_today: number;
  learning: number;
  retired: number;
  next_due?: string | null;
};

export type TrainingCard = {
  source_key: string;
  ply: number;
  kind: 'blunder' | 'mistake' | 'missed';
  /** Position before the move to find. */
  fen: string;
  side: 'White' | 'Black';
  phase: 'opening' | 'middlegame' | 'endgame';
  /** The move played in the game. */
  move: MoveInsight;
  previous_uci?: string | null;
  win_before: number;
  win_after: number;
  opponent?: string | null;
  played_at?: string | null;
  time_control?: string | null;
  opening?: string | null;
  is_new: boolean;
  reviews: number;
  due?: string | null;
  /** Tactical motifs (src/analysis/motifs.py): in the best line (missed), in the refutation (allowed). */
  motifs: { missed: Motif[]; allowed: Motif[] };
  situations: Situation[];
  /** Theme keys: 'motif:fork', 'situation:convert', 'phase:endgame'… */
  themes: string[];
};

export type Motif = 'back_rank' | 'mate' | 'fork' | 'skewer' | 'pin' | 'discovered' | 'hanging' | 'promotion' | 'material' | 'quiet';
export type Situation = 'convert' | 'defend' | 'punish' | 'time_trouble';

export type TrainingSession = { cards: TrainingCard[]; summary: TrainingSummary; theme?: string | null };

/** One theme of the owner's errors (services/diagnosis.py theme_stats). */
export type ThemeStat = {
  key: string;
  cards: number;
  active: number;
  retired: number;
  missed: number;
  allowed: number;
  /** Winning chances lost by these errors, in points of %. */
  lost: number;
  average_loss: number;
  reviews: number;
  /** % of reviews solved at the first try (null before any review). */
  success: number | null;
};

export type TrainingOverview = {
  summary: TrainingSummary;
  themes: ThemeStat[];
  /** Keys of the themes that cost the most. */
  diagnosis: string[];
  conversion: {
    winning: number; converted: number; conversion_rate: number | null;
    losing: number; saved: number; save_rate: number | null;
  };
  progress: {
    days: { date: string; reviews: number; first_try: number }[];
    total: number;
    success_30d: number | null;
    reviews_30d: number;
    success_previous_30d: number | null;
  };
};

/** How an exercise went, which decides the spaced-repetition rating. */
export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';

export type ReviewResult = { due: string | null; interval_days: number; retired: boolean; summary: TrainingSummary };

/** Progress of a single-game import (SSE `progress` events of /game/import/stream). */
export type AnalysisProgress = {
  current: number;
  total: number;
  side: string;
  san: string;
  classification: string;
};
