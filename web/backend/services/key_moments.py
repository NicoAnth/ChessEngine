"""Key moments of a game: the 3 to 5 moves where a side's winning chances fell the
most. The « Rapport » opens on them and asks to find the right move before showing
it; the training cards reuse `missed_opportunity` and `win_chance`.

A moment is a move classified Imprécision or worse (the classifier already decides
what counts as an error), ranked by the drop of the mover's winning chances, i.e.
the expected points of the logistic model of src/analysis/move_classifier.py.
"""
from typing import Any, Dict, List, Optional

from src.analysis.classifications import Classification
from src.analysis.move_classifier import MoveClassifier

MAX_MOMENTS = 5
ERRORS = (Classification.INACCURACY, Classification.MISTAKE, Classification.BLUNDER)
# An opponent's move this bad leaves something to punish (« occasion manquée »).
PUNISHABLE = (Classification.MISTAKE, Classification.BLUNDER)

_classifier = MoveClassifier()


def win_chance(score: float) -> float:
    """Winning chances (0-100 %) of a score in pawns from the mover's point of view."""
    return round(100 * _classifier.score_to_win_probability(score), 1)


def missed_opportunity(evaluations: List[Dict[str, Any]], ply: int) -> bool:
    """True when the move at `ply` (1-based) is an error right after an opponent's
    error: the chance to punish it was missed."""
    if ply < 2 or ply > len(evaluations):
        return False
    previous, move = evaluations[ply - 2], evaluations[ply - 1]
    return (previous.get("classification") in PUNISHABLE and previous.get("side") != move.get("side")
            and move.get("classification") in ERRORS)


def key_moments(evaluations: List[Dict[str, Any]], side: Optional[str] = None,
                limit: int = MAX_MOMENTS) -> List[Dict[str, Any]]:
    """The `limit` errors (of `side`, or of both sides) that cost the most winning
    chances, in game order: ply (1-based), side, chances before and after (%),
    and whether it was a missed opportunity."""
    found = []
    for ply, ev in enumerate(evaluations, start=1):
        if ev.get("classification") not in ERRORS or (side and ev.get("side") != side):
            continue
        before, after = win_chance(ev["score_before"]), win_chance(ev["score_after"])
        if before <= after:
            continue
        found.append({
            "ply": ply, "side": ev["side"], "win_before": before, "win_after": after,
            "loss": round(before - after, 1), "missed": missed_opportunity(evaluations, ply),
        })
    found.sort(key=lambda m: (-m["loss"], m["ply"]))
    return sorted(found[:limit], key=lambda m: m["ply"])


def game_key_moments(evaluations: List[Dict[str, Any]]) -> Dict[str, List[Dict[str, Any]]]:
    """The moments of the whole game and of each side (the Rapport shows the
    profile owner's when it knows which side they played)."""
    return {
        "all": key_moments(evaluations),
        "white": key_moments(evaluations, "White"),
        "black": key_moments(evaluations, "Black"),
    }
