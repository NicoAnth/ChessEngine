"""Analyse coup par coup d'un profil en SQLite (managers/move_store.py)."""
from web.backend.managers.profile_manager import ProfileManager

START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
HEADERS = {"White": "bob", "Black": "alice", "Result": "1-0", "TimeControl": "60",
           "Link": "https://www.chess.com/game/live/42"}
KEY = "https://www.chess.com/game/live/42"


def _ev(ply, uci, san, classification="Meilleur coup", **extra):
    side = "White" if ply % 2 else "Black"
    return {"side": side, "move_num": (ply + 1) // 2, "uci": uci, "san": san, "classification": classification,
            "move_quality": 0.9, "score_before": 0.2, "score_after": 0.1,
            "lines": [{"uci": [uci], "san": [san], "score": 0.2}], **extra}


# Scholar's mate: Black's 3...Nf6 lets the queen take f7.
EVALS = [_ev(1, "e2e4", "e4"), _ev(2, "e7e5", "e5"), _ev(3, "d1h5", "Qh5"), _ev(4, "b8c6", "Nc6"),
         _ev(5, "f1c4", "Bc4"), _ev(6, "g8f6", "Nf6", "Grosse erreur", clock=41.5), _ev(7, "h5f7", "Qxf7#")]


def test_save_and_reload_a_game(tmp_path):
    pm = ProfileManager(directory=tmp_path)
    pm.create_profile("bob")
    pm.moves.save_game("bob", KEY, HEADERS, START, EVALS, played_at="2026-12-10", opening="Scholar")
    assert (tmp_path / "bob.sqlite").exists()
    assert pm.moves.analysed_keys("bob") == {KEY}
    stored = pm.moves.load_game("bob", KEY)
    assert stored["headers"] == HEADERS and stored["initial_fen"] == START
    assert [m["san"] for m in stored["moves"]] == ["e4", "e5", "Qh5", "Nc6", "Bc4", "Nf6", "Qxf7#"]
    assert stored["moves"][5]["clock"] == 41.5 and stored["moves"][0]["lines"][0]["san"] == ["e4"]
    # Storing it again replaces the moves, never duplicates them.
    pm.moves.save_game("bob", KEY, HEADERS, START, EVALS[:3])
    assert len(pm.moves.load_game("bob", KEY)["moves"]) == 3
    assert pm.moves.load_game("bob", "nope") is None


def test_cards_and_profile_deletion(tmp_path):
    pm = ProfileManager(directory=tmp_path)
    pm.create_profile("bob")
    pm.moves.save_game("bob", KEY, HEADERS, START, EVALS)
    # Black's blunder is alice's, so only a card for the Black side.
    assert pm.moves.add_cards("bob", {KEY: "White"}, ["Grosse erreur"]) == 0
    assert pm.moves.add_cards("bob", {KEY: "Black"}, ["Grosse erreur"]) == 1
    assert pm.moves.add_cards("bob", {KEY: "Black"}, ["Grosse erreur"]) == 0  # once
    card = pm.moves.cards("bob", ["Grosse erreur"])[0]
    assert (card["ply"], card["side"], card["previous_uci"], card["fsrs"]) == (6, "Black", "f1c4", None)
    assert card["fen"].startswith("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3")  # the position before 3...Nf6
    pm.moves.update_card("bob", KEY, 6, {"reviews": 1, "due": "2026-12-20T00:00:00+00:00"})
    assert pm.moves.card("bob", KEY, 6)["reviews"] == 1

    pm.delete_profile("bob")
    assert not (tmp_path / "bob.sqlite").exists() and pm.moves.analysed_keys("bob") == set()
