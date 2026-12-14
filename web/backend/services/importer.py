"""Shared steps of every game import (single PGN, SSE stream, batch, profile sync).

The import endpoints used to repeat the same "finish the import" code: store the
analysed game in its session, compute both sides' stats and the difficulty,
attach the game to the active profile (its record, and every move in the move
store), format headers for display. It lives here once, so the routers only parse
requests and stream progress.
"""
import json
import logging
from typing import Any, Dict, Iterator, List, Optional, Tuple

import chess
import chess.pgn

from src.analysis.classifications import Classification
from src.analysis.player_stats import PlayerStats
from src.core.chess_game import ChessGame
from ..managers.profile_manager import game_key, played_at, profile_manager
from .analysis import build_evaluations, iter_analyze_fens, replay_and_snapshot, snapshot_fens
from .clock import game_time_summaries
from .difficulty import calculate_difficulty

logger = logging.getLogger(__name__)

player_stats = PlayerStats()


def sse(obj: Dict[str, Any]) -> str:
    """One Server-Sent Events frame."""
    return f"data: {json.dumps(obj)}\n\n"


def clean_headers(parsed) -> Dict[str, str]:
    """PGN headers without empty or '?' placeholder values."""
    return {k: v for k, v in parsed.headers.items() if v and v != "?"}


def display_headers(headers: Dict[str, str]) -> Dict[str, str]:
    """Copy of the headers with a human-readable TimeControl (raw value kept in session)."""
    shown = dict(headers)
    if "TimeControl" in shown:
        shown["TimeControl"] = profile_manager.format_time_control(shown["TimeControl"])
    return shown


