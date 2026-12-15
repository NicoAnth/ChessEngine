"""API request/response models — the contract with the frontend.

Mirror: web/frontend/src/lib/types.ts (keep field names in sync).
"""
from pydantic import BaseModel, Field, ConfigDict
from typing import Dict, Optional, List, Any

from src.analysis.classifications import Classification


class GameResponse(BaseModel):
    session_id: str
    fen: str
    turn: str
    is_game_over: bool


class SessionRequest(BaseModel):
    session_id: str


class MoveRequest(SessionRequest):
    uci: str


class AnalysisResponse(BaseModel):
    """Eval of the current position. `score` = White-POV pawns as a string; a mate is
    +/-(100 - n/100) (e.g. "-99.97" = Black mates in 3, "100.00" = Black is mated)."""
    score: str
    best_move: str
    depth: int


class MoveResponse(BaseModel):
    success: bool
    fen: str
    is_check: bool
    is_checkmate: bool
    message: Optional[str] = None
    played_uci: Optional[str] = None
    # Eval of the position after the move (saves the client a /game/analyze call).
    analysis: Optional[AnalysisResponse] = None


class UndoResponse(BaseModel):
    fen: str
    turn: str
    is_game_over: bool
    undone_uci: Optional[str] = None


# ── Analysis output (GET /game/{session_id}/insights, batch summaries) ──

class OpeningInfo(BaseModel):
    eco: Optional[str] = None
    name: Optional[str] = None


class LastOpeningInfo(OpeningInfo):
    move_index: Optional[int] = None  # ply index of the last move still in theory


class EngineLine(BaseModel):
    """An engine line (ENGINE_ANALYSIS["line_plies"] plies at most) and its score in
    pawns from the MOVER's point of view."""
    uci: List[str]
    san: List[str]
    score: float


class MoveInsight(BaseModel):
    """One analysed move (services/analysis.py build_insight). Scores in pawns from
    the MOVER's point of view. A degraded insight (no engine) only fills the fields
    up to `opening`, with classification UNKNOWN. `clock` / `time_spent` (seconds)
    come from the PGN's clock comments, when it has them (services/clock.py)."""
    model_config = ConfigDict(extra="allow")

    move_num: int
    side: str  # "White" | "Black"
    san: str
    uci: str
    classification: Classification
    move_quality: float
    score_before: float
    score_after: float
    score_change: Optional[float] = None
    best_move: Optional[str] = None
    best_move_uci: Optional[str] = None
    opening: Optional[OpeningInfo] = None
    player_move_rank: Optional[int] = None  # 0 = engine's best, -1 = outside its top lines
    position_complexity: Optional[float] = None
    top_moves_eval_drop: Optional[float] = None
    is_capture: Optional[bool] = None
    is_critical: Optional[bool] = None
    lines: Optional[List[EngineLine]] = None  # the engine's top lines before the move
    refutation: Optional[EngineLine] = None   # its best line after the move
    clock: Optional[float] = None             # mover's clock after the move
    time_spent: Optional[float] = None


class SideStats(BaseModel):
    """src/analysis/player_stats.py calculate_player_stats (percentages 0-100)."""
    precision: float
    accuracy: float
    avg_expected_points_loss: float
    best_move_percentage: float
    critical_accuracy: float
    acpl: float
    consistency: float
    t1_accuracy: float  # accuracy when ahead
    t2_accuracy: float  # accuracy when behind
    counts: Dict[str, int]  # per Classification label
    total_moves: int


class Difficulty(BaseModel):
    """services/difficulty.py calculate_difficulty (1-10)."""
    overall: float
    white: float
    black: float


class EvalPoint(BaseModel):
    ply: int
    score: float  # White-POV pawns after that ply


class TimeSummary(BaseModel):
    """One side's time management in one game (services/clock.py time_summary), in seconds."""
    base: float
    increment: float
    moves: int
    total: float
    average: float
    opening: float               # spent in the opening phase
    trouble_moves: int           # moves started in time trouble
    trouble_errors: int          # errors (Erreur, Grosse erreur) among them
    errors: int
    only_moves: int              # positions with a single good move
    only_moves_fast: int         # … played fast (under half the average time)
    only_moves_missed: int       # … where it was missed
    only_moves_fast_missed: int
    final_clock: Optional[float] = None


