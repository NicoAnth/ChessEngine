"""Synchro d'un profil avec ses comptes Chess.com / Lichess, et attribution du camp.

Sans réseau : les services en ligne sont remplacés par des listes de parties. Le
test de bout en bout (vraie analyse) est ignoré sans Stockfish.
"""
import json
import threading

import pytest
from fastapi.testclient import TestClient

from web.backend.main import app
from web.backend.managers import profile_manager as pm
from web.backend.managers.engine_manager import EngineManager
from web.backend.managers.profile_manager import ProfileManager, format_time_control, played_at, user_view
from web.backend.services import chesscom, lichess, profile_sync
from web.backend.services.online import ExternalServiceError, pgn_headers, url_key


# ── Identité d'une partie ──

def test_url_key_reads_the_pgn_headers():
    assert url_key({"Link": "https://www.chess.com/game/live/abc"}) == "https://www.chess.com/game/live/abc"
    # Lichess: /<id>, /game/<id> and a player's view (/<id><4 chars>) are the same game.
    for site in ("https://lichess.org/M9zowneG", "https://lichess.org/game/M9zowneG", "https://lichess.org/M9zowneGabcd"):
        assert url_key({"Site": site}) == "https://lichess.org/M9zowneG"
    assert url_key({"Site": "Chess.com"}) is None
    assert pgn_headers('[Site "x"]\n[White "a b"]\n\n1. e4 *') == {"Site": "x", "White": "a b"}


# ── Chess.com ──

def _chesscom_raw(**over):
    raw = {
        "url": "https://www.chess.com/game/live/1", "uuid": "u1", "rules": "chess",
        "pgn": '[Link "https://www.chess.com/game/live/u1"]\n\n1. e4 *',
        "time_control": "180+2", "time_class": "blitz", "end_time": 100, "rated": True,
        "white": {"username": "Me_Here", "rating": 1500, "result": "win"},
        "black": {"username": "them", "rating": 1450, "result": "resigned"},
    }
    raw.update(over)
    return raw


def test_chesscom_game_from_the_players_point_of_view():
    g = chesscom.to_external_game(_chesscom_raw(), "me_here")
    assert (g["user_color"], g["user_result"], g["opponent_username"]) == ("white", "win", "them")
    assert g["source_key"] == "https://www.chess.com/game/live/u1"
    assert chesscom.to_external_game(_chesscom_raw(rules="chess960"), "me_here") is None
    assert chesscom.to_external_game(_chesscom_raw(), "someone_else") is None
    assert chesscom.map_result("agreed") == "draw" and chesscom.map_result("timeout") == "loss"


def test_chesscom_walks_back_through_monthly_archives(monkeypatch):
    months = {
        "A": {"archives": ["m1", "m2"]},
        "m2": {"games": [_chesscom_raw(uuid="new", end_time=200)]},
        "m1": {"games": [_chesscom_raw(uuid="old1", end_time=50), _chesscom_raw(uuid="old2", end_time=60)]},
    }
    monkeypatch.setattr(chesscom, "_get_json", lambda url: months["A" if url.endswith("/archives") else url])
    games = chesscom.ChessComService.get_recent_games("me_here", limit=2)
    assert [g["uuid"] for g in games] == ["new", "old2"]  # newest first, across months


# ── Lichess ──

def _lichess_raw(**over):
    raw = {
        "id": "abcd1234", "variant": "standard", "status": "mate", "winner": "black", "rated": True,
        "speed": "bullet", "lastMoveAt": 5_000, "clock": {"initial": 60, "increment": 0},
        "players": {"white": {"user": {"id": "opp", "name": "Opp"}, "rating": 1900},
                    "black": {"user": {"id": "mewish", "name": "MeWish"}, "rating": 1910}},
        "pgn": '[Site "https://lichess.org/game/abcd1234"]\n\n1. e4 *',
    }
    raw.update(over)
    return raw


def test_lichess_game_from_the_players_point_of_view():
    g = lichess.to_external_game(_lichess_raw(), "MeWish")
    assert (g["user_color"], g["user_result"], g["time_control"], g["end_time"]) == ("black", "win", "60+0", 5)
    assert g["source_key"] == "https://lichess.org/abcd1234"
    assert lichess.to_external_game(_lichess_raw(winner=None, status="draw"), "mewish")["user_result"] == "draw"
    assert lichess.to_external_game(_lichess_raw(status="aborted"), "mewish") is None
    assert lichess.to_external_game(_lichess_raw(variant="chess960"), "mewish") is None


# ── Profil : camp du joueur, stats, historique ──

def _add(manager, white, black, site, accuracy=(80.0, 70.0), **headers):
    headers = {"White": white, "Black": black, "Site": site, "Result": "1-0", **headers}
    manager.add_imported_game("Local", headers, [{"side": "White"}],
                              {"accuracy": accuracy[0]}, {"accuracy": accuracy[1]}, {})


def test_linked_accounts_decide_the_owners_side(tmp_path):
    manager = ProfileManager(directory=tmp_path)
    manager.create_profile("Local")
    manager.update_profile("Local", {"chesscom_username": "cc_me"})
    _add(manager, "CC_Me", "x", "https://lichess.org/aaaaaaaa", UTCDate="2026.12.01", UTCTime="10:00:00")
    # Played on Lichess before that account was linked: re-attributed once it is.
    _add(manager, "y", "Li_Me", "https://lichess.org/bbbbbbbb", UTCDate="2026.12.02", UTCTime="09:00:00")
    stats = manager.get_profile_with_stats("Local")["stats"]
    assert (stats["analysed_games"], stats["games_as_white"], stats["games_as_black"]) == (1, 1, 0)

    manager.update_profile("Local", {"lichess_username": "li_me"})
    details = manager.get_profile_with_stats("Local")
    stats = details["stats"]
    assert (stats["analysed_games"], stats["games_as_white"], stats["games_as_black"]) == (2, 1, 1)
    assert stats["accuracy_black"] == 70.0
    newest = details["history"][0]
    assert (newest["black"], newest["user_side"], newest["user_result"]) == ("Li_Me", "Black", "loss")
    assert "pgn" not in newest and "white_stats" not in newest  # kept on disk, not sent


