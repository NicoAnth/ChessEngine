"""Engine analysis of moves and games: the move insight (build_insight), the live
path (one move at a time, with a session cache) and the parallel PGN import
(phase 1 replay, phase 2 pool analysis, phase 3 in-order rebuild).

An insight keeps the engine's top lines from the position before the move and its
refutation line after it (ENGINE_ANALYSIS["line_plies"] plies each), and, for an
imported PGN with clock comments, the move's clock time (services/clock.py).
"""
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Callable, Dict, Iterable, List, Optional
import io
import threading
import chess
import chess.pgn

from src.core.chess_game import ChessGame
from src.analysis.classifications import Classification
from src.analysis.move_classifier import MoveClassifier
from src.utils import config
from ..managers.engine_manager import EngineManager
from .clock import clock_times

# Analysis parameters, read from the core config (single source of truth).
ANALYSIS_DEPTH = config.ENGINE_ANALYSIS["analysis_depth"]
LIVE_DEPTH = config.ENGINE_ANALYSIS["live_depth"]
ANALYSIS_MULTIPV = config.ENGINE_ANALYSIS["multipv"]
MATE_SCORE = config.ENGINE_ANALYSIS["mate_score"]
LINE_PLIES = config.ENGINE_ANALYSIS["line_plies"]

move_classifier = MoveClassifier()


def _pawns(analysis: Dict[str, Any]) -> float:
    """White-POV score of one engine analysis line, in pawns (mate -> MATE_SCORE)."""
    return analysis["score"].white().score(mate_score=MATE_SCORE) / 100


def engine_line(board: chess.Board, analysis: Dict[str, Any], sign: int, plies: int = LINE_PLIES) -> Dict[str, Any]:
    """One engine line played from `board`: its first `plies` moves in UCI and SAN,
    and its score in pawns from the point of view given by `sign` (1 = White)."""
    replay = board.copy(stack=False)
    uci: List[str] = []
    san: List[str] = []
    for move in (analysis.get("pv") or [])[:plies]:
        if move not in replay.legal_moves:
            break
        san.append(replay.san(move))
        uci.append(move.uci())
        replay.push(move)
    return {"uci": uci, "san": san, "score": round(sign * _pawns(analysis), 2)}


