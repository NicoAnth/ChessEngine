"""
Core chess game functionality.
Manages the game state, moves, and board representation.
"""

import chess
from src.analysis.opening_detector import OpeningDetector

class ChessGame:
    """Manages the chess game state and move logic."""

    def __init__(self):
        """Initialize a new chess game."""
        self.opening_detector = OpeningDetector()
        self.reset()

    def reset(self):
        """Reset the game to starting position."""
        self.board = chess.Board()
        self.last_move = None
        self.opening_detector.reset()
        self.current_opening = None  # Store current detected opening

    def make_move(self, move):
        """
        Make a move on the board.

        Args:
            move: A chess.Move object

        Returns:
            True if the move was made, False if illegal
        """
        if move in self.board.legal_moves:
            self.board.push(move)
            self.last_move = move

            # Detect opening after move is made
            self.detect_opening()

            return True
        return False

    def undo_move(self):
        """Take back the last move. The opening state is rebuilt by replaying the
        remaining moves, so 'last theoretical move' stays exact.

        Returns:
            The undone chess.Move, or None if there was nothing to undo
        """
        if not self.board.move_stack:
            return None
        remaining = self.board.move_stack[:-1]
        undone = self.board.move_stack[-1]
        self.board = self.board.root()  # copy of the starting position, no history
        self.last_move = None
        self.opening_detector.reset()
        self.current_opening = None
        for move in remaining:
            self.make_move(move)
        return undone

    def is_check(self):
        """Check if the current side is in check."""
        return self.board.is_check()

    def is_checkmate(self):
        """Check if the current position is checkmate."""
        return self.board.is_checkmate()

    def detect_opening(self):
        """
        Detect the current chess opening based on the move sequence.

        Returns:
            dict: Opening information with 'eco' and 'name' if detected, None otherwise
        """
        self.current_opening = self.opening_detector.detect_opening(self.board)
        return self.current_opening

    def get_current_opening(self):
        """
        Get the current detected opening.

        Returns:
            dict: Opening information with 'eco' and 'name' if detected, None otherwise
        """
        return self.current_opening
