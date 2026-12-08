"""In-memory game sessions (lost on restart; the frontend rebuilds a lost session).

A session = one board on the server: the ChessGame, its per-move insights, the PGN
headers and a FEN-keyed engine-analysis cache. Sessions are evicted least-recently
used first, beyond MAX_SESSIONS or after SESSION_TTL_HOURS without use, so a
long-running server does not grow without bound (each page load and each batch
game creates one).
"""
import os
import threading
import time
import uuid
from collections import OrderedDict
from typing import Any, Dict, Optional

from src.core.chess_game import ChessGame

MAX_SESSIONS = int(os.environ.get("MAX_SESSIONS", "200"))
SESSION_TTL_SECONDS = float(os.environ.get("SESSION_TTL_HOURS", "24")) * 3600


class GameManager:
    def __init__(self, max_sessions: int = MAX_SESSIONS, ttl_seconds: float = SESSION_TTL_SECONDS):
        self.max_sessions = max_sessions
        self.ttl_seconds = ttl_seconds
        # session_id -> session dict, least recently used first
        self.games: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        self._lock = threading.Lock()

    def create_game(self) -> str:
        session_id = str(uuid.uuid4())
        with self._lock:
            self.games[session_id] = {
                "game": ChessGame(),
                "move_evaluations": [],
                "headers": {},
                "score_cache": {},  # fen -> multipv analysis (see services.analysis.analyse_position_cached)
                "last_used": time.monotonic(),
            }
            self._evict()
        return session_id

    def get_session(self, session_id: str) -> Optional[Dict[str, Any]]:
        """The session (marked as just used), or None if unknown or expired."""
        with self._lock:
            session = self.games.get(session_id)
            if session is None:
                return None
            if time.monotonic() - session["last_used"] > self.ttl_seconds:
                del self.games[session_id]
                return None
            session["last_used"] = time.monotonic()
            self.games.move_to_end(session_id)
            return session

    def get_game(self, session_id: str) -> Optional[ChessGame]:
        session = self.get_session(session_id)
        return session["game"] if session else None

    def _evict(self) -> None:
        """Drop expired sessions, then the least recently used beyond the cap (lock held)."""
        now = time.monotonic()
        for sid in [sid for sid, s in self.games.items() if now - s["last_used"] > self.ttl_seconds]:
            del self.games[sid]
        while len(self.games) > self.max_sessions:
            self.games.popitem(last=False)


# Global instance
game_manager = GameManager()