class KeyMoment(BaseModel):
    """A turning point of the game (services/key_moments.py), chances in %."""
    ply: int  # 1-based: the move is moves[ply - 1]
    side: str
    win_before: float
    win_after: float
    loss: float
    missed: bool  # the move missed the chance to punish an opponent's error


class KeyMoments(BaseModel):
    all: List[KeyMoment]
    white: List[KeyMoment]
    black: List[KeyMoment]


# ── The Rapport's story of the game (services/game_report.py); chances in % for White ──

class StorySegment(BaseModel):
    from_ply: int
    to_ply: int
    state: str  # 'white_winning' | 'white' | 'equal' | 'black' | 'black_winning'


class BestMoment(BaseModel):
    ply: int
    chance: float  # the side's own winning chances


class SlippedWin(BestMoment):
    side: str


class GameStory(BaseModel):
    plies: int
    segments: List[StorySegment]
    share: Dict[str, float]  # % of the plies: white better, equal, black better
    best: Dict[str, Optional[BestMoment]]  # each side's best moment ('white', 'black')
    decided_at: Optional[int] = None  # from this ply on, the winner never fell under 70 %
    winner: Optional[str] = None
    termination: Optional[str] = None  # 'time' | 'resignation' | 'checkmate' | 'abandoned'
    comeback: bool                     # the winner was under 30 % at some point
    against_eval: bool                 # the winner was worse after the last move
    slipped: List[SlippedWin]          # a side that was winning (85 %) and did not win


class OpeningFacts(BaseModel):
    eco: Optional[str] = None
    name: Optional[str] = None
    book_until_ply: int  # last move still in the opening book (0 = none)
    left_by: Optional[str] = None  # side whose move left the book
    end_ply: int  # last ply of the opening phase
    chance_at_end: Optional[float] = None


class PhasePlay(BaseModel):
    phase: str  # 'opening' | 'middlegame' | 'endgame'
    moves: int
    first_move: Optional[int] = None
    last_move: Optional[int] = None
    accuracy: Optional[float] = None
    inaccuracies: int
    mistakes: int
    blunders: int


class GameError(KeyMoment):
    punished: bool  # the opponent's reply was the right one
    serious: bool   # Erreur or Grosse erreur (else Imprécision)


class GameReport(BaseModel):
    story: GameStory
    opening: OpeningFacts
    phases: Dict[str, List[PhasePlay]]  # 'white', 'black'
    errors: List[GameError]
    cadence: str  # services/profile_stats.cadence_of


class GameInsightsResponse(BaseModel):
    initial_fen: str
    opening: Optional[OpeningInfo] = None
    last_opening: Optional[LastOpeningInfo] = None
    moves: List[MoveInsight]
    white_stats: SideStats
    black_stats: SideStats
    headers: Dict[str, str]
    eval_chart: List[EvalPoint]
    difficulty: Difficulty
    key_moments: KeyMoments
    white_time: Optional[TimeSummary] = None
    black_time: Optional[TimeSummary] = None
    report: GameReport


class BatchGameSummary(BaseModel):
    """One game of a batch import (SSE `game_done` event and GET /game/batch/{id})."""
    index: int
    session_id: str  # reopen it with GET /game/{session_id}/insights
    white: str
    black: str
    result: str
    date: str = ""
    eco: str = ""
    opening: str = ""
    moves: int
    white_accuracy: Optional[float] = None
    black_accuracy: Optional[float] = None
    fen: str  # final position


class BatchResponse(BaseModel):
    batch_id: str
    status: str  # "running" | "done"
    games: List[BatchGameSummary]


class ImportPgnRequest(BaseModel):
    session_id: str
    pgn: str
    profile_username: Optional[str] = None


