"""Jeu en direct : cache d'analyse par session (S-2), éval des mats (B-1), annulation (B-7).

Un faux moteur déterministe remplace Stockfish : ces tests tournent partout.
"""
import chess
import chess.engine
from fastapi.testclient import TestClient

from web.backend.main import app
from web.backend.managers import engine_manager as EM
from web.backend.services.analysis import position_eval
from src.core.chess_game import ChessGame

client = TestClient(app)


class _FakeEngine:
    """analyze_position : score fonction de la seule position, compte les appels."""

    def __init__(self):
        self.calls = 0

    def analyze_position(self, board, depth=None, multipv=None):
        self.calls += 1
        legal = list(board.legal_moves)
        score = sum(ord(c) for c in board.board_fen()) % 200 - 100
        return [{"score": chess.engine.PovScore(chess.engine.Cp(score), chess.WHITE),
                 "pv": [legal[i % len(legal)]] if legal else [], "depth": 16}
                for i in range(multipv or 1)]


def _with_fake_engine(monkeypatch):
    engine = _FakeEngine()
    monkeypatch.setattr(EM.EngineManager, "get_instance", classmethod(lambda cls: engine))
    return engine


def test_each_live_move_costs_one_engine_search(monkeypatch):
    engine = _with_fake_engine(monkeypatch)
    sid = client.post("/api/game/new").json()["session_id"]
    client.post("/api/game/analyze", json={"session_id": sid})          # start position: 1 search
    assert engine.calls == 1
    for uci in ("e2e4", "e7e5", "g1f3"):
        r = client.post("/api/game/move", json={"session_id": sid, "uci": uci}).json()
        assert r["success"] and r["analysis"]["depth"] == 16      # eval comes with the move
    assert engine.calls == 4                                        # 1 per new position
    client.post("/api/game/analyze", json={"session_id": sid})          # cached: no new search
    assert engine.calls == 4


def test_mate_scores_are_numeric_and_signed():
    def ev(score):
        return position_eval([{"score": chess.engine.PovScore(score, chess.WHITE), "pv": []}])["score"]

    assert ev(chess.engine.Mate(3)) == "99.97"     # White mates in 3
    assert ev(chess.engine.Mate(-1)) == "-99.99"   # Black mates in 1
    assert ev(chess.engine.Mate(-0)) == "-100.00"  # White is checkmated
    assert ev(chess.engine.Cp(125)) == "1.25"


def test_undo_takes_the_move_back_on_the_server(monkeypatch):
    _with_fake_engine(monkeypatch)
    sid = client.post("/api/game/new").json()["session_id"]
    for uci in ("e2e4", "e7e5"):
        client.post("/api/game/move", json={"session_id": sid, "uci": uci})
    r = client.post("/api/game/undo", json={"session_id": sid}).json()
    assert r["undone_uci"] == "e7e5" and r["turn"] == "black"
    assert [m["san"] for m in client.get(f"/api/game/{sid}/insights").json()["moves"]] == ["e4"]
    # The board really is back one move: Black can now play a different reply.
    assert client.post("/api/game/move", json={"session_id": sid, "uci": "c7c5"}).json()["success"]


def test_undo_rebuilds_the_opening_state():
    g = ChessGame()
    for uci in ("e2e4", "c7c5", "a2a3"):
        g.make_move(chess.Move.from_uci(uci))
    assert g.undo_move() == chess.Move.from_uci("a2a3")
    assert g.board.fen() == chess.Board("rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2").fen()
    assert g.get_current_opening() is not None  # 1. e4 c5 is a known opening
