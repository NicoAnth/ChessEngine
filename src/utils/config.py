"""
Analysis configuration for the chess engine core (shared with the web backend).

Single source of truth for every engine / classification constant: the web
services read these values instead of hardcoding their own. UI-free on purpose
(no colors/fonts) so it can be imported anywhere.
"""
import os

# Engine analysis settings
ENGINE_ANALYSIS = {
    "analysis_depth": 16,         # Move insights + PGN/batch import (the reference analysis)
    "live_depth": 15,             # Live endpoints: engine move (/game/bestmove), eval (/game/analyze)
    "multipv": 3,                 # Number of alternative moves to consider
    "line_plies": 8,              # Plies kept of each engine line (best lines, refutation)
    "mate_score": 10000,          # Centipawn value assigned to a forced mate
    "engine_threads_per_instance": 1,  # threads used by each Stockfish instance
    "hash_mb": int(os.environ.get("STOCKFISH_HASH_MB", "64")),  # transposition table size per instance
    # Concurrent Stockfish instances for batch/parallel analysis. Default tuned for
    # a 6-physical-core CPU (leave a core for the OS + event loop); override via env.
    "pool_size": max(1, int(os.environ.get("POOL_SIZE", "6"))),
}

# Expected Points move classification thresholds (loss of expected points).
# Note: "Meilleur coup" is decided by rank == 0 and "Grosse erreur" is the
# fallback (else), so neither has a threshold key here.
MOVE_CLASSIFICATION = {
    "excellent_threshold": 0.02,
    "bon_coup_threshold": 0.05,
    "imprecision_threshold": 0.10,
    "erreur_threshold": 0.20,
    "only_move_eval_drop": 0.4,              # for "only good move" detection ("Super coup")
}