class ImportPgnResponse(BaseModel):
    success: bool
    fen: str
    turn: str
    is_game_over: bool
    imported_moves: int
    headers: Dict[str, str] = {}
    message: Optional[str] = None


class BatchImportRequest(BaseModel):
    """Analyse many games at once. `pgn` is a (possibly multi-game) PGN blob and/or
    `pgns` a list of PGN strings (e.g. one per game from a Chess.com/Lichess fetch).
    Both are flattened into a single list of games."""
    pgn: Optional[str] = None
    pgns: Optional[List[str]] = None
    profile_username: Optional[str] = None


class EngineStatusResponse(BaseModel):
    available: bool
    engine_path: str
    error: Optional[str] = None


class CreateProfileRequest(BaseModel):
    username: str


class ProfileSummary(BaseModel):
    username: str
    chesscom_username: Optional[str] = None
    lichess_username: Optional[str] = None
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    total_games: int


class ProfileDetailsResponse(BaseModel):
    profile: Dict[str, Any]
    stats: Dict[str, Any]
    history: List[Dict[str, Any]]


class LinkChessComRequest(BaseModel):
    chesscom_username: str


class LinkLichessRequest(BaseModel):
    lichess_username: str


class ExternalGame(BaseModel):
    """A finished game of a linked account (services/chesscom.py, services/lichess.py)."""
    uuid: str
    source: str  # 'chesscom' | 'lichess'
    # Same identity as the stored game once analysed (services/online.url_key).
    source_key: Optional[str] = None
    url: Optional[str] = None
    pgn: Optional[str] = None
    time_control: Optional[str] = None
    time_class: Optional[str] = None  # bullet, blitz, rapid, daily / correspondence…
    end_time: int
    rated: bool
    fen: Optional[str] = None
    user_color: str
    user_result: str
    user_rating: Optional[int] = None
    opponent_username: str
    opponent_rating: Optional[int] = None
    analysed: bool = False  # already stored in the profile


class SyncRequest(BaseModel):
    """Sync a profile: analyse up to `limit` games of its linked accounts that it
    does not have yet (or has without its moves), newest first (services/profile_sync.py)."""
    limit: int = Field(default=50, ge=1, le=200)


class OpenStoredGameRequest(BaseModel):
    """Reopen a profile game from its stored moves, without analysing it again."""
    source_key: str


class OpenStoredGameResponse(BaseModel):
    session_id: str


# ── « Find the move » attempts and training (services/training.py) ──

class AttemptRequest(BaseModel):
    fen: str  # position before the move
    uci: str


class TrainingSummary(BaseModel):
    total: int     # cards not retired
    due: int       # reviewed cards due today
    new: int       # cards never reviewed
    new_today: int  # new cards a session would show today (daily limit)
    learning: int  # reviewed, not due today
    retired: int   # learned: next review was more than training.RETIRE_DAYS away
    next_due: Optional[str] = None


class TrainingCard(BaseModel):
    source_key: str
    ply: int
    kind: str  # 'blunder' | 'mistake' | 'missed'
    fen: str   # position before the move to find
    side: str
    phase: str
    move: MoveInsight  # the move played in the game
    previous_uci: Optional[str] = None  # the opponent's move that led to the position
    win_before: float
    win_after: float
    opponent: Optional[str] = None
    played_at: Optional[str] = None
    time_control: Optional[str] = None  # formatted for display
    opening: Optional[str] = None
    is_new: bool
    reviews: int
    due: Optional[str] = None
    motifs: Dict[str, List[str]]  # 'missed' / 'allowed': src/analysis/motifs.MOTIFS
    situations: List[str]         # 'convert' | 'defend' | 'punish' | 'time_trouble'
    themes: List[str]             # 'motif:fork', 'situation:convert', 'phase:endgame'…


class TrainingSession(BaseModel):
    cards: List[TrainingCard]
    summary: TrainingSummary
    theme: Optional[str] = None  # a themed session


