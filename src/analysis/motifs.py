"""Tactical motifs of an engine line, read with python-chess (no engine, no AI).

`line_motifs(fen, ucis)` replays a line from a position and names what the side to
move does in it: a fork, a pin, a skewer, a discovered attack, a piece taken at
once because nobody defended it, a mate (on the back rank or not), a promotion,
or simply material won. For an error, the engine's best line says what the player
missed and the refutation line what the move allowed (`error_motifs`).

These are heuristics, checked on the line the engine found: a fork, pin, skewer or
discovered attack only counts when the line then wins material (2 pawns or more)
or mates, so a « fork » that wins nothing is not reported. Only the side to move's
first MAX_ATTACKER_MOVES moves are examined for a motif; a mate counts anywhere.
"""
from typing import Dict, List, Optional

import chess

VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 100}
# In the order they are reported (the most specific first).
MOTIFS = ("back_rank", "mate", "fork", "skewer", "pin", "discovered", "hanging", "promotion", "material")
MAX_ATTACKER_MOVES = 3
MIN_GAIN = 2  # pawns


def material(board: chess.Board, color: chess.Color) -> int:
    """Material of one side in pawns, king excluded."""
    return sum(VALUES[p.piece_type] for p in board.piece_map().values()
               if p.color == color and p.piece_type != chess.KING)


def _valuable(board: chess.Board, square: chess.Square, color: chess.Color) -> bool:
    """A piece of `color` worth attacking on `square`: the king or a piece (not a pawn)."""
    piece = board.piece_at(square)
    return bool(piece and piece.color == color and piece.piece_type != chess.PAWN)


def is_fork(after: chess.Board, move: chess.Move) -> bool:
    """The moved piece attacks two pieces worth attacking: the king, or pieces worth
    more than it, or undefended ones."""
    forker = after.piece_at(move.to_square)
    if forker is None:
        return False
    enemy = not forker.color
    hit = 0
    for square in after.attacks(move.to_square):
        if not _valuable(after, square, enemy):
            continue
        target = after.piece_at(square)
        if (target.piece_type == chess.KING or VALUES[target.piece_type] > VALUES[forker.piece_type]
                or not after.attackers(enemy, square)):
            hit += 1
    return hit >= 2


def is_new_pin(before: chess.Board, after: chess.Board, move: chess.Move) -> bool:
    """The moved piece pins an enemy piece (not a pawn) to its king."""
    mover = after.piece_at(move.to_square)
    if mover is None or mover.piece_type not in (chess.BISHOP, chess.ROOK, chess.QUEEN):
        return False
    enemy = not mover.color
    for square, piece in after.piece_map().items():
        if piece.color != enemy or piece.piece_type in (chess.PAWN, chess.KING):
            continue
        if after.is_pinned(enemy, square) and not before.is_pinned(enemy, square) \
                and move.to_square in after.pin(enemy, square):
            return True
    return False


def is_skewer(after: chess.Board, move: chess.Move) -> bool:
    """The moved slider attacks the king or a major piece with a lesser piece (not a
    pawn) right behind it on the same line."""
    mover = after.piece_at(move.to_square)
    if mover is None or mover.piece_type not in (chess.BISHOP, chess.ROOK, chess.QUEEN):
        return False
    enemy = not mover.color
    origin_file, origin_rank = chess.square_file(move.to_square), chess.square_rank(move.to_square)
    for square in after.attacks(move.to_square):
        front = after.piece_at(square)
        if not front or front.color != enemy or VALUES[front.piece_type] < 5:
            continue
        df = (chess.square_file(square) > origin_file) - (chess.square_file(square) < origin_file)
        dr = (chess.square_rank(square) > origin_rank) - (chess.square_rank(square) < origin_rank)
        f, r = chess.square_file(square) + df, chess.square_rank(square) + dr
        while 0 <= f < 8 and 0 <= r < 8:
            behind = after.piece_at(chess.square(f, r))
            if behind:
                if (behind.color == enemy and behind.piece_type != chess.PAWN
                        and VALUES[behind.piece_type] < VALUES[front.piece_type]):
                    return True
                break
            f, r = f + df, r + dr
    return False