def test_old_records_without_side_stats_keep_their_accuracy():
    legacy = {"white": "bob", "black": "x", "user_side": "White", "user_accuracy": 81.0, "result": "1/2-1/2"}
    view = user_view(legacy, {"bob"})
    assert (view["user_side"], view["user_accuracy"], view["user_result"]) == ("White", 81.0, "draw")
    # Side unknown when saved and no per-side stats: nothing to count.
    assert user_view({**legacy, "user_side": "Unknown", "user_accuracy": None}, {"bob"})["user_accuracy"] is None


def test_time_controls_and_dates():
    assert format_time_control("1/86400") == "Correspondance"
    assert (format_time_control("180+2"), format_time_control("300"), format_time_control("15")) == ("3+2", "5 min", "15s")
    assert played_at({"UTCDate": "2026.12.14", "UTCTime": "12:56:37"}) == "2026-12-14T12:56:37Z"
    assert played_at({"Date": "2026.12.14"}) == "2026-12-14"
    assert played_at({"Date": "????.??.??"}) is None


# ── Collecte des nouvelles parties ──

def _online(source, key, end_time):
    return {"source": source, "source_key": key, "end_time": end_time, "pgn": "", "user_color": "white"}


def test_collect_skips_known_games_and_merges_platforms(monkeypatch):
    cc = [_online("chesscom", "c3", 30), _online("chesscom", "c2", 20), _online("chesscom", "c1", 10)]
    li = [_online("lichess", "l2", 25), _online("lichess", "l1", 5)]
    monkeypatch.setattr(profile_sync.ChessComService, "iter_games", staticmethod(lambda account: iter(cc)))
    monkeypatch.setattr(profile_sync.LichessService, "iter_games",
                        staticmethod(lambda account, max_games: iter(li)))
    profile = {"chesscom_username": "a", "lichess_username": "b"}
    games, warnings = profile_sync.collect_new_games(profile, {"c3"}, 3, threading.Event())
    assert [g["source_key"] for g in games] == ["l2", "c2", "c1"] and warnings == []


def test_collect_reports_an_unreachable_platform(monkeypatch):
    def broken(account):
        raise ExternalServiceError("down")
        yield  # a generator, like the real one

    monkeypatch.setattr(profile_sync.ChessComService, "iter_games", staticmethod(broken))
    games, warnings = profile_sync.collect_new_games({"chesscom_username": "a"}, set(), 5, threading.Event())
    assert games == [] and "Chess.com" in warnings[0]


def test_sync_route_needs_a_linked_account(tmp_path, monkeypatch):
    monkeypatch.setattr(pm.profile_manager, "directory", tmp_path)
    pm.profile_manager.create_profile("solo")
    client = TestClient(app)
    assert client.post("/api/profiles/solo/sync/stream", json={}).status_code == 400
    assert client.post("/api/profiles/nobody/sync/stream", json={}).status_code == 404
    assert client.delete("/api/profiles/solo/sync").json() == {"cancelled": False}


# ── Bout en bout, avec Stockfish ──

PGN = """[Event "Live Chess"]
[Site "Chess.com"]
[White "cc_me"]
[Black "opp"]
[Result "0-1"]
[UTCDate "2026.12.10"]
[UTCTime "18:00:00"]
[TimeControl "60"]
[Link "https://www.chess.com/game/live/e2e"]

1. f3 e5 2. g4 Qh4# 0-1
"""


@pytest.mark.skipif(not EngineManager.is_available(), reason="Stockfish indisponible sur cette machine")
def test_sync_analyses_new_games_once(tmp_path, monkeypatch):
    monkeypatch.setattr(pm.profile_manager, "directory", tmp_path)
    pm.profile_manager.create_profile("Local")
    pm.profile_manager.update_profile("Local", {"chesscom_username": "cc_me"})
    online = [{**_online("chesscom", "https://www.chess.com/game/live/e2e", 10),
               "pgn": PGN, "opponent_username": "opp", "user_result": "loss"}]
    monkeypatch.setattr(profile_sync.ChessComService, "iter_games", staticmethod(lambda account: iter(online)))

    def sync():
        with TestClient(app) as client:
            r = client.post("/api/profiles/Local/sync/stream", json={"limit": 5})
            assert r.status_code == 200, r.text
            return [json.loads(line[6:]) for line in r.text.splitlines() if line.startswith("data: ")]

    events = sync()
    assert [e["type"] for e in events if e["type"] != "sync_progress"] == ["fetching", "sync_start", "game_done", "done"]
    assert events[-1]["added"] == 1
    details = pm.profile_manager.get_profile_with_stats("Local")
    assert details["profile"]["last_synced_at"]
    game = details["history"][0]
    assert (game["user_side"], game["user_result"], game["played_at"]) == ("White", "loss", "2026-12-10T18:00:00Z")
    stored = json.loads((tmp_path / "local.json").read_text(encoding="utf-8"))["games"][0]
    assert "Qh4#" in stored["pgn"] and set(stored["white_phases"]) == {"opening", "middlegame", "endgame"}

    # Second sync: the game is already in the profile, nothing to analyse.
    assert sync()[-1] == {"type": "done", "added": 0, "refreshed": 0, "failed": 0, "total": 0, "cancelled": False}