class ThemeStat(BaseModel):
    """One theme of the owner's errors (services/diagnosis.theme_stats)."""
    key: str
    cards: int
    active: int
    retired: int
    missed: int   # motifs: the player had it and missed it
    allowed: int  # motifs: the error let the opponent have it
    lost: float   # winning chances lost by these errors, in points of %
    average_loss: float
    reviews: int
    success: Optional[float] = None  # % of reviews solved at the first try


class ConversionStats(BaseModel):
    winning: int  # games where the owner reached +2 or better
    converted: int
    conversion_rate: Optional[float] = None
    losing: int   # games where the owner fell to −2 or worse
    saved: int    # … and did not lose
    save_rate: Optional[float] = None


class ProgressDay(BaseModel):
    date: str
    reviews: int
    first_try: int


class TrainingProgress(BaseModel):
    days: List[ProgressDay]  # the last 14 local days, oldest first
    total: int
    success_30d: Optional[float] = None
    reviews_30d: int
    success_previous_30d: Optional[float] = None


class TrainingOverview(BaseModel):
    summary: TrainingSummary
    themes: List[ThemeStat]
    diagnosis: List[str]  # keys of the themes that cost the most
    conversion: ConversionStats
    progress: TrainingProgress


class ReviewRequest(BaseModel):
    source_key: str
    ply: int
    rating: str  # 'again' | 'hard' | 'good' | 'easy'


class ReviewResponse(BaseModel):
    due: Optional[str] = None
    interval_days: float
    retired: bool
    summary: TrainingSummary



# ── Profile statistics (services/profile_stats.py) ──

class FilterOption(BaseModel):
    key: str
    label: str
    games: int


class ResultCounts(BaseModel):
    games: int
    wins: int
    draws: int
    losses: int
    score: Optional[float] = None  # % of the points: (wins + draws / 2) / games


class GroupStat(ResultCounts):
    """The owner's games of one colour, cadence, opening or opponent level."""
    key: str
    label: str
    accuracy: Optional[float] = None
    eco: Optional[str] = None  # openings only


class TrendPoint(BaseModel):
    id: Optional[str] = None
    played_at: Optional[str] = None
    accuracy: float
    average: float  # rolling mean of the last games (profile_stats.TREND_WINDOW)
    result: Optional[str] = None
    opponent: Optional[str] = None
    opponent_elo: Optional[int] = None
    side: str
    cadence: str


class RatingPoint(BaseModel):
    played_at: Optional[str] = None
    rating: int


class RatingSeries(BaseModel):
    """The owner's rating on one platform and cadence (the PGN's, before each game)."""
    platform: str
    cadence: str
    label: str
    games: int
    current: int
    change: int
    points: List[RatingPoint]


class QualityRow(BaseModel):
    classification: str
    count: int
    share: float


class QualityStats(BaseModel):
    games: int  # games with per-move counts (synced or imported since the sync)
    moves: int
    rows: List[QualityRow]
    blunders_per_100: Optional[float] = None
    mistakes_per_100: Optional[float] = None
    inaccuracies_per_100: Optional[float] = None


class PhaseStat(BaseModel):
    phase: str
    label: str
    games: int
    moves: int
    accuracy: Optional[float] = None
    blunders_per_100: Optional[float] = None
    mistakes_per_100: Optional[float] = None


class TimeStats(BaseModel):
    """The owner's time management over the games with clock data (services/clock.py)."""
    games: int
    moves: int
    average_move_time: Optional[float] = None  # seconds
    opening_share: Optional[float] = None      # % of the base time spent in the opening
    trouble_games: int                         # games where the owner got into time trouble
    trouble_moves: int
    trouble_errors_per_100: Optional[float] = None
    normal_errors_per_100: Optional[float] = None  # errors per 100 moves out of time trouble
    trouble_error_share: Optional[float] = None    # % of the errors made in time trouble
    only_moves: int
    only_moves_fast_share: Optional[float] = None  # % of them played fast
    fast_miss_rate: Optional[float] = None         # % missed when played fast
    slow_miss_rate: Optional[float] = None         # % missed when given time


