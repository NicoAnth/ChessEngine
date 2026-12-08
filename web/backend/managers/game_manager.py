import uuid
from typing import Dict, Optional, List, Any
from src.core.chess_game import ChessGame

class GameManager:
    def __init__(self):
        self.games: Dict[str, Dict[str, Any]] = {}

    def create_game(self) -> str:
        session_id = str(uuid.uuid4())
        self.games[session_id] = {
            "game": ChessGame(),
            "move_evaluations": [],
            "headers": {},
            "score_cache": {},  # fen -> multipv analysis (see services.analysis.analyse_position_cached)
        }
        return session_id

    def get_session(self, session_id: str) -> Optional[Dict[str, Any]]:
        return self.games.get(session_id)

    def get_game(self, session_id: str) -> Optional[ChessGame]:
        session = self.get_session(session_id)
        if not session:
            return None
        return session["game"]

# Global instance
game_manager = GameManager()