def degraded_insight(
    move: chess.Move,
    board_before: chess.Board,
    side: str,
    opening_info: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Fallback insight when no engine is available (Stockfish missing)."""
    return {
        "move_num": (len(board_before.move_stack) // 2) + 1,
        "side": side,
        "san": board_before.san(move),
        "uci": move.uci(),
        "classification": Classification.UNKNOWN,
        "move_quality": 0.5,
        "score_before": 0.0,
        "score_after": 0.0,
        "opening": opening_info,
    }


def build_insight(
    move: chess.Move,
    board_before: chess.Board,
    side: str,
    alt_info: List[Dict[str, Any]],
    after_list: List[Dict[str, Any]],
    opening_info: Optional[Dict[str, Any]],
    is_opening_move: bool,
) -> Dict[str, Any]:
    """Pure insight builder.

    Given the precomputed engine analyses of the position BEFORE the move (multipv,
    `alt_info`) and AFTER the move (`after_list`), plus the opening context, produce
    the move insight. Touches NO engine and NO mutable game state — safe to call
    after a parallel analysis pass and from any thread.
    """
    move_num = (len(board_before.move_stack) // 2) + 1
    san = board_before.san(move)

    # Scores from the mover's point of view (the engine reports White's).
    sign = 1 if side == "White" else -1
    prev_score = sign * _pawns(alt_info[0])
    score_after = sign * _pawns(after_list[0])
    best_score = prev_score  # the best line's score IS the position's score before the move

    # Rank of the played move among the engine's top lines (-1 = not in the list).
    player_move_rank = -1
    for idx, analysis in enumerate(alt_info):
        if analysis.get("pv") and analysis["pv"][0] == move:
            player_move_rank = idx
            break

    top_moves_eval_drop = 0.0
    position_complexity = 0.0
    if len(alt_info) > 1:
        top_moves_eval_drop = abs(_pawns(alt_info[0]) - _pawns(alt_info[1]))
        position_complexity = max(0.0, min(1.0, 1.0 - (top_moves_eval_drop / 2)))

    is_capture = board_before.is_capture(move)

    classification, move_quality = move_classifier.classify_move(
        player_move_rank=player_move_rank if player_move_rank >= 0 else 3,
        position_complexity=position_complexity,
        prev_score=prev_score,
        score_after=score_after,
        top_moves_eval_drop=top_moves_eval_drop,
        best_score=best_score,
        is_opening_move=is_opening_move,
    )

    # Compute best alternative move SAN and UCI
    best_move_san = ""
    best_move_uci = ""
    if alt_info and "pv" in alt_info[0] and alt_info[0]["pv"]:
        best_move_obj = alt_info[0]["pv"][0]
        if best_move_obj != move:
            best_move_uci = best_move_obj.uci()
            try:
                best_move_san = board_before.san(best_move_obj)
            except Exception:
                best_move_san = best_move_uci

    score_change = round(float(score_after - prev_score), 2)

    # Determine if this is a critical position (matches original desktop logic)
    is_critical = abs(score_change) >= 0.5 or position_complexity > 0.7

    # The engine's top lines before the move, and its best line after it: what the
    # opponent would play against the move (the refutation, when it was an error).
    board_after = board_before.copy(stack=False)
    board_after.push(move)
    lines = [engine_line(board_before, a, sign) for a in alt_info if a.get("pv")]
    refutation = engine_line(board_after, after_list[0], sign) if after_list[0].get("pv") else None

    return {
        "move_num": move_num,
        "side": side,
        "san": san,
        "uci": move.uci(),
        "classification": classification,
        "move_quality": round(float(move_quality), 3),
        "score_before": round(float(prev_score), 2),
        "score_after": round(float(score_after), 2),
        "score_change": score_change,
        "best_move": best_move_san,
        "best_move_uci": best_move_uci,
        "opening": opening_info,
        "player_move_rank": player_move_rank,
        "position_complexity": round(float(position_complexity), 3),
        "top_moves_eval_drop": round(float(top_moves_eval_drop), 3),
        "is_capture": is_capture,
        "is_critical": is_critical,
        "lines": lines,
        "refutation": refutation,
    }


def _normalize(info: Any) -> List[Dict[str, Any]]:
    """Stockfish multipv=1 returns a dict; normalize to a list of analyses."""
    if isinstance(info, dict):
        return [info]
    return info


def analyse_position_cached(
    board: chess.Board,
    score_cache: Optional[Dict[str, Any]],
) -> Optional[List[Dict[str, Any]]]:
    """Multipv analysis of one position on the live engine, memoized by FEN in
    `score_cache` (a session's cache: a position is analysed once, whether it was
    reached as the 'after' of a move, the 'before' of the next one or by /analyze).
    None when no engine is available."""
    fen = board.fen()
    if score_cache is not None and fen in score_cache:
        return score_cache[fen]
    engine_instance = EngineManager.get_instance()
    if engine_instance is None:
        return None
    analysis = _normalize(engine_instance.analyze_position(
        board, depth=ANALYSIS_DEPTH, multipv=ANALYSIS_MULTIPV))
    if score_cache is not None:
        score_cache[fen] = analysis
    return analysis


def position_eval(analysis: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Display eval of a position from its multipv analysis: White-POV score in
    pawns as a string ("1.25"; a mate is +/-(MATE_SCORE - n)/100, e.g. "-99.97" =
    Black mates in 3, "100.00" = Black is checkmated), best move (UCI), depth."""
    top = analysis[0]
    pv = top.get("pv")
    return {
        "score": f"{_pawns(top):.2f}",
        "best_move": pv[0].uci() if pv else "",
        "depth": top.get("depth", 0),
    }


def compute_move_insight(
    game: ChessGame,
    move: chess.Move,
    board_before: chess.Board,
    side: str,
    score_cache: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Analyze a single, already played move (live path) on the shared live engine.

    Both positions (before / after the move) go through `score_cache`: during a
    game the 'before' position is the previous move's 'after', so with a session
    cache each move costs one new engine search instead of two (S-2)."""
    opening_info = game.get_current_opening()
    alt_info = analyse_position_cached(board_before, score_cache)
    after_list = analyse_position_cached(game.board, score_cache) if alt_info is not None else None
    if alt_info is None or after_list is None:
        return degraded_insight(move, board_before, side, opening_info)

    detector = game.opening_detector
    current_index = len(game.board.move_stack) - 1
    is_opening_move = (
        opening_info is not None
        and getattr(detector, "last_theoretical_move_index", -1) >= current_index
    )

    return build_insight(move, board_before, side, alt_info, after_list, opening_info, is_opening_move)


def iter_analyze_fens(
    pool,
    fens: Iterable[str],
    depth: int = ANALYSIS_DEPTH,
    multipv: int = ANALYSIS_MULTIPV,
):
    """Analyse unique FENs concurrently on the engine pool, yielding
    (fen, analysis_or_None, done, total) as each completes (completion order).

    max_workers is capped at the pool size so no worker ever blocks on lease.
    Because each analysis is TT-independent (see EngineInstance.analyze_position),
    a FEN's result is identical to the sequential path — the invariant is preserved
    regardless of which instance analyses it or in what order.
    """
    unique_fens = list(dict.fromkeys(fens))  # de-dup, keep first-seen order
    total = len(unique_fens)
    if total == 0:
        return

    max_workers = max(1, min(getattr(pool, "size", 1), total))

    def work(fen: str):
        try:
            return _normalize(pool.analyze_position(chess.Board(fen), depth=depth, multipv=multipv))
        except Exception:
            return None

    done = 0
    with ThreadPoolExecutor(max_workers=max_workers) as ex:
        futures = {ex.submit(work, fen): fen for fen in unique_fens}
        try:
            for fut in as_completed(futures):
                done += 1
                yield futures[fut], fut.result(), done, total
        finally:
            # A consumer that stops early (a cancelled sync, a closed stream) only
            # waits for the positions already running, not for the whole game.
            for fut in futures:
                fut.cancel()


def analyze_fens_parallel(
    pool,
    fens: Iterable[str],
    depth: int = ANALYSIS_DEPTH,
    multipv: int = ANALYSIS_MULTIPV,
    progress: Optional[Callable[[int, int], None]] = None,
) -> Dict[str, Any]:
    """Drain iter_analyze_fens into {fen: analysis_list_or_None}."""
    results: Dict[str, Any] = {}
    for fen, info, done, total in iter_analyze_fens(pool, fens, depth, multipv):
        results[fen] = info
        if progress is not None:
            progress(done, total)
    return results


# ── PGN import orchestration: phase 1 (sequential replay) → phase 2 (parallel
#    analysis) → phase 3 (in-order insight reconstruction) ──

def parse_games(text: str) -> List[Any]:
    """Parse ALL games from a (possibly multi-game) PGN string. A single exported
    PGN file usually concatenates many games — read_game only returns the first, so
    we loop until the stream is exhausted."""
    games: List[Any] = []
    if not text or not text.strip():
        return games
    stream = io.StringIO(text)
    while True:
        try:
            g = chess.pgn.read_game(stream)
        except Exception:
            break
        if g is None:
            break
        if list(g.mainline_moves()):  # skip empty/header-only entries
            games.append(g)
    return games


def new_imported_game(parsed) -> ChessGame:
    """Build a ChessGame positioned at the PGN's starting position, opening reset."""
    game = ChessGame()  # fresh board, opening detector reset
    game.board = parsed.board().copy(stack=False)
    return game


def replay_and_snapshot(parsed):
    """Phase 1 (sequential): replay the game and freeze each ply's context into an
    immutable snapshot. The order-dependent opening state is read HERE, never from a
    worker thread. Returns (imported_game, snapshots). Raises ValueError(uci) on an
    illegal move.
    """
    game = new_imported_game(parsed)
    times = clock_times(parsed)
    snapshots: List[Dict[str, Any]] = []
    for idx, move in enumerate(parsed.mainline_moves()):
        if move not in game.board.legal_moves:
            raise ValueError(move.uci())
        board_before = game.board.copy()
        side = "White" if game.board.turn == chess.WHITE else "Black"
        game.make_move(move)
        opening_info = game.get_current_opening()
        detector = game.opening_detector
        current_index = len(game.board.move_stack) - 1
        is_opening_move = (
            opening_info is not None
            and getattr(detector, "last_theoretical_move_index", -1) >= current_index
        )
        snapshots.append({
            "idx": idx,
            "move": move,
            "side": side,
            "board_before": board_before,
            "before_fen": board_before.fen(),
            "after_fen": game.board.fen(),
            "opening_info": opening_info,
            "is_opening_move": is_opening_move,
            "clock": times[idx]["clock"],
            "time_spent": times[idx]["time_spent"],
        })
    return game, snapshots


def snapshot_fens(snapshots) -> List[str]:
    """All FENs needed by a snapshot list (before + after of each ply)."""
    fens: List[str] = []
    for s in snapshots:
        fens.append(s["before_fen"])
        fens.append(s["after_fen"])
    return fens


def build_one_insight(s, analyses: Dict[str, Any]) -> Dict[str, Any]:
    """Build the insight for ONE snapshot from precomputed analyses, falling back to
    a degraded insight if its position(s) failed or no engine was available. The
    move's clock time, when the PGN had one, is added either way."""
    alt = analyses.get(s["before_fen"])
    aft = analyses.get(s["after_fen"])
    insight = None
    if alt is not None and aft is not None:
        try:
            insight = build_insight(
                s["move"], s["board_before"], s["side"], alt, aft, s["opening_info"], s["is_opening_move"])
        except Exception:
            insight = None
    if insight is None:
        insight = degraded_insight(s["move"], s["board_before"], s["side"], s["opening_info"])
    if s.get("clock") is not None:
        insight["clock"] = s["clock"]
        insight["time_spent"] = s.get("time_spent")
    return insight


def build_evaluations(snapshots, analyses: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Phase 3: reconstruct insights in move order from the precomputed analyses.
    A position with a missing/failed analysis (or no engine) falls back to a
    degraded insight so the move count is preserved."""
    return [build_one_insight(s, analyses) for s in snapshots]


def analyze_pgn(parsed):
    """Full parallel import of a parsed PGN.
    Returns (imported_game, evaluations, analyses) — analyses = {fen: multipv list}."""
    game, snapshots = replay_and_snapshot(parsed)
    pool = EngineManager.get_pool()
    analyses = analyze_fens_parallel(pool, snapshot_fens(snapshots)) if pool is not None else {}
    evaluations = build_evaluations(snapshots, analyses)
    return game, evaluations, analyses


# ── « Find the move » attempts (Rapport moments, Entraînement) ──

class _BoundedCache(OrderedDict):
    """FEN -> analysis, forgetting the oldest entries beyond `size`."""

    def __init__(self, size: int):
        super().__init__()
        self.size = size

    def __setitem__(self, key, value):
        super().__setitem__(key, value)
        self.move_to_end(key)
        while len(self) > self.size:
            self.popitem(last=False)


_attempt_cache = _BoundedCache(512)
_attempt_lock = threading.Lock()


def judge_attempt(fen: str, uci: str) -> Optional[Dict[str, Any]]:
    """The insight of playing `uci` in `fen`, classified exactly like a game move
    (same depth, same classifier), so a training attempt is judged like the game.
    Positions are cached, so retrying the same exercise costs one search. Raises
    ValueError for an unreadable FEN or an illegal move; None without an engine."""
    board = chess.Board(fen)
    move = chess.Move.from_uci(uci)
    if move not in board.legal_moves:
        raise ValueError(f"Illegal move {uci}")
    side = "White" if board.turn == chess.WHITE else "Black"
    after = board.copy(stack=False)
    after.push(move)
    with _attempt_lock:  # the cache is shared by concurrent requests
        alt_info = analyse_position_cached(board, _attempt_cache)
        after_list = analyse_position_cached(after, _attempt_cache) if alt_info is not None else None
    if alt_info is None or after_list is None:
        return None
    return build_insight(move, board, side, alt_info, after_list, None, False)
