"""Lichess API: check an account and read its finished games, newest first.

The game export streams NDJSON (about 25 games per second without a token), so
`iter_games` yields games as they arrive and the caller can stop early. The PGN
is the one Lichess writes itself (`pgnInJson`), with every header: its [Site]
gives the same identity as a PGN file downloaded from Lichess. It carries the clock
after each move ([%clk], `clocks=true`), read by services/clock.py.
Only standard games that were actually played are kept.
"""
import json
import logging
from typing import Any, Dict, Iterator, List, Optional

import requests

from .online import ExternalServiceError, pgn_headers, url_key

logger = logging.getLogger(__name__)

BASE_URL = "https://lichess.org/api"
HEADERS = {"User-Agent": "Caissa/1.0 (local chess analysis app)"}
# Connect timeout, then the longest wait between two streamed games.
TIMEOUT = (10, 30)
# Statuses of games that never really started: nothing to analyse.
_NOT_PLAYED = {"created", "started", "aborted", "noStart", "unknownFinish"}


def _speed_time_control(game: Dict[str, Any]) -> str:
    clock = game.get("clock") or {}
    initial, increment = int(clock.get("initial") or 0), int(clock.get("increment") or 0)
    if initial or increment:
        return f"{initial}+{increment}"
    days = game.get("daysPerTurn")
    return f"1/{int(days) * 86400}" if days else (game.get("speed") or "?")


def to_external_game(game: Dict[str, Any], username: str) -> Optional[Dict[str, Any]]:
    """An exported game as an ExternalGame dict, or None if it is not a played
    standard game of `username`."""
    pgn = game.get("pgn") or ""
    if game.get("variant", "standard") != "standard" or game.get("status") in _NOT_PLAYED or not pgn:
        return None
    players = game.get("players") or {}
    me = username.lower()

    def is_me(side: Dict[str, Any]) -> bool:
        user = side.get("user") or {}
        return me in ((user.get("id") or "").lower(), (user.get("name") or "").lower())

    if is_me(players.get("white") or {}):
        color, mine, opponent = "white", players.get("white") or {}, players.get("black") or {}
    elif is_me(players.get("black") or {}):
        color, mine, opponent = "black", players.get("black") or {}, players.get("white") or {}
    else:
        return None

    winner = game.get("winner")
    result = "draw" if not winner else ("win" if winner == color else "loss")
    opponent_user = opponent.get("user") or {}
    opponent_name = opponent_user.get("name") or (
        f"Stockfish niveau {opponent['aiLevel']}" if opponent.get("aiLevel") else "Anonyme")
    return {
        "uuid": game.get("id", ""),
        "source": "lichess",
        "source_key": url_key(pgn_headers(pgn)),
        "url": f"https://lichess.org/{game.get('id', '')}",
        "pgn": pgn,
        "time_control": _speed_time_control(game),
        "time_class": game.get("speed"),
        "end_time": int(game.get("lastMoveAt") or game.get("createdAt") or 0) // 1000,
        "rated": bool(game.get("rated", False)),
        "fen": None,
        "user_color": color,
        "user_result": result,
        "user_rating": mine.get("rating"),
        "opponent_username": opponent_name,
        "opponent_rating": opponent.get("rating"),
    }


class LichessService:
    @staticmethod
    def validate_user(username: str) -> bool:
        """True if the Lichess account exists."""
        try:
            response = requests.get(f"{BASE_URL}/user/{username}", headers=HEADERS, timeout=5)
            return response.status_code == 200
        except requests.RequestException as e:
            logger.warning("Error checking Lichess user: %s", e)
            return False

    @staticmethod
    def iter_games(username: str, max_games: int) -> Iterator[Dict[str, Any]]:
        """The account's `max_games` latest finished games, newest first, keeping
        the played standard ones (ExternalGame dicts). Raises ExternalServiceError
        if the export cannot be read."""
        params = {"max": max_games, "pgnInJson": "true", "moves": "true", "tags": "true",
                  "opening": "true", "clocks": "true", "evals": "false"}
        try:
            response = requests.get(f"{BASE_URL}/games/user/{username}", params=params, stream=True,
                                    headers={**HEADERS, "Accept": "application/x-ndjson"}, timeout=TIMEOUT)
        except requests.RequestException as e:
            raise ExternalServiceError(f"Lichess unreachable: {e}") from e
        with response:
            if response.status_code != 200:
                raise ExternalServiceError(f"Lichess answered HTTP {response.status_code}")
            try:
                for line in response.iter_lines():
                    if not line:
                        continue
                    try:
                        game = to_external_game(json.loads(line), username)
                    except (ValueError, TypeError, KeyError) as e:
                        logger.warning("Skipping an unreadable Lichess game: %s", e)
                        continue
                    if game:
                        yield game
            except requests.RequestException as e:
                raise ExternalServiceError(f"Lichess stream interrupted: {e}") from e

    @classmethod
    def get_recent_games(cls, username: str, limit: int = 50) -> List[Dict[str, Any]]:
        """The `limit` latest played standard games."""
        return list(cls.iter_games(username, max_games=limit))[:limit]
