"""Entraînement en répétition espacée (services/training.py) sur les erreurs du propriétaire."""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from web.backend.main import app
from web.backend.managers import profile_manager as pm
from web.backend.services import training

from tests.test_move_store import EVALS, HEADERS, KEY, START

NOW = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)


@pytest.fixture
def profile(tmp_path, monkeypatch):
    monkeypatch.setattr(pm.profile_manager, "directory", tmp_path)
    pm.profile_manager.create_profile("Local")
    pm.profile_manager.update_profile("Local", {"chesscom_username": "alice"})  # alice played Black
    pm.profile_manager.moves.save_game("Local", KEY, HEADERS, START, EVALS, played_at="2026-12-10")
    return "Local"


def test_the_owners_errors_become_cards(profile):
    session = training.training_session(profile, now=NOW)
    assert session["summary"] == {"total": 1, "due": 0, "new": 1, "new_today": 1, "learning": 0,
                                  "retired": 0, "next_due": None}
    card = session["cards"][0]
    assert (card["ply"], card["side"], card["kind"], card["opponent"], card["is_new"]) == (6, "Black", "blunder", "bob", True)
    assert card["move"]["san"] == "Nf6" and card["previous_uci"] == "f1c4"


def test_reviews_are_scheduled_then_the_card_retires(profile):
    training.training_session(profile, now=NOW)
    first = training.review_card(profile, KEY, 6, "good", now=NOW)
    assert first["interval_days"] >= 1 and not first["retired"]
    assert first["summary"]["new"] == 0 and first["summary"]["learning"] == 1
    # The daily limit counts the card introduced today.
    assert training.summarize(training._owner_cards(profile), NOW)["new_today"] == 0
    # Not due today any more, due on its day.
    assert training.training_session(profile, now=NOW)["cards"] == []
    due = datetime.fromisoformat(first["due"])
    assert [c["ply"] for c in training.training_session(profile, now=due)["cards"]] == [6]

    when, result = due, first
    for _ in range(6):  # always found at once: the intervals grow until the card leaves the deck
        result = training.review_card(profile, KEY, 6, "good", now=when)
        if result["retired"]:
            break
        when = datetime.fromisoformat(result["due"])
    assert result["retired"] and result["summary"]["retired"] == 1 and result["summary"]["total"] == 0


def test_a_failed_card_comes_back_tomorrow(profile):
    training.training_session(profile, now=NOW)
    again = training.review_card(profile, KEY, 6, "again", now=NOW)
    assert 0.5 <= again["interval_days"] <= 1.5
    with pytest.raises(ValueError):
        training.review_card(profile, KEY, 6, "perfect", now=NOW)
    with pytest.raises(KeyError):
        training.review_card(profile, KEY, 3, "good", now=NOW)


def test_training_routes(profile):
    client = TestClient(app)
    assert client.get("/api/profiles/Local/training").json()["new"] == 1
    session = client.get("/api/profiles/Local/training/session").json()
    assert session["cards"][0]["ply"] == 6
    r = client.post("/api/profiles/Local/training/review", json={"source_key": KEY, "ply": 6, "rating": "hard"})
    assert r.status_code == 200 and r.json()["summary"]["learning"] == 1
    assert client.post("/api/profiles/Local/training/review",
                       json={"source_key": KEY, "ply": 6, "rating": "nope"}).status_code == 400
    assert client.get("/api/profiles/nobody/training").status_code == 404


def test_open_a_stored_game_without_engine(profile):
    client = TestClient(app)
    r = client.post("/api/profiles/Local/games/open", json={"source_key": KEY})
    assert r.status_code == 200, r.text
    insights = client.get(f"/api/game/{r.json()['session_id']}/insights").json()
    assert [m["san"] for m in insights["moves"]][-1] == "Qxf7#"
    assert insights["headers"]["White"] == "bob"
    assert client.post("/api/profiles/Local/games/open", json={"source_key": "nope"}).status_code == 404


# ── Thèmes, diagnostic, progrès ──

from web.backend.services import diagnosis  # noqa: E402


@pytest.fixture
def mated_profile(tmp_path, monkeypatch):
    """The scholar's mate, with the refutation of 3...Nf6?? stored: 4.Qxf7#."""
    monkeypatch.setattr(pm.profile_manager, "directory", tmp_path)
    pm.profile_manager.create_profile("Local")
    pm.profile_manager.update_profile("Local", {"chesscom_username": "alice"})
    evals = [dict(ev) for ev in EVALS]
    evals[5]["refutation"] = {"uci": ["h5f7"], "san": ["Qxf7#"], "score": -100.0}
    pm.profile_manager.moves.save_game("Local", KEY, HEADERS, START, evals, played_at="2026-12-10")
    return "Local"


def test_cards_carry_their_motifs_and_themes(mated_profile):
    card = training.training_session(mated_profile, now=NOW)["cards"][0]
    assert card["motifs"] == {"missed": [], "allowed": ["mate"]}
    assert card["themes"] == ["motif:mate", "phase:opening"]


def test_themed_session_and_overview(mated_profile):
    assert [c["ply"] for c in training.training_session(mated_profile, now=NOW, theme="motif:mate")["cards"]] == [6]
    assert training.training_session(mated_profile, now=NOW, theme="motif:fork")["cards"] == []
    training.review_card(mated_profile, KEY, 6, "good", now=NOW)
    overview = training.training_overview(mated_profile, now=NOW)
    mate = next(t for t in overview["themes"] if t["key"] == "motif:mate")
    assert (mate["cards"], mate["allowed"], mate["reviews"], mate["success"]) == (1, 1, 1, 100.0)
    assert overview["diagnosis"] == []  # fewer than 3 cards in any theme
    assert overview["progress"]["total"] == 1 and overview["progress"]["success_30d"] == 100.0
    client = TestClient(app)
    assert client.get("/api/profiles/Local/training/overview").status_code == 200
    assert client.get("/api/profiles/Local/training/session", params={"theme": "motif:nope"}).status_code == 400


def test_diagnosis_names_the_costliest_themes():
    themes = [{"key": "motif:fork", "cards": 5, "lost": 80.0}, {"key": "phase:middlegame", "cards": 30, "lost": 900.0},
              {"key": "situation:convert", "cards": 4, "lost": 120.0}, {"key": "motif:pin", "cards": 2, "lost": 300.0},
              {"key": "motif:quiet", "cards": 20, "lost": 500.0}]
    assert diagnosis.diagnosis(themes) == ["situation:convert", "motif:fork"]


def test_conversion_of_winning_and_losing_positions():
    def moves(*scores):
        return [{"side": "White", "score_after": s, "classification": "Bon coup"} for s in scores]
    games = {"a": moves(0.5, 2.5, 3.0), "b": moves(0.2, 2.1, -4.0), "c": moves(-0.5, -3.0, -1.0)}
    stored = [{"source_key": "a", "white": "me", "black": "x", "result": "1-0"},
              {"source_key": "b", "white": "me", "black": "x", "result": "0-1"},
              {"source_key": "c", "white": "me", "black": "x", "result": "1/2-1/2"}]
    c = diagnosis.conversion(games, stored, {"me"})
    assert (c["winning"], c["converted"], c["conversion_rate"]) == (2, 1, 50.0)
    assert (c["losing"], c["saved"], c["save_rate"]) == (2, 1, 50.0)
