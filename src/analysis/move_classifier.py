"""
Chess move classification functionality.
Handles evaluation and categorization of chess moves based on various criteria.
"""

import math
from src.analysis.classifications import Classification
from src.utils import config

class MoveClassifier:
    """Classifies chess moves based on quality, complexity, and expected points model."""

    def score_to_win_probability(self, score):
        """
        Convert an engine score (in pawns) to a win probability (0.0 to 1.0).

        Args:
            score: Score value in pawns (positive for white, negative for black)

        Returns:
            Win probability as a float between 0.0 and 1.0
        """
        # Standard logistic function: P(win) = 1 / (1 + 10^(-eval/4))
        # This models chess statistics where:
        # - A score of 0.0 (equal position) = 50% win probability
        # - A score of +1.0 pawns (small advantage) ≈ 76% win probability
        # - A score of +2.0 pawns (clear advantage) ≈ 90% win probability
        # - A score of +5.0 pawns (winning advantage) ≈ 99% win probability
        return 1 / (1 + math.pow(10, -score/4))

    def is_only_good_move(self, player_move_rank, top_moves_eval_drop):
        """
        Determine if a move was the only good option in the position.

        Args:
            player_move_rank: The rank of the player's move (0 = best move)
            top_moves_eval_drop: The evaluation drop between top moves

        Returns:
            Boolean indicating if this was the only good move
        """
        # If it's not the top move, it can't be the only good move
        if player_move_rank != 0:
            return False

        # Check if alternative moves show a significant drop in evaluation
        return top_moves_eval_drop >= config.MOVE_CLASSIFICATION["only_move_eval_drop"]

    def classify_move(self, player_move_rank, position_complexity, prev_score=None,
                      score_after=None, top_moves_eval_drop=0.0, best_score=None,
                      is_opening_move=False):
        """
        Classify move based on the Expected Points model and special cases.

        Args:
            player_move_rank: rank of the played move in the engine's multipv list
                (0 = best; 3 when it is outside the list)
            position_complexity: 0-1, how close the top engine moves are
            prev_score: score before the move, player's perspective (pawns)
            score_after: score after the move, player's perspective (pawns)
            top_moves_eval_drop: gap between the engine's top two moves (pawns)
            best_score: score of the engine's best move, player's perspective
            is_opening_move: the move is still in known opening theory

        Returns:
            Tuple of (classification string, numerical quality score [0-1])
        """
        # Expected points loss: win probability after the player's move vs after the best move
        expected_points_loss = 0.0
        if player_move_rank > 0 and best_score is not None and score_after is not None:
            best_move_win_prob = self.score_to_win_probability(best_score)
            player_move_win_prob = self.score_to_win_probability(score_after)
            expected_points_loss = abs(best_move_win_prob - player_move_win_prob)

        # --- Calcul de la qualité basée sur la perte de points attendue (avec bonus complexité) ---
        if position_complexity > 0.5:
            complexity_factor = position_complexity * 0.4
            adjusted_loss = expected_points_loss * (1.0 - complexity_factor)
        else:
            adjusted_loss = expected_points_loss
        quality = max(0.0, min(1.0, 1.0 - adjusted_loss)) # Qualité basée sur la perte AJUSTÉE

        # 1. Cas spécial : Coup Théorique ("Théorie" prime sur les autres classifications)
        if is_opening_move:
            return Classification.THEORY, quality

        # 2. Cas spécial : Super coup (seul bon coup dans une position complexe)
        if prev_score is not None and score_after is not None and player_move_rank <= 1:
            if self.is_only_good_move(player_move_rank, top_moves_eval_drop) and position_complexity > 0.7:
                return Classification.SUPER, quality

        # 3. Classification Générale, sur la perte de points attendue NON ajustée
        loss_thresholds = config.MOVE_CLASSIFICATION
        if player_move_rank == 0: # Meilleur coup (non théorique)
            classification = Classification.BEST
        elif expected_points_loss <= loss_thresholds["excellent_threshold"]:
            classification = Classification.EXCELLENT
        elif expected_points_loss <= loss_thresholds["bon_coup_threshold"]:
            classification = Classification.GOOD
        elif expected_points_loss <= loss_thresholds["imprecision_threshold"]:
            classification = Classification.INACCURACY
        elif expected_points_loss <= loss_thresholds["erreur_threshold"]:
            classification = Classification.MISTAKE
        else:
            classification = Classification.BLUNDER

        return classification, quality
