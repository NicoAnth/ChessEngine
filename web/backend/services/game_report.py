"""The story of a game, for the « Rapport »: who was better and when, where the
game was decided, what each side let slip, how the opening went, each side's play
phase by phase and every error with what it cost.

Everything is read from the move insights (no engine work): the winning chances of
the logistic model (services/key_moments.win_chance), from White's point of view
after each ply. The facts are returned as data; the frontend words them
(web/frontend/src/lib/display.ts), so a sentence is changed in one place.
"""
from typing import Any, Dict, List, Optional

from src.analysis.classifications import Classification
from src.analysis.player_stats import PlayerStats, split_phases
from .key_moments import PUNISHABLE, key_moments, win_chance
from .profile_stats import cadence_of

# Bands of White's winning chances (%): balanced within 40-60 (about ±0.7 pawn),
# winning beyond 85 (about +3 pawns).
EQUAL_BAND = (40.0, 60.0)
WINNING = 85.0
# A decided game: from this ply on, the winner's chances never fell under this.
DECIDED = 70.0
# A side that fell under this and still won came back.
LOST_LOOKING = 30.0
# Shorter stretches between two stretches of one state are folded into them.
MIN_SEGMENT_PLIES = 3
# Replies that punish an error.
PUNISHING = (Classification.BEST, Classification.SUPER, Classification.EXCELLENT)
# How the game ended, read from the PGN [Termination] header (Chess.com, Lichess).
_TERMINATIONS = (("time", ("time", "temps")), ("resignation", ("resign", "abandon")),
                 ("checkmate", ("checkmate", "mat ")), ("abandoned", ("abandoned",)))

_stats = PlayerStats()


def white_chances(evaluations: List[Dict[str, Any]]) -> List[float]:
    """White's winning chances (%) after each ply; 50 for a move without analysis."""
    chances = []
    for ev in evaluations:
        if ev.get("classification") == Classification.UNKNOWN:
            chances.append(chances[-1] if chances else 50.0)
            continue
        score = ev.get("score_after", 0.0)
        chances.append(win_chance(score if ev.get("side") == "White" else -score))
    return chances


def state_of(chance: float) -> str:
    """'white_winning' | 'white' | 'equal' | 'black' | 'black_winning' for White's chances."""
    if chance >= WINNING:
        return "white_winning"
    if chance > EQUAL_BAND[1]:
        return "white"
    if chance >= EQUAL_BAND[0]:
        return "equal"
    if chance > 100 - WINNING:
        return "black"
    return "black_winning"


def segments(chances: List[float]) -> List[Dict[str, Any]]:
    """The game as stretches of one state (plies are 1-based, both ends included).
    A wiggle (a stretch shorter than MIN_SEGMENT_PLIES between two stretches of the
    same state) takes their state: the story follows the trend, not every ply."""
    raw: List[Dict[str, Any]] = []
    for ply, chance in enumerate(chances, start=1):
        state = state_of(chance)
        if raw and raw[-1]["state"] == state:
            raw[-1]["to_ply"] = ply
        else:
            raw.append({"from_ply": ply, "to_ply": ply, "state": state})
    for i in range(1, len(raw) - 1):
        short = raw[i]["to_ply"] - raw[i]["from_ply"] + 1 < MIN_SEGMENT_PLIES
        if short and raw[i - 1]["state"] == raw[i + 1]["state"]:
            raw[i]["state"] = raw[i - 1]["state"]
    merged: List[Dict[str, Any]] = []
    for seg in raw:
        if merged and merged[-1]["state"] == seg["state"]:
            merged[-1]["to_ply"] = seg["to_ply"]
        else:
            merged.append(dict(seg))
    return merged


def termination(headers: Dict[str, str], evaluations: List[Dict[str, Any]]) -> Optional[str]:
    """'time' | 'resignation' | 'checkmate' | 'abandoned' | None, from [Termination]
    (Chess.com: « X won on time »; Lichess: « Time forfeit », « Normal ») or a final mate."""
    text = (headers.get("Termination") or "").lower()
    for kind, words in _TERMINATIONS:
        if any(word in text for word in words):
            return kind
    if evaluations and str(evaluations[-1].get("san", "")).endswith("#"):
        return "checkmate"
    return None


def winner_of(headers: Dict[str, str]) -> Optional[str]:
    return {"1-0": "White", "0-1": "Black"}.get(headers.get("Result") or "")


