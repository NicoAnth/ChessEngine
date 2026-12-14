"""Local profiles, one JSON file each in user_profiles/web/<slug>.json.

A profile stores the games analysed while it was active (stats, time summary and
PGN) and the Chess.com / Lichess accounts linked to it. The analysis of every move
of those games lives next to it in SQLite (user_profiles/web/<slug>.sqlite, see
`ProfileManager.moves` and managers/move_store.py). Which side the owner played is
decided from the player names against every identity of the profile (its own name
and the linked accounts), at read time, so linking an account later re-attributes
the games already stored. Files written by older code keep their extra keys.
"""
import functools
import hashlib
import json
import logging
import os
import re
import tempfile
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any, List, Optional, Set
import uuid

from ..config import PROFILE_DIR
from ..schemas import GameRecord, StoredProfile
from ..services.online import url_key
from .move_store import MoveStore


logger = logging.getLogger(__name__)

# Heavy per-game fields kept on disk for later use but left out of the API history.
_HISTORY_HIDDEN = ("pgn", "white_stats", "black_stats", "white_phases", "black_phases", "white_time", "black_time")


def _now_iso() -> str:
    """Current UTC time as ISO-8601 (timezone-aware; utcnow() is deprecated)."""
    return datetime.now(timezone.utc).isoformat()


def game_key(headers: Dict[str, str], move_evaluations: List[Dict[str, Any]]) -> str:
    """Stable identity of a game, so re-importing it updates instead of duplicating.

    A per-game URL when the PGN carries one (Chess.com [Link], Lichess [Site]),
    else a hash of the identifying headers + the move sequence.
    """
    url = url_key(headers)
    if url:
        return url
    ident = "|".join(headers.get(k, "") for k in ("White", "Black", "Date", "UTCDate", "UTCTime", "Round", "Result"))
    moves = " ".join(ev.get("uci", "") for ev in move_evaluations)
    return "sha1:" + hashlib.sha1(f"{ident}|{moves}".encode("utf-8")).hexdigest()


def played_at(headers: Dict[str, str]) -> Optional[str]:
    """When the game was played, as ISO-8601 (UTC when the PGN says so), or None."""
    date = (headers.get("UTCDate") or headers.get("Date") or "").replace(".", "-")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        return None
    time = headers.get("UTCTime") if headers.get("UTCDate") else None
    if time and re.fullmatch(r"\d{2}:\d{2}:\d{2}", time):
        return f"{date}T{time}Z"
    return date


def format_time_control(tc_raw: Optional[str]) -> str:
    """A PGN TimeControl as players say it: '5 min', '3+2', '30s', 'Correspondance'."""
    if not tc_raw or tc_raw in ("?", "-", "Unknown"):
        return "Inconnu"
    if "/" in tc_raw:  # Chess.com daily games: "1/<seconds per move>"
        return "Correspondance"
    try:
        parts = tc_raw.split("+")
        seconds = int(parts[0])
        increment = int(parts[1]) if len(parts) > 1 else 0
    except ValueError:
        return tc_raw
    minutes = seconds // 60
    if increment > 0:
        return f"{minutes}+{increment}"
    if minutes == 0:
        return f"{seconds}s"
    return f"{minutes} min"


def identities(profile: Dict[str, Any]) -> Set[str]:
    """Every name the profile owner plays under, lower-cased."""
    names = (profile.get("username"), profile.get("chesscom_username"), profile.get("lichess_username"))
    return {n.strip().lower() for n in names if n and n.strip()}


def user_side(white: Optional[str], black: Optional[str], names: Set[str]) -> str:
    """'White', 'Black' or 'Unknown' (neither player is the profile owner)."""
    if (white or "").strip().lower() in names:
        return "White"
    if (black or "").strip().lower() in names:
        return "Black"
    return "Unknown"


def user_view(record: Dict[str, Any], names: Set[str]) -> Dict[str, Any]:
    """A stored game from the profile owner's point of view: side, accuracy,
    result ('win' / 'loss' / 'draw' / None) and ratings. The accuracy comes from
    the side's full stats when stored; older records only kept the owner's
    accuracy, valid if the side found then is the same."""
    side = user_side(record.get("white"), record.get("black"), names)
    if side == "Unknown":
        return {"user_side": side, "user_accuracy": None, "user_result": None,
                "user_elo": None, "opponent": None, "opponent_elo": None}
    colour = side.lower()
    side_stats = record.get(f"{colour}_stats") or {}
    accuracy = side_stats.get("accuracy")
    if accuracy is None and record.get("user_side") == side:
        accuracy = record.get("user_accuracy")
    result = {"1-0": "White", "0-1": "Black"}.get(record.get("result") or "")
    user_result = None
    if result:
        user_result = "win" if result == side else "loss"
    elif record.get("result") == "1/2-1/2":
        user_result = "draw"
    opponent = "black" if colour == "white" else "white"
    return {
        "user_side": side,
        "user_accuracy": accuracy,
        "user_result": user_result,
        "user_elo": record.get(f"{colour}_elo"),
        "opponent": record.get(opponent),
        "opponent_elo": record.get(f"{opponent}_elo"),
    }


