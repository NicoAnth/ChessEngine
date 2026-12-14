"""Chess.com public API: check an account and read its finished games, newest first.

Chess.com stores games in monthly archives (one URL per month, oldest first).
`iter_games` walks them from the current month backwards, so a caller that needs
the N latest games stops as soon as it has them, even early in a month.
Only standard chess is kept (no Chess960, Bughouse…): the analysis needs it.
"""
import logging
from typing import Any, Dict, Iterator, List, Optional

import requests

from .online import ExternalServiceError, pgn_headers, url_key

logger = logging.getLogger(__name__)

BASE_URL = "https://api.chess.com/pub"
# Chess.com asks API clients for a descriptive User-Agent.
HEADERS = {"User-Agent": "Caissa/1.0 (local chess analysis app)"}
TIMEOUT = 15

# Player result codes that mean the player lost; "win" wins, every other code is a draw
# (agreed, repetition, stalemate, insufficient, 50move, timevsinsufficient).
_LOSS_CODES = {"checkmated", "timeout", "resigned", "lose", "abandoned", "bughousepartnerlose"}


def map_result(code: Optional[str]) -> str:
    """A Chess.com player result code as 'win', 'loss' or 'draw'."""
    code = (code or "").lower()
    if code == "win":
        return "win"
    if code in _LOSS_CODES:
        return "loss"
    return "draw"


def to_external_game(raw: Dict[str, Any], username: str) -> Optional[Dict[str, Any]]:
    """An archive entry as an ExternalGame dict, or None if it is not a standard
    game of `username` with moves."""
    pgn = raw.get("pgn") or ""
    if raw.get("rules", "chess") != "chess" or not pgn:
        return None
    white, black = raw.get("white") or {}, raw.get("black") or {}
    me = username.lower()
    if (white.get("username") or "").lower() == me:
        color, mine, opponent = "white", white, black
    elif (black.get("username") or "").lower() == me:
        color, mine, opponent = "black", black, white
    else:
        return None
    return {
        "uuid": raw.get("uuid") or str(raw.get("end_time", "")),
        "source": "chesscom",
        "source_key": url_key(pgn_headers(pgn)),
        "url": raw.get("url"),
        "pgn": pgn,
        "time_control": raw.get("time_control"),
        "time_class": raw.get("time_class"),
        "end_time": int(raw.get("end_time") or 0),
        "rated": bool(raw.get("rated", False)),
        "fen": raw.get("fen"),
        "user_color": color,
        "user_result": map_result(mine.get("result")),
        "user_rating": mine.get("rating"),
        "opponent_username": opponent.get("username") or "?",
        "opponent_rating": opponent.get("rating"),
    }


def _get_json(url: str) -> Dict[str, Any]:
    try:
        response = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
    except requests.RequestException as e:
        raise ExternalServiceError(f"Chess.com unreachable: {e}") from e
    if response.status_code != 200:
        raise ExternalServiceError(f"Chess.com answered HTTP {response.status_code}")
    return response.json()


class ChessComService:
    @staticmethod
    def validate_user(username: str) -> bool:
        """True if the Chess.com account exists."""
        try:
            response = requests.get(f"{BASE_URL}/player/{username}", headers=HEADERS, timeout=5)
            return response.status_code == 200
        except requests.RequestException as e:
            logger.warning("Chess.com validation error: %s", e)
            return False

    @staticmethod
    def iter_games(username: str) -> Iterator[Dict[str, Any]]:
        """Every standard game of the account, newest first (ExternalGame dicts).
        Raises ExternalServiceError if the archive list cannot be read; a month that
        fails to load is skipped with a warning."""
        archives = _get_json(f"{BASE_URL}/player/{username}/games/archives").get("archives", [])
        for month_url in reversed(archives):
            try:
                games = _get_json(month_url).get("games", [])
            except ExternalServiceError as e:
                logger.warning("Skipping Chess.com archive %s: %s", month_url, e)
                continue
            games.sort(key=lambda g: g.get("end_time", 0), reverse=True)
            for raw in games:
                game = to_external_game(raw, username)
                if game:
                    yield game

    @classmethod
    def get_recent_games(cls, username: str, limit: int = 50) -> List[Dict[str, Any]]:
        """The `limit` latest standard games, across as many months as needed."""
        games: List[Dict[str, Any]] = []
        for game in cls.iter_games(username):
            games.append(game)
            if len(games) >= limit:
                break
        return games
