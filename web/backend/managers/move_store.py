"""Per-move analysis of a profile's games and its training cards, in SQLite.

One database per profile, next to its JSON file (user_profiles/web/<slug>.sqlite,
see ProfileManager.moves). The JSON keeps one record per game (stats, PGN); this
store keeps every move of the analysed games: the position before it, its full
insight (classification, scores, engine lines, refutation, clock) and its phase,
so the app can reopen a game without analysing it again and find « all my
blunders » with a query. A game is identified by its source_key (see
profile_manager.game_key); storing it again replaces its moves.

Tables: `games` (headers, initial position), `moves` (one row per ply), `cards`
(the training state of the owner's errors, see services/training.py) and
`reviews` (every training review, to measure progress). Each call
opens its own connection, so the store can be used from any thread.
"""
import json
import sqlite3
import threading
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, Iterator, List, Optional, Set

import chess

from src.analysis.player_stats import phase_of_moves

SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
    source_key   TEXT PRIMARY KEY,
    white        TEXT,
    black        TEXT,
    result       TEXT,
    played_at    TEXT,
    time_control TEXT,
    opening      TEXT,
    headers      TEXT NOT NULL,   -- JSON object of the PGN headers
    initial_fen  TEXT NOT NULL,
    stored_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS moves (
    source_key     TEXT NOT NULL REFERENCES games(source_key) ON DELETE CASCADE,
    ply            INTEGER NOT NULL,  -- 1 = first move of the game
    side           TEXT NOT NULL,     -- 'White' | 'Black'
    move_num       INTEGER NOT NULL,
    uci            TEXT NOT NULL,
    san            TEXT NOT NULL,
    fen            TEXT NOT NULL,     -- position before the move
    classification TEXT NOT NULL,
    phase          TEXT NOT NULL,     -- 'opening' | 'middlegame' | 'endgame'
    insight        TEXT NOT NULL,     -- JSON: the full MoveInsight
    PRIMARY KEY (source_key, ply)
);
CREATE INDEX IF NOT EXISTS moves_by_classification ON moves (classification);
CREATE TABLE IF NOT EXISTS cards (
    source_key   TEXT NOT NULL,
    ply          INTEGER NOT NULL,
    created_at   TEXT NOT NULL,
    fsrs         TEXT,              -- fsrs.Card.to_dict() as JSON; NULL until the first review
    due          TEXT,              -- ISO-8601 UTC; NULL for a new card
    reviews      INTEGER NOT NULL DEFAULT 0,
    lapses       INTEGER NOT NULL DEFAULT 0,
    first_review TEXT,
    last_review  TEXT,
    last_rating  TEXT,
    retired      INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (source_key, ply)
);
CREATE TABLE IF NOT EXISTS reviews (
    source_key  TEXT NOT NULL,
    ply         INTEGER NOT NULL,
    reviewed_at TEXT NOT NULL,   -- ISO-8601 UTC
    rating      TEXT NOT NULL    -- 'again' | 'hard' | 'good' | 'easy'
);
"""

CARD_FIELDS = ("fsrs", "due", "reviews", "lapses", "first_review", "last_review", "last_rating", "retired")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def move_rows(source_key: str, initial_fen: str, evaluations: List[Dict[str, Any]]) -> List[tuple]:
    """The `moves` rows of a game: each insight with the position before it and its
    phase (decided per side, like the phase statistics)."""
    phases: Dict[int, str] = {}
    for side in ("White", "Black"):
        mine = [ev for ev in evaluations if ev.get("side") == side]
        for ev, phase in zip(mine, phase_of_moves(mine)):
            phases[id(ev)] = phase
    board = chess.Board(initial_fen)
    rows = []
    for ply, ev in enumerate(evaluations, start=1):
        fen = board.fen()
        rows.append((source_key, ply, ev.get("side"), ev.get("move_num"), ev.get("uci"), ev.get("san"), fen,
                     ev.get("classification"), phases.get(id(ev), "middlegame"),
                     json.dumps(ev, ensure_ascii=False)))
        board.push(chess.Move.from_uci(ev["uci"]))
    return rows


class MoveStore:
    def __init__(self, path_for: Callable[[str], Path]):
        """`path_for(username)` gives the profile's database file."""
        self._path_for = path_for
        self._lock = threading.RLock()

    @contextmanager
    def _connect(self, username: str) -> Iterator[sqlite3.Connection]:
        """A connection to the profile's database (created on first use), committed
        on success, rolled back on error, always closed."""
        path = self._path_for(username)
        path.parent.mkdir(parents=True, exist_ok=True)
        with self._lock, closing(sqlite3.connect(str(path), timeout=30)) as conn:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            conn.executescript(SCHEMA)
            with conn:
                yield conn

    def exists(self, username: str) -> bool:
        return self._path_for(username).exists()

    def delete(self, username: str) -> None:
        """Remove the profile's database (with its journal, if any)."""
        with self._lock:
            path = self._path_for(username)
            for file in (path, path.with_name(path.name + "-journal")):
                if file.exists():
                    file.unlink()

    # ── Games and moves ──

    def save_game(self, username: str, source_key: str, headers: Dict[str, str], initial_fen: str,
                  evaluations: List[Dict[str, Any]], played_at: Optional[str] = None,
                  opening: Optional[str] = None) -> None:
        """Store (or replace) a game's moves. The training cards of the game stay:
        the analysis is deterministic, so their plies still point at the same moves."""
        rows = move_rows(source_key, initial_fen, evaluations)
        with self._connect(username) as conn:
            conn.execute("DELETE FROM moves WHERE source_key = ?", (source_key,))
            conn.execute(
                "INSERT OR REPLACE INTO games (source_key, white, black, result, played_at, time_control,"
                " opening, headers, initial_fen, stored_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (source_key, headers.get("White"), headers.get("Black"), headers.get("Result"), played_at,
                 headers.get("TimeControl"), opening, json.dumps(headers, ensure_ascii=False),
                 initial_fen, _now_iso()))
            conn.executemany("INSERT INTO moves VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)

    def analysed_keys(self, username: str) -> Set[str]:
        """source_key of every game whose moves are stored."""
        if not self.exists(username):
            return set()
        with self._connect(username) as conn:
            return {r[0] for r in conn.execute("SELECT DISTINCT source_key FROM moves")}

    def load_game(self, username: str, source_key: str) -> Optional[Dict[str, Any]]:
        """{'headers', 'initial_fen', 'moves': [insight, …]} of a stored game, or None."""
        if not self.exists(username):
            return None
        with self._connect(username) as conn:
            game = conn.execute("SELECT headers, initial_fen FROM games WHERE source_key = ?", (source_key,)).fetchone()
            if game is None:
                return None
            moves = conn.execute("SELECT insight FROM moves WHERE source_key = ? ORDER BY ply", (source_key,))
            return {"headers": json.loads(game["headers"]), "initial_fen": game["initial_fen"],
                    "moves": [json.loads(r["insight"]) for r in moves]}

    def games(self, username: str) -> List[Dict[str, Any]]:
        """Every stored game: source_key, white, black, played_at, time_control."""
        if not self.exists(username):
            return []
        with self._connect(username) as conn:
            return [dict(r) for r in conn.execute(
                "SELECT source_key, white, black, result, played_at, time_control, opening FROM games")]

    # ── Training cards ──

    def add_cards(self, username: str, sides: Dict[str, str], classifications: Iterable[str]) -> int:
        """Create a card for every move of side `sides[source_key]` whose classification
        is in `classifications` and that has none yet. Returns the number created."""
        labels = list(classifications)
        if not sides or not labels:
            return 0
        marks = ",".join("?" * len(labels))
        now = _now_iso()
        created = 0
        with self._connect(username) as conn:
            for source_key, side in sides.items():
                cursor = conn.execute(
                    f"INSERT OR IGNORE INTO cards (source_key, ply, created_at) SELECT source_key, ply, ?"
                    f" FROM moves WHERE source_key = ? AND side = ? AND classification IN ({marks})",
                    (now, source_key, side, *labels))
                created += cursor.rowcount
        return created

    def cards(self, username: str, classifications: Iterable[str]) -> List[Dict[str, Any]]:
        """Every card whose move is still one of `classifications`, with the move
        (insight, position, phase), the previous move's classification and its game."""
        labels = list(classifications)
        if not labels or not self.exists(username):
            return []
        marks = ",".join("?" * len(labels))
        with self._connect(username) as conn:
            rows = conn.execute(
                "SELECT c.*, m.side, m.fen, m.phase, m.insight, p.classification AS previous_classification,"
                " p.uci AS previous_uci,"
                " g.white, g.black, g.result, g.played_at, g.time_control, g.opening"
                " FROM cards c"
                " JOIN moves m ON m.source_key = c.source_key AND m.ply = c.ply"
                " JOIN games g ON g.source_key = c.source_key"
                " LEFT JOIN moves p ON p.source_key = c.source_key AND p.ply = c.ply - 1"
                f" WHERE m.classification IN ({marks})", labels)
            return [{**dict(r), "insight": json.loads(r["insight"])} for r in rows]

    def card(self, username: str, source_key: str, ply: int) -> Optional[Dict[str, Any]]:
        """The scheduling state of one card (no move data), or None."""
        if not self.exists(username):
            return None
        with self._connect(username) as conn:
            row = conn.execute("SELECT * FROM cards WHERE source_key = ? AND ply = ?", (source_key, ply)).fetchone()
            return dict(row) if row else None

    def log_review(self, username: str, source_key: str, ply: int, reviewed_at: str, rating: str) -> None:
        with self._connect(username) as conn:
            conn.execute("INSERT INTO reviews VALUES (?, ?, ?, ?)", (source_key, ply, reviewed_at, rating))

    def review_log(self, username: str) -> List[Dict[str, Any]]:
        """Every review, oldest first: source_key, ply, reviewed_at, rating."""
        if not self.exists(username):
            return []
        with self._connect(username) as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM reviews ORDER BY reviewed_at")]

    def game_moves(self, username: str) -> Dict[str, List[Dict[str, Any]]]:
        """Every stored game's move insights, in order, by source_key."""
        if not self.exists(username):
            return {}
        games: Dict[str, List[Dict[str, Any]]] = {}
        with self._connect(username) as conn:
            for row in conn.execute("SELECT source_key, insight FROM moves ORDER BY source_key, ply"):
                games.setdefault(row["source_key"], []).append(json.loads(row["insight"]))
        return games

    def update_card(self, username: str, source_key: str, ply: int, fields: Dict[str, Any]) -> None:
        unknown = set(fields) - set(CARD_FIELDS)
        if unknown:
            raise ValueError(f"Unknown card fields: {sorted(unknown)}")
        assignments = ", ".join(f"{name} = ?" for name in fields)
        with self._connect(username) as conn:
            conn.execute(f"UPDATE cards SET {assignments} WHERE source_key = ? AND ply = ?",
                         (*fields.values(), source_key, ply))