def split_sides(evaluations: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """(white_moves, black_moves) of a move-evaluation list."""
    white = [ev for ev in evaluations if ev.get("side") == "White"]
    black = [ev for ev in evaluations if ev.get("side") == "Black"]
    return white, black


def game_stats(evaluations: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Both sides' stats + the game difficulty for a move-evaluation list."""
    white, black = split_sides(evaluations)
    return {
        "white_stats": player_stats.calculate_player_stats(white),
        "black_stats": player_stats.calculate_player_stats(black),
        "difficulty": calculate_difficulty(white, black),
    }


def turn_name(board: chess.Board) -> str:
    return "white" if board.turn == chess.WHITE else "black"


def is_degraded(evaluations: List[Dict[str, Any]]) -> bool:
    """True when at least one move has no engine analysis (Classification.UNKNOWN)."""
    return any(ev.get("classification") == Classification.UNKNOWN for ev in evaluations)


class GameAnalysis:
    """One parsed game analysed on the engine pool.

    Phase 1 (sequential replay, which freezes each ply's opening context) runs in
    the constructor and raises ValueError on an illegal move. Iterating `run()`
    analyses the game's unique positions in parallel and yields (done, total) as
    each one completes; `evaluations` then gives the move insights in order.
    Stopping the iteration early cancels the positions not started yet.
    """

    def __init__(self, pool, parsed):
        self.pool = pool
        self.game, self.snapshots = replay_and_snapshot(parsed)
        self.fens = snapshot_fens(self.snapshots)
        self.position_total = len(dict.fromkeys(self.fens))
        self.analyses: Dict[str, Any] = {}

    def run(self) -> Iterator[Tuple[int, int]]:
        for fen, info, done, total in iter_analyze_fens(self.pool, self.fens):
            self.analyses[fen] = info
            yield done, total

    @property
    def evaluations(self) -> List[Dict[str, Any]]:
        return build_evaluations(self.snapshots, self.analyses)


def export_pgn(headers: Dict[str, str], board: chess.Board, clocks: Optional[List[Optional[float]]] = None) -> str:
    """The game as a PGN text: its headers, the moves played on `board` and, when
    given, each move's clock as a [%clk] comment (None = no clock for that move)."""
    pgn_game = chess.pgn.Game.from_board(board)
    for name, value in headers.items():
        pgn_game.headers[name] = value
    node = pgn_game
    for clock in clocks or []:
        node = node.next()
        if node is None:
            break
        if clock is not None:
            node.set_clock(clock)
    return str(pgn_game)


def final_opening_name(evaluations: List[Dict[str, Any]]) -> Optional[str]:
    """Name of the last opening recognised in the game, if any."""
    names = [ev["opening"].get("name") for ev in evaluations if ev.get("opening")]
    return names[-1] if names else None


def phase_summary(moves: List[Dict[str, Any]]) -> Dict[str, Any]:
    """One side's accuracy, move count and move-quality counts per game phase."""
    return {
        phase: {key: stats.get(key) for key in ("accuracy", "precision", "total_moves", "counts")}
        for phase, stats in player_stats.calculate_phase_stats(moves).items()
    }


def attach_to_profile(
    profile_username: str,
    game: ChessGame,
    evaluations: List[Dict[str, Any]],
    headers: Dict[str, str],
    stats: Dict[str, Any],
) -> bool:
    """Store an analysed game in a profile: its record (stats per side and per
    phase, clock summary, PGN with its clock comments) and every move in the move
    store. A degraded game (some moves without engine analysis) is never attached:
    its stats would be wrong. Returns True when the game was stored."""
    if is_degraded(evaluations):
        logger.warning("Not attaching a partially analysed game to profile '%s'", profile_username)
        return False
    white, black = split_sides(evaluations)
    try:
        profile_manager.add_imported_game(
            username=profile_username,
            headers=headers,
            move_evaluations=evaluations,
            white_stats=stats["white_stats"],
            black_stats=stats["black_stats"],
            difficulty=stats["difficulty"],
            phase_stats={"white": phase_summary(white), "black": phase_summary(black)},
            pgn=export_pgn(headers, game.board, [ev.get("clock") for ev in evaluations]),
            time_stats=game_time_summaries(evaluations, headers.get("TimeControl")),
        )
    except Exception as e:
        logger.warning("Failed to attach imported game to profile '%s': %s", profile_username, e)
        return False
    try:
        profile_manager.moves.save_game(
            profile_username, game_key(headers, evaluations), headers, game.board.root().fen(), evaluations,
            played_at=played_at(headers), opening=final_opening_name(evaluations))
    except Exception as e:
        # The record is stored; without its moves the next sync analyses it again.
        logger.warning("Failed to store the moves of a game of profile '%s': %s", profile_username, e)
    return True


def restore_stored_game(session: Dict[str, Any], stored: Dict[str, Any]) -> None:
    """Fill a session with a game of the move store (move_store.load_game): the
    board is replayed (the opening detector with it) and the stored insights are
    used as they are, so no engine work is needed."""
    game = ChessGame()
    game.board = chess.Board(stored["initial_fen"])
    for insight in stored["moves"]:
        if not game.make_move(chess.Move.from_uci(insight["uci"])):
            raise ValueError(f"Illegal stored move {insight['uci']}")
    session["game"] = game
    session["move_evaluations"] = stored["moves"]
    session["headers"] = stored["headers"]
    session["score_cache"] = {}


def finalize_import(
    session: Dict[str, Any],
    game: ChessGame,
    evaluations: List[Dict[str, Any]],
    headers: Dict[str, str],
    profile_username: Optional[str],
    analyses: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Store an analysed game in its session, compute its stats and attach it to
    the profile (if any, see attach_to_profile). Returns the stats dict (see game_stats)."""
    session["game"] = game
    session["move_evaluations"] = evaluations
    session["headers"] = headers
    # Positions analysed during the import seed the session cache: /game/analyze on
    # the final position and the next live moves reuse them instead of re-searching.
    session["score_cache"] = {fen: a for fen, a in (analyses or {}).items() if a is not None}

    stats = game_stats(evaluations)
    if profile_username:
        attach_to_profile(profile_username, game, evaluations, headers, stats)
    return stats
