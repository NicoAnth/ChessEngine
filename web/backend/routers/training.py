"""« Find the move » attempts and the training deck of a profile.

POST /position/attempt judges a move like a game move (services/analysis.py
judge_attempt): the Rapport's key moments and the Entraînement cards use it.
The training routes read a profile's deck (overview, sessions, by theme) and
review its cards (services/training.py, services/diagnosis.py).
Unauthenticated, like every route: the backend only listens on 127.0.0.1.
"""
from typing import Optional

from fastapi import APIRouter, HTTPException

from ..managers.profile_manager import profile_manager
from ..schemas import (
    AttemptRequest, MoveInsight, ReviewRequest, ReviewResponse, TrainingOverview, TrainingSession, TrainingSummary,
)
from ..services.analysis import judge_attempt
from ..services.diagnosis import THEME_ORDER
from ..services.training import review_card, training_overview, training_session, training_summary

router = APIRouter()


def _require_profile(username: str) -> None:
    if not profile_manager.get_profile(username):
        raise HTTPException(status_code=404, detail="Profile not found")


@router.post("/position/attempt", response_model=MoveInsight)
def attempt_move(request: AttemptRequest):
    """The insight of playing `uci` in `fen` (classification, scores, engine lines)."""
    try:
        insight = judge_attempt(request.fen, request.uci)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if insight is None:
        raise HTTPException(status_code=503, detail="Moteur Stockfish indisponible")
    return insight


@router.get("/profiles/{username}/training", response_model=TrainingSummary)
def get_training_summary(username: str):
    _require_profile(username)
    return training_summary(username)


@router.get("/profiles/{username}/training/overview", response_model=TrainingOverview)
def get_training_overview(username: str):
    """The deck, its themes, the diagnosis, the conversion of winning positions, the progress."""
    _require_profile(username)
    return training_overview(username)


@router.get("/profiles/{username}/training/session", response_model=TrainingSession)
def get_training_session(username: str, theme: Optional[str] = None):
    """Today's cards (the due ones, then today's new ones), or one theme's cards."""
    _require_profile(username)
    if theme and theme not in THEME_ORDER:
        raise HTTPException(status_code=400, detail=f"Unknown theme '{theme}'")
    return training_session(username, theme=theme)


@router.post("/profiles/{username}/training/review", response_model=ReviewResponse)
def post_review(username: str, request: ReviewRequest):
    _require_profile(username)
    try:
        return review_card(username, request.source_key, request.ply, request.rating)
    except KeyError:
        raise HTTPException(status_code=404, detail="Card not found")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
