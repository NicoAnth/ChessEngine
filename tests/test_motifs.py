"""Motifs tactiques d'une ligne du moteur (src/analysis/motifs.py)."""
from src.analysis.motifs import error_motifs, line_motifs


def test_knight_fork_that_wins_the_rook():
    # Nc7+ attacks the king on e8 and the rook on a8, then takes it.
    assert line_motifs("r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", ["d5c7", "e8d7", "c7a8"]) == ["fork"]


def test_a_fork_that_wins_nothing_is_not_one():
    # Same fork, but the line stops before anything is won.
    assert line_motifs("r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", ["d5c7", "e8d7"]) == []


def test_undefended_piece_taken():
    assert line_motifs("4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1", ["d2d5"]) == ["hanging"]


def test_discovered_check_wins_the_queen():
    # The knight takes on c3 and uncovers the rook's check on the e-file.
    motifs = line_motifs("4k3/8/8/8/4N3/2q5/8/4R1K1 w - - 0 1", ["e4c3", "e8d7"])
    assert "discovered" in motifs and "hanging" in motifs


def test_skewer_king_then_queen():
    motifs = line_motifs("8/5q2/8/3k4/8/1P6/4B3/6K1 w - - 0 1", ["e2c4", "d5e5", "c4f7"])
    assert "skewer" in motifs


def test_pin_to_the_king():
    # Bb5 pins the c6 knight; the pawn then wins it.
    motifs = line_motifs("4k3/8/2n5/3P4/8/8/8/4KB2 w - - 0 1", ["f1b5", "e8e7", "d5c6"])
    assert "pin" in motifs


def test_back_rank_mate_and_plain_mate():
    assert line_motifs("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", ["a1a8"]) == ["back_rank"]
    assert line_motifs("rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2", ["d8h4"]) == ["mate"]


def test_error_motifs_split_missed_and_allowed():
    # White to move could take the undefended queen; Kf1?? allows nothing special.
    motifs = error_motifs("4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1", "e1f1", ["d2d5"], ["d5d2"])
    assert motifs["missed"] == ["hanging"] and motifs["allowed"] == ["hanging"]
