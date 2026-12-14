"""Profile sync: analyse the linked accounts' games that the profile does not have
yet and attach them to it, newest first.

`collect_new_games` reads Chess.com and Lichess (newest first) and keeps the games
whose identity (services/online.url_key) is not stored yet, or is stored without
its moves (games saved before the move store, or before the clock was read): those
are analysed again and replaced, so the history fills in pass after pass. `run_sync` analyses
them one after another on the engine pool, each one saturating it, and yields
plain event dicts that the router streams as SSE. Each game is saved as soon as
it is analysed, so a sync that stops (the Stop button, a closed page, a new sync
of the same profile) loses nothing, and the next one carries on from there.
"""
import logging
import threading
from datetime import datetime, timezone
from typing import Any, Dict, Iterator, List, Set, Tuple

from ..managers.profile_manager import profile_manager
from .analysis import parse_games
from .chesscom import ChessComService
from .importer import GameAnalysis, attach_to_profile, clean_headers, game_stats
from .lichess import LichessService
from .online import ExternalServiceError

logger = logging.getLogger(__name__)

PLATFORM_NAME = {"chesscom": "Chess.com", "lichess": "Lichess"}
# Lichess has no monthly archives: a sync reads its newest games, as many as the
# profile already has from Lichess plus `limit`, never more than this (~25 games/s).
LICHESS_SCAN_CAP = 1000


class SyncRegistry:
    """At most one sync per profile: starting a new one stops the previous one."""

    def __init__(self):
        self._lock = threading.Lock()
        self._running: Dict[str, threading.Event] = {}

    def start(self, username: str) -> threading.Event:
        """A fresh stop flag for a new sync of `username` (the previous one is stopped)."""
        with self._lock:
            previous = self._running.get(username.lower())
            if previous is not None:
                previous.set()
            stop = threading.Event()
            self._running[username.lower()] = stop
            return stop

    def finish(self, username: str, stop: threading.Event) -> None:
        with self._lock:
            if self._running.get(username.lower()) is stop:
                del self._running[username.lower()]

    def cancel(self, username: str) -> bool:
        """Ask the running sync of `username` to stop. False if none is running."""
        with self._lock:
            stop = self._running.get(username.lower())
        if stop is None:
            return False
        stop.set()
        return True


sync_registry = SyncRegistry()


def _sources(profile: Dict[str, Any], known: Set[str], limit: int) -> List[Tuple[str, str, Iterator]]:
    """(platform, account, newest-first game iterator) for each linked account."""
    sources = []
    if profile.get("chesscom_username"):
        account = profile["chesscom_username"]
        sources.append(("chesscom", account, ChessComService.iter_games(account)))
    if profile.get("lichess_username"):
        account = profile["lichess_username"]
        from_lichess = sum(1 for key in known if key.startswith("https://lichess.org/"))
        scan = min(LICHESS_SCAN_CAP, from_lichess + limit)
        sources.append(("lichess", account, LichessService.iter_games(account, max_games=scan)))
    return sources


def collect_new_games(
    profile: Dict[str, Any], known: Set[str], limit: int, stop: threading.Event,
) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Up to `limit` games of the linked accounts that are not in `known`, newest
    first across both platforms, and a message for each platform that could not
    be read (the other one is still synced)."""
    found: List[Dict[str, Any]] = []
    warnings: List[str] = []
    for platform, account, games in _sources(profile, known, limit):
        new: List[Dict[str, Any]] = []
        try:
            for game in games:
                if stop.is_set():
                    break
                if game.get("source_key") in known:
                    continue
                new.append(game)
                if len(new) >= limit:
                    break
        except ExternalServiceError as e:
            logger.warning("Sync: cannot read %s games of %s: %s", platform, account, e)
            warnings.append(f"Impossible de lire les parties {PLATFORM_NAME[platform]} de {account} pour l'instant.")
        finally:
            close = getattr(games, "close", None)
            if close:
                close()  # a generator: releases the Lichess stream when we stop early
        found.extend(new)
    found.sort(key=lambda g: g.get("end_time", 0), reverse=True)
    return found[:limit], warnings


def _label(game: Dict[str, Any]) -> str:
    return f"contre {game.get('opponent_username') or '?'}"


def run_sync(username: str, limit: int, pool, stop: threading.Event) -> Iterator[Dict[str, Any]]:
    """Sync events, in order: fetching, warning*, sync_start, then per game
    sync_progress* and game_done (or game_error), and finally done. `refresh`
    counts the games already in the profile that are analysed again for their moves."""
    profile = profile_manager.get_profile(username) or {}
    yield {"type": "fetching"}
    stored = profile_manager.known_source_keys(username)
    games, warnings = collect_new_games(profile, profile_manager.analysed_source_keys(username), limit, stop)
    for message in warnings:
        yield {"type": "warning", "message": message}
    total = len(games)
    yield {"type": "sync_start", "total": total,
           "chesscom": sum(g["source"] == "chesscom" for g in games),
           "lichess": sum(g["source"] == "lichess" for g in games),
           "refresh": sum(g.get("source_key") in stored for g in games)}

    added = refreshed = failed = 0
    for i, game in enumerate(games):
        if stop.is_set():
            break
        position = {"game_current": i + 1, "game_total": total, "label": _label(game),
                    "source": game["source"], "time_control": game.get("time_control")}
        parsed = next(iter(parse_games(game.get("pgn") or "")), None)
        try:
            if parsed is None:
                raise ValueError("no moves")
            analysis = GameAnalysis(pool, parsed)
        except ValueError as e:
            failed += 1
            yield {"type": "game_error", **position, "message": f"Partie illisible ({e})"}
            continue

        yield {"type": "sync_progress", **position, "move_current": 0, "move_total": analysis.position_total}
        for done, positions in analysis.run():
            yield {"type": "sync_progress", **position, "move_current": done, "move_total": positions}
            if stop.is_set():
                break
        if stop.is_set():
            break

        evaluations = analysis.evaluations
        stats = game_stats(evaluations)
        refresh = game.get("source_key") in stored
        ok = attach_to_profile(username, analysis.game, evaluations, clean_headers(parsed), stats)
        if not ok:
            failed += 1
        elif refresh:
            refreshed += 1
        else:
            added += 1
        mine = stats["white_stats"] if game["user_color"] == "white" else stats["black_stats"]
        yield {"type": "game_done", **position, "stored": ok, "refreshed": ok and refresh,
               "accuracy": mine.get("accuracy"), "result": game.get("user_result")}

    cancelled = stop.is_set()
    if not cancelled:
        profile_manager.update_profile(username, {"last_synced_at": datetime.now(timezone.utc).isoformat()})
    yield {"type": "done", "added": added, "refreshed": refreshed, "failed": failed, "total": total,
           "cancelled": cancelled}
