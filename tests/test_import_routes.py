"""Bout en bout des routes de partie et d'import (vrai Stockfish, ignorés sans lui).

Couvre les trois chemins d'import (PGN simple, flux SSE, lot) qui partagent
désormais services/importer.finalize_import, plus le jeu en direct.
"""
import json

import pytest
from fastapi.testclient import TestClient

from web.backend.main import app
from web.backend.managers.engine_manager import EngineManager

pytestmark = pytest.mark.skipif(
    not EngineManager.is_available(), reason="Stockfish indisponible sur cette machine"
)

PGN = """[Event "Test"]
[White "alice"]
[Black "bob"]
[Result "1-0"]
[TimeControl "600+5"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0
"""

PGN_2 = """[Event "Test 2"]
[White "carol"]
[Black "dave"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1
"""


@pytest.fixture(scope="module")
def client():
    # Context manager -> runs the lifespan, so every Stockfish process is quit at the end.
    with TestClient(app) as c:
        yield c


def _sse_events(response):
    return [json.loads(line[len("data: "):]) for line in response.text.splitlines()
            if line.startswith("data: ")]


def _new_session(client):
    return client.post("/api/game/new").json()["session_id"]


def test_import_pgn_then_insights(client):
    sid = _new_session(client)
    r = client.post("/api/game/import", json={"session_id": sid, "pgn": PGN})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["imported_moves"] == 6
    assert body["headers"]["TimeControl"] == "10+5"  # formatted for display

    ins = client.get(f"/api/game/{sid}/insights").json()
    assert len(ins["moves"]) == 6
    assert [m["san"] for m in ins["moves"]] == ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"]
    assert ins["white_stats"]["total_moves"] == 3
    assert ins["headers"]["TimeControl"] == "10+5"
    assert {"overall", "white", "black"} <= set(ins["difficulty"])


def test_import_stream_emits_ordered_progress_then_done(client):
    sid = _new_session(client)
    r = client.post("/api/game/import/stream", json={"session_id": sid, "pgn": PGN})
    assert r.status_code == 200
    events = _sse_events(r)
    progress = [e for e in events if e["type"] == "progress"]
    assert [e["current"] for e in progress] == [1, 2, 3, 4, 5, 6]
    assert events[-1]["type"] == "done" and events[-1]["imported_moves"] == 6


def test_import_stream_unknown_session_is_404(client):
    r = client.post("/api/game/import/stream", json={"session_id": "nope", "pgn": PGN})
    assert r.status_code == 404


def test_batch_import_analyses_every_game(client):
    r = client.post("/api/game/batch/import/stream", json={"pgn": PGN + "\n" + PGN_2})
    assert r.status_code == 200
    events = _sse_events(r)
    done = [e for e in events if e["type"] == "game_done"]
    assert [d["summary"]["white"] for d in done] == ["alice", "carol"]
    assert events[-1] == {"type": "done", "batch_id": events[0]["batch_id"],
                          "total_games": 2, "analyzed": 2}
    # Each game of the batch is a normal, reviewable session.
    ins = client.get(f"/api/game/{done[1]['summary']['session_id']}/insights").json()
    assert len(ins["moves"]) == 4


def test_live_move_records_an_insight(client):
    sid = _new_session(client)
    r = client.post("/api/game/move", json={"session_id": sid, "uci": "e2e4"})
    assert r.json()["success"] is True
    bad = client.post("/api/game/move", json={"session_id": sid, "uci": "e2e4"}).json()
    assert bad["success"] is False and bad["message"] == "Illegal move"
    ins = client.get(f"/api/game/{sid}/insights").json()
    assert [m["san"] for m in ins["moves"]] == ["e4"]
