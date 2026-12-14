"""Le fil de la partie pour le Rapport (services/game_report.py)."""
from web.backend.services.game_report import all_errors, game_report, opening_facts, segments, story, termination


def _ev(n, side, classification, before, after, opening=False, san="x", rank=1):
    """A move whose scores are from the MOVER's point of view, like an insight."""
    return {"move_num": n, "side": side, "classification": classification, "score_before": before,
            "score_after": after, "opening": {"eco": "B12", "name": "Caro-Kann"} if opening else None,
            "san": san, "move_quality": 0.9, "player_move_rank": rank}


# White drifts ahead, blunders the win away at ply 7, then Black converts.
GAME = [
    _ev(1, "White", "Théorie", 0.2, 0.2, opening=True), _ev(1, "Black", "Théorie", -0.2, -0.2, opening=True),
    _ev(2, "White", "Meilleur coup", 0.3, 1.0, rank=0), _ev(2, "Black", "Erreur", -1.0, -3.5),
    _ev(3, "White", "Meilleur coup", 3.5, 4.0, rank=0), _ev(3, "Black", "Excellent", -4.0, -4.0),
    _ev(4, "White", "Grosse erreur", 4.0, -2.0), _ev(4, "Black", "Meilleur coup", 2.0, 2.5, rank=0),
    _ev(5, "White", "Bon coup", -2.5, -3.0), _ev(5, "Black", "Meilleur coup", 3.0, 4.0, rank=0),
    _ev(6, "White", "Excellent", -4.0, -4.5), _ev(6, "Black", "Meilleur coup", 4.5, 6.0, san="Qxf2#", rank=0),
]
HEADERS = {"Result": "0-1", "TimeControl": "60", "Termination": "Normal"}


def test_segments_follow_the_trend():
    # A short wiggle between two stretches of one state joins them; other stretches stay.
    chances = [50, 52, 70, 72, 90, 50, 91, 92, 93, 10]
    assert [s["state"] for s in segments(chances)] == ["equal", "white", "white_winning", "black_winning"]


def test_story_of_a_won_game_thrown_away():
    s = story(GAME, HEADERS)
    assert s["plies"] == 12 and s["winner"] == "Black"
    assert s["best"]["white"]["ply"] == 5 and s["best"]["white"]["chance"] > 90
    assert s["slipped"] == [{"side": "White", "ply": 5, "chance": s["best"]["white"]["chance"]}]
    assert s["comeback"] is True and s["against_eval"] is False
    assert s["decided_at"] == 7  # Black was never under 70 % again after White's 4th move
    assert s["termination"] == "checkmate"  # « Normal » on Lichess, but the last move mates
    assert round(sum(s["share"].values())) == 100


def test_termination_from_the_headers():
    assert termination({"Termination": "SkRelax won on time"}, []) == "time"
    assert termination({"Termination": "Time forfeit"}, []) == "time"
    assert termination({"Termination": "bob won by resignation"}, []) == "resignation"
    assert termination({}, []) is None


def test_opening_and_phases():
    o = opening_facts(GAME)
    assert (o["name"], o["book_until_ply"], o["left_by"]) == ("Caro-Kann", 2, "White")
    report = game_report(GAME, HEADERS)
    assert report["cadence"] == "bullet"
    phases = {p["phase"]: p for p in report["phases"]["black"]}
    assert sum(p["moves"] for p in phases.values()) == 6
    assert sum(p["mistakes"] for p in phases.values()) == 1


def test_errors_say_if_they_were_punished():
    errors = all_errors(GAME)
    assert [(e["ply"], e["punished"], e["serious"]) for e in errors] == [(4, True, True), (7, True, True)]
