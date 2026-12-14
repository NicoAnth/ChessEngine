"""Moments clés d'une partie (services/key_moments.py)."""
from web.backend.services.key_moments import game_key_moments, key_moments, missed_opportunity, win_chance


def _ev(side, classification, before, after):
    return {"side": side, "classification": classification, "score_before": before, "score_after": after}


GAME = [
    _ev("White", "Meilleur coup", 0.3, 0.3),
    _ev("Black", "Grosse erreur", -0.3, -3.0),   # ply 2: Black blunders
    _ev("White", "Erreur", 3.0, 0.5),            # ply 3: White misses the punishment
    _ev("Black", "Imprécision", -0.5, -0.9),     # ply 4
    _ev("White", "Excellent", 0.9, 0.8),
    _ev("Black", "Erreur", -0.8, -2.0),          # ply 6
]


def test_win_chance_is_the_classifier_model():
    assert win_chance(0.0) == 50.0
    assert win_chance(4.0) == 90.9 and win_chance(-4.0) == 9.1


def test_moments_are_the_biggest_drops_in_game_order():
    moments = key_moments(GAME, limit=2)
    assert [m["ply"] for m in moments] == [2, 3]  # the two biggest drops, shown in order
    assert moments[1]["missed"] is True and moments[0]["missed"] is False
    assert moments[0]["win_before"] > moments[0]["win_after"]
    assert [m["ply"] for m in key_moments(GAME, side="Black")] == [2, 4, 6]


def test_moments_by_side_and_missed_opportunity():
    all_moments = game_key_moments(GAME)
    assert [m["ply"] for m in all_moments["white"]] == [3]
    assert len(all_moments["all"]) == 4
    assert missed_opportunity(GAME, 3) and not missed_opportunity(GAME, 2) and not missed_opportunity(GAME, 1)
