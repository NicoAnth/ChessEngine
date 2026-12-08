"""Shared steps of every game import (single PGN, SSE stream, batch).

The three import endpoints used to repeat the same "finish the import" code:
store the analysed game in its session, compute both sides' stats and the
difficulty, attach the game to the active profile, format headers for display.
It lives here once, so the routers only parse requests and stream progress.
"""
import json
import logging
from typing import Any, Dict, List, Optional, Tuple

import chess

from src.analysis.classifications import Classification
from src.analysis.player_stats import PlayerStats
from src.core.chess_game import ChessGame
from ..managers.profile_manager import profile_manager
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


def finalize_import(
    session: Dict[str, Any],
    game: ChessGame,
    evaluations: List[Dict[str, Any]],
    headers: Dict[str, str],
    profile_username: Optional[str],
    analyses: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Store an analysed game in its session, compute its stats and attach it to
    the profile (if any). A degraded game (some moves without engine analysis) is
    never attached: its stats would be wrong. Returns the stats dict (see game_stats)."""
    session["game"] = game
    session["move_evaluations"] = evaluations
    session["headers"] = headers
    # Positions analysed during the import seed the session cache: /game/analyze on
    # the final position and the next live moves reuse them instead of re-searching.
    session["score_cache"] = {fen: a for fen, a in (analyses or {}).items() if a is not None}

    stats = game_stats(evaluations)
    if profile_username and is_degraded(evaluations):
        logger.warning("Not attaching a partially analysed game to profile '%s'", profile_username)
    elif profile_username:
        try:
            profile_manager.add_imported_game(
                username=profile_username,
                headers=headers,
                move_evaluations=evaluations,
                white_stats=stats["white_stats"],
                black_stats=stats["black_stats"],
                difficulty=stats["difficulty"],
            )
        except Exception as e:
            logger.warning("Failed to attach imported game to profile '%s': %s", profile_username, e)
    return stats
