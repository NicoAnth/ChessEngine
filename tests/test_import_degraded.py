"""B-3 — sans Stockfish, aucun import ne doit produire de fausses stats ni polluer un profil."""
import json

from fastapi.testclient import TestClient

from web.backend.main import app
from web.backend.managers import profile_manager as pm
from web.backend.managers.engine_manager import EngineManager
from web.backend.services import importer
from src.core.chess_game import ChessGame

client = TestClient(app)
PGN = "[White \"bob\"]\n[Black \"alice\"]\n\n1. e4 e5 *"


def test_imports_answer_503_without_engine_pool(monkeypatch):
    monkeypatch.setattr(EngineManager, "get_pool", classmethod(lambda cls: None))
    sid = client.post("/api/game/new").json()["session_id"]
    for path, body in [
        ("/api/game/import", {"session_id": sid, "pgn": PGN}),
        ("/api/game/import/stream", {"session_id": sid, "pgn": PGN}),
        ("/api/game/batch/import/stream", {"pgn": PGN}),
    ]:
        r = client.post(path, json=body)
        assert r.status_code == 503, path
        assert "Stockfish" in r.json()["detail"]


def test_degraded_game_is_not_attached_to_profile(tmp_path, monkeypatch):
    monkeypatch.setattr(pm.profile_manager, "directory", tmp_path)
    pm.profile_manager.create_profile("bob")
    evals = [
        {"side": "White", "classification": "Meilleur coup", "move_quality": 1.0},
        {"side": "Black", "classification": "Inconnu", "move_quality": 0.5},
    ]
    importer.finalize_import({}, ChessGame(), evals, {"White": "bob"}, "bob")
    raw = json.loads((tmp_path / "bob.json").read_text(encoding="utf-8"))
    assert raw["games"] == []

    evals[1]["classification"] = "Excellent"
    importer.finalize_import({}, ChessGame(), evals, {"White": "bob"}, "bob")
    raw = json.loads((tmp_path / "bob.json").read_text(encoding="utf-8"))
    assert len(raw["games"]) == 1
