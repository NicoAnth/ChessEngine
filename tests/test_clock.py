"""La pendule (services/clock.py) : temps de chaque coup lu dans les [%clk] du PGN,
et gestion du temps d'un camp sur une partie."""
import io

import chess.pgn

from web.backend.services.clock import clock_times, parse_time_control, time_summary

# Chess.com style: the clock after each move, increment added once the move is made.
PGN = """[TimeControl "180+2"]

1. e4 {[%clk 0:03:01]} 1... e5 {[%clk 0:03:00]} 2. Nf3 {[%clk 0:02:50]} 2... Nc6 {[%clk 0:02:41]} *
"""


def _parse(text):
    return chess.pgn.read_game(io.StringIO(text))


def test_time_control_parsing():
    assert parse_time_control("180+2") == (180.0, 2.0)
    assert parse_time_control("600") == (600.0, 0.0)
    assert parse_time_control("1/86400") is None  # correspondence
    assert parse_time_control("-") is None and parse_time_control(None) is None


def test_clock_times_add_the_increment():
    times = clock_times(_parse(PGN))
    assert [t["clock"] for t in times] == [181.0, 180.0, 170.0, 161.0]
    # 180 - 181 + 2 = 1 s; Black's untouched first clock is 0 s; then 181 - 170 + 2 = 13 s.
    assert [t["time_spent"] for t in times] == [1.0, 0.0, 13.0, 21.0]


def test_no_clock_comments_no_times():
    times = clock_times(_parse('[TimeControl "60"]\n\n1. e4 e5 *'))
    assert times == [{"clock": None, "time_spent": None}] * 2
    corr = clock_times(_parse('[TimeControl "1/86400"]\n\n1. e4 {[%clk 23:59:00]} *'))
    assert corr == [{"clock": None, "time_spent": None}]


def _move(n, spent, clock, classification="Bon coup", drop=0.0, opening=False):
    return {"side": "White", "move_num": n, "time_spent": spent, "clock": clock, "classification": classification,
            "top_moves_eval_drop": drop, "opening": {"name": "x"} if opening else None}


def test_time_summary_counts_time_trouble_and_fast_only_moves():
    moves = [
        _move(1, 1.0, 59.0, "Théorie", opening=True),
        _move(2, 2.0, 57.0, "Théorie", opening=True),
        _move(3, 20.0, 37.0, "Meilleur coup", drop=1.0),   # only move, found with time
        _move(4, 1.0, 36.0, "Grosse erreur", drop=1.0),    # only move, played fast and missed
        _move(5, 27.0, 9.0, "Bon coup"),
        _move(6, 3.0, 6.0, "Erreur"),                      # started with 9 s < 10 s: time trouble
    ]
    s = time_summary(moves, "60")
    assert (s["base"], s["moves"], s["total"], s["average"]) == (60.0, 6, 54.0, 9.0)
    assert s["opening"] == 3.0
    assert (s["trouble_moves"], s["trouble_errors"], s["errors"]) == (1, 1, 2)
    assert (s["only_moves"], s["only_moves_fast"], s["only_moves_missed"], s["only_moves_fast_missed"]) == (2, 1, 1, 1)
    assert s["final_clock"] == 6.0
    assert time_summary(moves, "1/86400") is None
    assert time_summary([_move(1, None, None)], "60") is None