def story(evaluations: List[Dict[str, Any]], headers: Dict[str, str]) -> Dict[str, Any]:
    """The game's arc: stretches of advantage, share of the game each side was better,
    each side's best moment, where it was decided, comebacks and wins let slip."""
    chances = white_chances(evaluations)
    if not chances:
        return {"plies": 0, "segments": [], "share": {"white": 0.0, "equal": 0.0, "black": 0.0},
                "best": {"white": None, "black": None}, "decided_at": None, "winner": winner_of(headers),
                "termination": termination(headers, evaluations), "comeback": False, "against_eval": False,
                "slipped": []}
    plies = len(chances)
    share = {
        "white": round(100 * sum(c > EQUAL_BAND[1] for c in chances) / plies, 1),
        "black": round(100 * sum(c < EQUAL_BAND[0] for c in chances) / plies, 1),
    }
    share["equal"] = round(100 - share["white"] - share["black"], 1)

    def best(side: str) -> Dict[str, Any]:
        mine = [c if side == "White" else 100 - c for c in chances]
        top = max(mine)
        return {"ply": mine.index(top) + 1, "chance": top}

    winner = winner_of(headers)
    decided_at = None
    comeback = against_eval = False
    if winner:
        mine = [c if winner == "White" else 100 - c for c in chances]
        below = [ply for ply, c in enumerate(mine, start=1) if c < DECIDED]
        start = below[-1] + 1 if below else 1
        decided_at = start if start <= plies else None
        comeback = min(mine) < LOST_LOOKING
        against_eval = mine[-1] < EQUAL_BAND[0]

    # A side that was winning (WINNING %) and did not win let it slip.
    slipped = []
    for side in ("White", "Black"):
        top = best(side)
        if top["chance"] >= WINNING and winner != side:
            slipped.append({"side": side, "ply": top["ply"], "chance": top["chance"]})
    return {
        "plies": plies,
        "segments": segments(chances),
        "share": share,
        "best": {"white": best("White"), "black": best("Black")},
        "decided_at": decided_at,
        "winner": winner,
        "termination": termination(headers, evaluations),
        "comeback": comeback,
        "against_eval": against_eval,
        "slipped": slipped,
    }


def opening_facts(evaluations: List[Dict[str, Any]]) -> Dict[str, Any]:
    """The opening: its name, the last book move and who left the book, and White's
    chances when the opening phase is over."""
    book = [ply for ply, ev in enumerate(evaluations, start=1) if ev.get("opening")]
    last_book = book[-1] if book else 0
    name = evaluations[last_book - 1]["opening"] if last_book else None
    left_by = evaluations[last_book]["side"] if 0 < last_book < len(evaluations) else None
    ply_of = {id(ev): ply for ply, ev in enumerate(evaluations, start=1)}
    ends = []
    for side in ("White", "Black"):
        opening_moves = split_phases([ev for ev in evaluations if ev.get("side") == side])[0]
        if opening_moves:
            ends.append(max(ply_of[id(ev)] for ev in opening_moves))
    end_ply = max(ends) if ends else 0
    chances = white_chances(evaluations[:end_ply]) if end_ply else []
    return {
        "eco": (name or {}).get("eco"),
        "name": (name or {}).get("name"),
        "book_until_ply": last_book,
        "left_by": left_by,
        "end_ply": end_ply,
        "chance_at_end": chances[-1] if chances else None,
    }


def side_phases(moves: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """One side's play in each phase: move range, accuracy and errors."""
    out = []
    for phase, part in zip(("opening", "middlegame", "endgame"), split_phases(moves)):
        if not part:
            out.append({"phase": phase, "moves": 0, "first_move": None, "last_move": None,
                        "accuracy": None, "inaccuracies": 0, "mistakes": 0, "blunders": 0})
            continue
        stats = _stats.calculate_player_stats(part)
        counts = stats["counts"]
        out.append({
            "phase": phase,
            "moves": stats["total_moves"],
            "first_move": part[0].get("move_num"),
            "last_move": part[-1].get("move_num"),
            "accuracy": stats["accuracy"] if stats["total_moves"] else None,
            "inaccuracies": counts.get(Classification.INACCURACY, 0),
            "mistakes": counts.get(Classification.MISTAKE, 0),
            "blunders": counts.get(Classification.BLUNDER, 0),
        })
    return out


def all_errors(evaluations: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Every error of the game in order, with the chances it cost, whether it missed
    a chance to punish the opponent, and whether the opponent's reply punished it."""
    errors = key_moments(evaluations, limit=len(evaluations))
    for error in errors:
        reply = evaluations[error["ply"]] if error["ply"] < len(evaluations) else None
        error["punished"] = bool(reply and (reply.get("classification") in PUNISHING
                                            or reply.get("player_move_rank") == 0))
        error["serious"] = evaluations[error["ply"] - 1].get("classification") in PUNISHABLE
    return errors


def game_report(evaluations: List[Dict[str, Any]], headers: Dict[str, str]) -> Dict[str, Any]:
    """Everything the Rapport tells beyond the per-side statistics (schemas.GameReport)."""
    return {
        "story": story(evaluations, headers),
        "opening": opening_facts(evaluations),
        "phases": {
            "white": side_phases([ev for ev in evaluations if ev.get("side") == "White"]),
            "black": side_phases([ev for ev in evaluations if ev.get("side") == "Black"]),
        },
        "errors": all_errors(evaluations),
        "cadence": cadence_of(headers.get("TimeControl")),
    }