class Situations(BaseModel):
    critical: Optional[float] = None  # accuracy in critical positions
    ahead: Optional[float] = None     # when better (eval > +0.5)
    behind: Optional[float] = None    # when worse (eval < -0.5)


class OpponentStats(BaseModel):
    average_elo: Optional[int] = None
    average_gap: Optional[int] = None  # opponent minus owner
    groups: List[GroupStat]


class BestGame(BaseModel):
    id: Optional[str] = None
    played_at: Optional[str] = None
    accuracy: float
    opponent: Optional[str] = None
    opponent_elo: Optional[int] = None
    result: Optional[str] = None
    side: str


class CurrentStreak(BaseModel):
    kind: Optional[str] = None  # 'win' | 'loss' | 'draw'
    length: int


class Streaks(BaseModel):
    current: CurrentStreak
    best_win_streak: int
    best_game: Optional[BestGame] = None


class ProfileStatsResponse(BaseModel):
    """GET /api/profiles/{username}/stats: the owner's analysed games, filtered."""
    days: Optional[int] = None
    cadence: Optional[str] = None
    platform: Optional[str] = None
    cadences: List[FilterOption]   # cadences present in the period (filter choices)
    platforms: List[FilterOption]
    results: ResultCounts
    accuracy: Optional[float] = None
    situations: Situations
    colours: List[GroupStat]
    trend: List[TrendPoint]  # oldest first, the last profile_stats.TREND_MAX_GAMES games
    trend_window: int        # games in the rolling average of each TrendPoint
    ratings: List[RatingSeries]
    quality: QualityStats
    phases: List[PhaseStat]
    by_cadence: List[GroupStat]
    openings_white: List[GroupStat]
    openings_black: List[GroupStat]
    opponents: OpponentStats
    streaks: Streaks
    time: TimeStats


# ── Persisted profile schema — source of truth for user_profiles/web/<slug>.json ──

class GameRecord(BaseModel):
    """One imported, analyzed game stored inside a profile."""
    model_config = ConfigDict(extra="allow")  # keep any unknown keys on round-trip

    id: str
    # Identity of the game across re-imports (see profile_manager.game_key): a URL
    # (Chess.com Link / Lichess Site) or a hash of headers + moves.
    source_key: Optional[str] = None
    imported_at: Optional[str] = None
    event: Optional[str] = None
    site: Optional[str] = None
    date: Optional[str] = None
    round: Optional[str] = None
    result: Optional[str] = None
    time_control: Optional[str] = None
    eco: Optional[str] = None
    opening_name: Optional[str] = None
    white: Optional[str] = None
    black: Optional[str] = None
    white_elo: Optional[str] = None
    black_elo: Optional[str] = None
    moves: int = 0
    user_side: str = "Unknown"
    user_accuracy: Optional[float] = None
    user_precision: Optional[float] = None
    user_best_move_percentage: Optional[float] = None
    user_total_moves: Optional[int] = None
    difficulty: Optional[Dict[str, Any]] = None
    # Since the profile sync: when it was played (ISO-8601, from the PGN headers),
    # both sides' full stats (the owner's side is decided at read time from the
    # profile's linked accounts), per-phase stats and the PGN, for later analyses.
    played_at: Optional[str] = None
    white_stats: Optional[Dict[str, Any]] = None
    black_stats: Optional[Dict[str, Any]] = None
    white_phases: Optional[Dict[str, Any]] = None
    black_phases: Optional[Dict[str, Any]] = None
    # Since the clock is read: each side's time summary (services/clock.py), when
    # the PGN had clock comments. The moves themselves are in the move store.
    white_time: Optional[Dict[str, Any]] = None
    black_time: Optional[Dict[str, Any]] = None
    pgn: Optional[str] = None


class StoredProfile(BaseModel):
    """A user profile as persisted to disk (web side)."""
    model_config = ConfigDict(extra="allow")  # preserve any extra keys already on disk

    username: str
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    chesscom_username: Optional[str] = None
    lichess_username: Optional[str] = None
    last_synced_at: Optional[str] = None
    games: List[GameRecord] = Field(default_factory=list)
