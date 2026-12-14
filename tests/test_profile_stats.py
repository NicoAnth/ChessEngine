"""Statistiques du profil (services/profile_stats.py), calculées sur des parties stockées."""
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from web.backend.main import app
from web.backend.managers import profile_manager as pm
from web.backend.services.profile_stats import cadence_of, profile_stats

NOW = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)


def _side(accuracy, blunders=0, best=10):
    return {"accuracy": accuracy, "critical_accuracy": accuracy - 5, "t1_accuracy": 0.0, "t2_accuracy": accuracy,
            "total_moves": best + blunders, "counts": {"Meilleur coup": best, "Grosse erreur": blunders}}


def _phases(accuracy):
    return {"opening": {"accuracy": 90.0, "total_moves": 5, "counts": {}},
            "middlegame": {"accuracy": accuracy, "total_moves": 10, "counts": {"Grosse erreur": 1}},
            "endgame": {"accuracy": 50.0, "total_moves": 0, "counts": {}}}


def _game(day, me_white, result, accuracy, tc="60", elo=1500, opp_elo=1500, opening="Caro-Kann Defense: Main",
          site="https://lichess.org/abcdefgh"):
    me, opp = ("me", "opp") if me_white else ("opp", "me")
    mine, theirs = ("white", "black") if me_white else ("black", "white")
    return {
        "id": f"g{day}", "played_at": f"2026-12-{day:02d}T10:00:00Z", "time_control": tc, "result": result,
        "white": me, "black": opp, f"{mine}_elo": str(elo), f"{theirs}_elo": str(opp_elo),
        "source_key": site, "opening_name": opening, "eco": "B10",
        f"{mine}_stats": _side(accuracy, blunders=1), f"{theirs}_stats": _side(50.0),
        f"{mine}_phases": _phases(accuracy),
    }


PROFILE = {"username": "local", "lichess_username": "Me", "games": [
    _game(1, True, "1-0", 80.0, elo=1500, opp_elo=1600),          # win vs stronger
    _game(10, False, "1-0", 60.0, elo=1510, opp_elo=1400),        # loss as Black vs weaker
    _game(12, True, "1/2-1/2", 70.0, tc="180+2", elo=1700),       # blitz draw
    _game(13, False, "0-1", 90.0, elo=1520, opening="Caro-Kann: Advance"),  # win as Black
    {"id": "legacy", "white": "me", "black": "x", "user_side": "Unknown", "result": "1-0"},  # no accuracy
]}


def test_cadence_follows_the_lichess_definition():
    # Estimated duration = base + 40 x increment: 2+1 lasts 160 s, a bullet game.
    assert [cadence_of(tc) for tc in ("60", "120+1", "180+2", "600", "1800", "1/86400", "?")] == [
        "bullet", "bullet", "blitz", "rapid", "classical", "correspondence", "unknown"]


def test_results_accuracy_and_colours():
    s = profile_stats(PROFILE, now=NOW)
    assert s["results"] == {"games": 4, "wins": 2, "draws": 1, "losses": 1, "score": 62.5}
    assert s["accuracy"] == 75.0
    white, black = s["colours"]
    assert (white["games"], white["score"], black["accuracy"]) == (2, 75.0, 75.0)
    # t1 == 0.0 means « no move while ahead », not « 0 % »: left out.
    assert s["situations"] == {"critical": 70.0, "ahead": None, "behind": 75.0}


def test_filters_scope_every_figure():
    week = profile_stats(PROFILE, days=7, now=NOW)
    assert week["results"]["games"] == 3  # the game of the 1st is older than 7 days
    assert [c["key"] for c in week["cadences"]] == ["bullet", "blitz"]
    blitz = profile_stats(PROFILE, cadence="blitz", now=NOW)
    assert blitz["results"]["games"] == 1 and blitz["results"]["draws"] == 1
    assert profile_stats(PROFILE, platform="chesscom", now=NOW)["results"]["games"] == 0


def test_trend_ratings_quality_and_phases():
    s = profile_stats(PROFILE, now=NOW)
    assert [p["accuracy"] for p in s["trend"]] == [80.0, 60.0, 70.0, 90.0]  # oldest first
    assert s["trend"][1]["average"] == 70.0
    bullet = next(r for r in s["ratings"] if r["cadence"] == "bullet")
    assert (bullet["label"], bullet["current"], bullet["change"], bullet["games"]) == ("Lichess · Bullet", 1520, 20, 3)
    assert s["quality"]["moves"] == 44 and s["quality"]["blunders_per_100"] == round(400 / 44, 1)
    opening, middle, end = s["phases"]
    assert (opening["accuracy"], middle["blunders_per_100"], end["accuracy"]) == (90.0, 10.0, None)


def test_openings_opponents_and_streaks():
    s = profile_stats(PROFILE, now=NOW)
    # « Caro-Kann Defense » and « Caro-Kann » are one family.
    assert [(o["label"], o["games"], o["score"]) for o in s["openings_black"]] == [("Caro-Kann Defense", 2, 50.0)]
    groups = {g["key"]: g for g in s["opponents"]["groups"]}
    assert groups["stronger"]["wins"] == 1 and groups["weaker"]["losses"] == 1
    assert s["streaks"]["current"] == {"kind": "win", "length": 1}
    assert s["streaks"]["best_win_streak"] == 1
    assert s["streaks"]["best_game"]["accuracy"] == 90.0


def test_stats_route(tmp_path, monkeypatch):
    monkeypatch.setattr(pm.profile_manager, "directory", tmp_path)
    pm.profile_manager.create_profile("local")
    client = TestClient(app)
    body = client.get("/api/profiles/local/stats", params={"days": 30}).json()
    assert body["results"]["games"] == 0 and body["trend"] == [] and body["days"] == 30
    assert client.get("/api/profiles/local/stats", params={"cadence": "turbo"}).status_code == 400
    assert client.get("/api/profiles/nobody/stats").status_code == 404


def _time(moves, total, trouble_moves, trouble_errors, errors, only, fast, missed, fast_missed, opening=6.0):
    return {"base": 60.0, "increment": 0.0, "moves": moves, "total": total, "average": total / moves,
            "opening": opening, "trouble_moves": trouble_moves, "trouble_errors": trouble_errors, "errors": errors,
            "only_moves": only, "only_moves_fast": fast, "only_moves_missed": missed, "only_moves_fast_missed": fast_missed}


def test_time_management_adds_up_the_clock_summaries():
    games = [dict(_game(1, True, "1-0", 80.0), white_time=_time(20, 50.0, 5, 2, 3, 4, 2, 2, 2)),
             dict(_game(2, False, "0-1", 70.0), black_time=_time(30, 54.0, 0, 0, 1, 2, 0, 0, 0, opening=12.0)),
             _game(3, True, "1-0", 75.0)]  # no clock data
    t = profile_stats({"username": "local", "lichess_username": "Me", "games": games}, now=NOW)["time"]
    assert (t["games"], t["moves"], t["average_move_time"]) == (2, 50, round(104 / 50, 1))
    assert t["opening_share"] == 15.0  # 6 s then 12 s of a 60 s base: 10 % and 20 %
    assert (t["trouble_games"], t["trouble_moves"], t["trouble_errors_per_100"]) == (1, 5, 40.0)
    assert t["normal_errors_per_100"] == round(100 * 2 / 45, 1) and t["trouble_error_share"] == 50.0
    assert (t["only_moves"], t["only_moves_fast_share"], t["fast_miss_rate"], t["slow_miss_rate"]) == (6, 33.3, 100.0, 0.0)
    assert profile_stats(PROFILE, now=NOW)["time"]["games"] == 0