def is_discovered(before: chess.Board, after: chess.Board, move: chess.Move) -> bool:
    """Moving the piece uncovers an attack by another one on the king or a piece."""
    color = before.turn
    enemy = not color
    for square, piece in after.piece_map().items():
        if piece.color != color or square == move.to_square or piece.piece_type not in (
                chess.BISHOP, chess.ROOK, chess.QUEEN):
            continue
        new_targets = after.attacks(square) & ~before.attacks(square)
        if any(_valuable(after, t, enemy) for t in new_targets):
            return True
    return False


def takes_hanging(before: chess.Board, move: chess.Move) -> bool:
    """The move takes a piece (not a pawn) that nothing defended."""
    if not before.is_capture(move) or before.is_en_passant(move):
        return False
    captured = before.piece_at(move.to_square)
    return bool(captured and captured.piece_type != chess.PAWN
                and not before.attackers(captured.color, move.to_square))


def is_back_rank_mate(board: chess.Board, move: chess.Move) -> bool:
    """A mate by a rook or queen on the mated king's first rank."""
    mated = board.turn
    king = board.king(mated)
    mater = board.piece_at(move.to_square)
    home = 0 if mated == chess.WHITE else 7
    return bool(king is not None and mater and mater.piece_type in (chess.ROOK, chess.QUEEN)
                and chess.square_rank(king) == home and chess.square_rank(move.to_square) == home)


def line_motifs(fen: str, ucis: List[str]) -> List[str]:
    """The motifs of the side to move in `fen` along the line `ucis` (see MOTIFS)."""
    try:
        board = chess.Board(fen)
    except ValueError:
        return []
    attacker = board.turn
    start = material(board, attacker) - material(board, not attacker)
    found = set()
    mates = False
    attacker_moves = 0
    for uci in ucis:
        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            break
        if move not in board.legal_moves:
            break
        before = board.copy(stack=False)
        mover = board.turn
        board.push(move)
        if mover == attacker:
            if attacker_moves < MAX_ATTACKER_MOVES:
                if attacker_moves == 0 and takes_hanging(before, move):
                    found.add("hanging")  # later captures are what the tactic wins
                if is_fork(board, move):
                    found.add("fork")
                if is_new_pin(before, board, move):
                    found.add("pin")
                if is_skewer(board, move):
                    found.add("skewer")
                if is_discovered(before, board, move):
                    found.add("discovered")
            if move.promotion:
                found.add("promotion")
            attacker_moves += 1
            if board.is_checkmate():
                mates = True
                found.add("back_rank" if is_back_rank_mate(board, move) else "mate")
                break
        elif board.is_checkmate():
            break  # the line turns against the side to move: no motif of theirs
    gain = material(board, attacker) - material(board, not attacker) - start
    if not mates:
        if gain < MIN_GAIN:
            found -= {"fork", "pin", "skewer", "discovered", "hanging"}
        if not found and gain >= MIN_GAIN:
            found.add("material")
    return [m for m in MOTIFS if m in found]


def error_motifs(fen: str, played_uci: str, best_line: Optional[List[str]],
                 refutation: Optional[List[str]]) -> Dict[str, List[str]]:
    """For a move played in `fen`: what the engine's best line had (`missed`) and
    what the refutation of the played move does (`allowed`)."""
    missed = line_motifs(fen, best_line or [])
    allowed: List[str] = []
    if refutation:
        board = chess.Board(fen)
        try:
            board.push_uci(played_uci)
            allowed = line_motifs(board.fen(), refutation)
        except ValueError:
            allowed = []
    return {"missed": missed, "allowed": allowed}
