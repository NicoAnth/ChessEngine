"""The clock (« la pendule »): how long each move took, read from the PGN, and what
it says about one player's time management in one game.

Chess.com and Lichess write the mover's remaining time after every move as a
`[%clk h:mm:ss]` comment (Lichess only when the export asks for `clocks=true`).
`clock_times` turns them into the time each move took: the mover's previous clock
minus this one, plus the increment (both sites add it once the move is made).

`time_summary` condenses one side's moves of one game; the profile statistics add
these summaries up (services/profile_stats.py). Correspondence games have no clock
that means anything: they get no time data.
"""
from typing import Any, Dict, List, Optional, Tuple

import chess

from src.analysis.classifications import Classification
from src.analysis.player_stats import split_phases
from src.utils import config

# Time trouble (« zeitnot »): less than 10 % of the base time left, never under 10 s.
TROUBLE_SHARE = 0.10
TROUBLE_FLOOR = 10.0
# A move played in less than half of the player's average time in that game is fast.
FAST_SHARE = 0.5
# A position with a single good move: the engine's best move is this much better
# than its second choice (the gap the classifier uses for a « Super coup »).
ONLY_MOVE_GAP = config.MOVE_CLASSIFICATION["only_move_eval_drop"]

ERRORS = (Classification.MISTAKE, Classification.BLUNDER)
MISSES = (Classification.INACCURACY, Classification.MISTAKE, Classification.BLUNDER)


def parse_time_control(time_control: Optional[str]) -> Optional[Tuple[float, float]]:
    """(base seconds, increment seconds) of a PGN TimeControl such as '180+2' or
    '600'; None for correspondence ('1/86400'), unknown or unreadable values."""
    if not time_control or "/" in time_control:
        return None
    base, _, inc = time_control.partition("+")
    try:
        return float(base), float(inc or 0)
    except ValueError:
        return None


def clock_times(parsed) -> List[Dict[str, Optional[float]]]:
    """Per ply of a parsed PGN game: the mover's clock after the move (`clock`,
    seconds) and the time the move took (`time_spent`). Both None without clock
    comments; `time_spent` is None for correspondence and for a side's first clock
    when the time control is unknown."""
    control = parse_time_control(parsed.headers.get("TimeControl"))
    correspondence = "/" in (parsed.headers.get("TimeControl") or "")
    base, increment = control if control else (None, 0.0)
    previous = {chess.WHITE: base, chess.BLACK: base}
    started = {chess.WHITE: False, chess.BLACK: False}
    turn = parsed.board().turn
    times: List[Dict[str, Optional[float]]] = []
    for node in parsed.mainline():
        clock = None if correspondence else node.clock()
        spent = None
        if clock is not None:
            if not started[turn] and clock == base:
                spent = 0.0  # Lichess does not start a clock before the side's first move
            elif previous[turn] is not None:
                spent = round(max(0.0, previous[turn] - clock + increment), 1)
            previous[turn] = clock
            started[turn] = True
            clock = round(clock, 1)
        times.append({"clock": clock, "time_spent": spent})
        turn = not turn
    return times


def time_summary(moves: List[Dict[str, Any]], time_control: Optional[str]) -> Optional[Dict[str, Any]]:
    """One side's time management in one game, from its move insights (in order,
    with `clock` / `time_spent`). None without clock data or for correspondence.

    - `average`: seconds per move; `opening`: seconds spent in the opening phase
      (same split as the phase statistics);
    - `trouble_moves` / `trouble_errors`: moves started in time trouble, and the
      errors (Erreur, Grosse erreur) among them; `errors`: all of them;
    - `only_moves`: positions with a single good move; `only_moves_fast`: those
      played fast; `only_moves_missed` / `only_moves_fast_missed`: the ones where
      the good move was missed (Imprécision or worse).
    """
    control = parse_time_control(time_control)
    timed = [m for m in moves if m.get("time_spent") is not None]
    if control is None or not timed:
        return None
    base, increment = control
    threshold = max(TROUBLE_FLOOR, TROUBLE_SHARE * base)
    average = sum(m["time_spent"] for m in timed) / len(timed)
    opening = {id(m) for m in split_phases(moves)[0]}

    summary = {
        "base": base, "increment": increment, "moves": len(timed),
        "total": 0.0, "average": round(average, 1), "opening": 0.0,
        "trouble_moves": 0, "trouble_errors": 0, "errors": 0,
        "only_moves": 0, "only_moves_fast": 0, "only_moves_missed": 0, "only_moves_fast_missed": 0,
        "final_clock": None,
    }
    clock_before: Optional[float] = base
    for move in moves:
        spent = move.get("time_spent")
        if spent is not None:
            classification = move.get("classification")
            summary["total"] += spent
            if id(move) in opening:
                summary["opening"] += spent
            error = classification in ERRORS
            summary["errors"] += error
            if clock_before is not None and clock_before < threshold:
                summary["trouble_moves"] += 1
                summary["trouble_errors"] += error
            if (move.get("top_moves_eval_drop") or 0) >= ONLY_MOVE_GAP and classification != Classification.THEORY:
                fast = spent < FAST_SHARE * average
                missed = classification in MISSES
                summary["only_moves"] += 1
                summary["only_moves_fast"] += fast
                summary["only_moves_missed"] += missed
                summary["only_moves_fast_missed"] += fast and missed
        if move.get("clock") is not None:
            clock_before = move["clock"]
            summary["final_clock"] = move["clock"]
    summary["total"] = round(summary["total"], 1)
    summary["opening"] = round(summary["opening"], 1)
    return summary


def game_time_summaries(evaluations: List[Dict[str, Any]], time_control: Optional[str]) -> Dict[str, Optional[Dict[str, Any]]]:
    """{'white': summary, 'black': summary} of a game's move insights."""
    return {
        "white": time_summary([ev for ev in evaluations if ev.get("side") == "White"], time_control),
        "black": time_summary([ev for ev in evaluations if ev.get("side") == "Black"], time_control),
    }