def _same_legacy_game(stored: Dict[str, Any], record: Dict[str, Any]) -> bool:
    """Games saved before source_key existed: match on the fields they do have."""
    fields = ("white", "black", "date", "result", "moves", "site")
    return (
        not stored.get("source_key")
        and stored.get("white") is not None
        and all(stored.get(f) == record.get(f) for f in fields)
    )


def _locked(method):
    """Serialise a read-modify-write on the profile files (FastAPI runs sync
    endpoints and SSE generators on several threads at once)."""
    @functools.wraps(method)
    def wrapper(self, *args, **kwargs):
        with self._lock:
            return method(self, *args, **kwargs)
    return wrapper


class ProfileManager:
    def __init__(self, directory: Path = PROFILE_DIR):
        self.directory = directory
        self.directory.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        # Every move of the stored games, one SQLite file per profile.
        self.moves = MoveStore(lambda username: self._path_for(username).with_suffix(".sqlite"))

    def _slugify(self, username: str) -> str:
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", username.strip().lower())
        slug = re.sub(r"_+", "_", slug).strip("_")
        return slug or "user"

    def _path_for(self, username: str) -> Path:
        return self.directory / f"{self._slugify(username)}.json"

    def _load_raw(self, username: str) -> Optional[Dict[str, Any]]:
        path = self._path_for(username)
        if not path.exists():
            return None
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)

    def _save_raw(self, username: str, data: Dict[str, Any]) -> None:
        """Atomic write: a temp file in the same folder, then os.replace, so a crash
        mid-write never leaves a truncated (unreadable) profile behind."""
        path = self._path_for(username)
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.stem}.", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp, path)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise

    @_locked
    def delete_profile(self, username: str) -> bool:
        """Delete the profile, its moves and its training cards."""
        path = self._path_for(username)
        if path.exists():
            path.unlink()
            self.moves.delete(username)
            return True
        return False

    @_locked  # readers too: on Windows os.replace fails while a file is open for reading
    def list_profiles(self) -> List[Dict[str, Any]]:
        profiles: List[Dict[str, Any]] = []
        for file in sorted(self.directory.glob("*.json")):
            try:
                with file.open("r", encoding="utf-8") as f:
                    raw = json.load(f)
                profiles.append({
                    "username": raw.get("username", file.stem),
                    "chesscom_username": raw.get("chesscom_username"),
                    "lichess_username": raw.get("lichess_username"),
                    "created_at": raw.get("created_at"),
                    "updated_at": raw.get("updated_at"),
                    "total_games": len(raw.get("games", [])),
                })
            except Exception as e:
                logger.warning("Skipping unreadable profile file %s: %s", file.name, e)
                continue
        return profiles

    @_locked
    def create_profile(self, username: str) -> Dict[str, Any]:
        username = (username or "").strip()
        if not username:
            raise ValueError("Username is required")

        existing = self._load_raw(username)
        if existing:
            return {
                "username": existing.get("username", username),
                "created_at": existing.get("created_at"),
                "updated_at": existing.get("updated_at"),
                "total_games": len(existing.get("games", [])),
            }

        now = _now_iso()
        raw = StoredProfile(
            username=username, created_at=now, updated_at=now
        ).model_dump(mode="json")
        self._save_raw(username, raw)
        return {
            "username": username,
            "created_at": now,
            "updated_at": now,
            "total_games": 0,
        }

    @_locked
    def get_profile(self, username: str) -> Optional[Dict[str, Any]]:
        """The profile's own fields (name, linked accounts, dates), without its games."""
        profile = self._load_raw(username)
        if not profile:
            return None
        return {
            "username": profile.get("username"),
            "chesscom_username": profile.get("chesscom_username"),
            "lichess_username": profile.get("lichess_username"),
            "created_at": profile.get("created_at"),
            "updated_at": profile.get("updated_at"),
            "last_synced_at": profile.get("last_synced_at"),
            "total_games": len(profile.get("games", [])),
        }

    @_locked
    def load_profile(self, username: str) -> Optional[Dict[str, Any]]:
        """The whole stored profile (games included), as read from disk."""
        return self._load_raw(username)

    @_locked
    def known_source_keys(self, username: str) -> Set[str]:
        """source_key of every game already stored in the profile."""
        profile = self._load_raw(username) or {}
        return {g["source_key"] for g in profile.get("games", []) if g.get("source_key")}

    def analysed_source_keys(self, username: str) -> Set[str]:
        """source_key of the stored games whose every move is stored too. The sync
        analyses the others again, so games stored before the move store fill in."""
        return self.known_source_keys(username) & self.moves.analysed_keys(username)

    @_locked
    def update_profile(self, username: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        profile = self._load_raw(username)
        if not profile:
            return None

        # Apply updates
        for k, v in updates.items():
            if k not in ["games", "username", "created_at"]: # Protect core fields
                profile[k] = v

        profile["updated_at"] = _now_iso()
        self._save_raw(username, profile)
        return profile

    @_locked
    def add_imported_game(
        self,
        username: str,
        headers: Dict[str, str],
        move_evaluations: List[Dict[str, Any]],
        white_stats: Dict[str, Any],
        black_stats: Dict[str, Any],
        difficulty: Dict[str, Any],
        phase_stats: Optional[Dict[str, Any]] = None,
        pgn: Optional[str] = None,
        time_stats: Optional[Dict[str, Any]] = None,
    ) -> bool:
        """Store an analysed game in the profile. A game already stored (same
        game_key) is replaced in place, keeping its id. `phase_stats` holds the
        per-phase stats of each side ({"white": …, "black": …}), `time_stats` the
        clock summary of each side (services/clock.time_summary). Returns True if
        the game was new."""
        profile = self._load_raw(username)
        if not profile:
            profile = {
                "username": username,
                "created_at": _now_iso(),
                "updated_at": _now_iso(),
                "games": [],
            }

        side = user_side(headers.get("White"), headers.get("Black"), identities(profile))
        user_stats = {"White": white_stats, "Black": black_stats}.get(side) or {}

        final_opening = None
        for ev in move_evaluations:
            op = ev.get("opening")
            if op:
                final_opening = op

        phases = phase_stats or {}
        times = time_stats or {}
        game_record = GameRecord(
            id=str(uuid.uuid4()),
            source_key=game_key(headers, move_evaluations),
            imported_at=_now_iso(),
            played_at=played_at(headers),
            event=headers.get("Event"),
            site=headers.get("Site"),
            date=headers.get("Date") or headers.get("UTCDate"),
            round=headers.get("Round"),
            result=headers.get("Result"),
            time_control=headers.get("TimeControl"),
            eco=headers.get("ECO") or (final_opening or {}).get("eco"),
            opening_name=(final_opening or {}).get("name"),
            white=headers.get("White"),
            black=headers.get("Black"),
            white_elo=headers.get("WhiteElo"),
            black_elo=headers.get("BlackElo"),
            moves=len(move_evaluations),
            user_side=side,
            user_accuracy=user_stats.get("accuracy"),
            user_precision=user_stats.get("precision"),
            user_best_move_percentage=user_stats.get("best_move_percentage"),
            user_total_moves=user_stats.get("total_moves"),
            difficulty=difficulty,
            white_stats=white_stats or None,
            black_stats=black_stats or None,
            white_phases=phases.get("white"),
            black_phases=phases.get("black"),
            white_time=times.get("white"),
            black_time=times.get("black"),
            pgn=pgn,
        ).model_dump(mode="json")

        games = profile.setdefault("games", [])
        is_new = True
        for i, stored in enumerate(games):
            if stored.get("source_key") == game_record["source_key"] or _same_legacy_game(stored, game_record):
                game_record["id"] = stored.get("id", game_record["id"])
                games[i] = game_record
                is_new = False
                break
        if is_new:
            games.append(game_record)
        profile["updated_at"] = _now_iso()
        self._save_raw(username, profile)
        return is_new

    format_time_control = staticmethod(format_time_control)

    @_locked
    def get_profile_with_stats(self, username: str) -> Optional[Dict[str, Any]]:
        profile = self._load_raw(username)
        if not profile:
            return None

        games = profile.get("games", [])
        names = identities(profile)
        views = [(g, user_view(g, names)) for g in games]
        with_moves = self.moves.analysed_keys(username)

        def _avg(values: List[float]) -> float:
            return round(sum(values) / len(values), 1) if values else 0.0

        # The owner's analysed games: a known side and an accuracy for it. This is
        # the summary of the page header; the full statistics are services/profile_stats.py.
        mine = [(g, v) for g, v in views if v["user_accuracy"] is not None]
        white_acc = [float(v["user_accuracy"]) for _, v in mine if v["user_side"] == "White"]
        black_acc = [float(v["user_accuracy"]) for _, v in mine if v["user_side"] == "Black"]

        # Newest game first: when it was played, else when it was imported.
        history = []
        for g, v in sorted(views, key=lambda gv: (gv[0].get("played_at") or (gv[0].get("date") or "").replace(".", "-"),
                                                  gv[0].get("imported_at") or ""), reverse=True):
            entry = {k: val for k, val in g.items() if k not in _HISTORY_HIDDEN}
            entry.update(v)
            entry["time_control"] = format_time_control(g.get("time_control"))
            entry["has_moves"] = bool(g.get("source_key")) and g["source_key"] in with_moves
            history.append(entry)

        return {
            "profile": {
                "username": profile.get("username"),
                "chesscom_username": profile.get("chesscom_username"),
                "lichess_username": profile.get("lichess_username"),
                "created_at": profile.get("created_at"),
                "updated_at": profile.get("updated_at"),
                "last_synced_at": profile.get("last_synced_at"),
                "total_games": len(games),
            },
            "stats": {
                "analysed_games": len(mine),
                "overall_accuracy": _avg(white_acc + black_acc),
                "accuracy_white": _avg(white_acc),
                "accuracy_black": _avg(black_acc),
                "games_as_white": len(white_acc),
                "games_as_black": len(black_acc),
            },
            "history": history,
        }

profile_manager = ProfileManager()
