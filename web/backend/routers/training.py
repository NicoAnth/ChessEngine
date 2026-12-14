"""« Find the move » attempts and the training deck of a profile.

POST /position/attempt judges a move like a game move (services/analysis.py
judge_attempt): the Rapport's key moments and the Entraînement cards use it.
The training routes read and review a profile's cards (services/training.py).
Unauthenticated, like every route: the backend only listens on 127.0.0.1.
"""
from fastapi import APIRouter, HTTPException

from ..managers.profile_manager import profile_manager
from ..schemas import AttemptRequest, MoveInsight, ReviewRequest, ReviewResponse, TrainingSession, TrainingSummary
from ..services.analysis import judge_attempt
from ..services.training import review_card, training_session, training_summary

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


@router.get("/profiles/{username}/training/session", response_model=TrainingSession)
def get_training_session(username: str):
    """Today's cards: the due ones, then today's new ones."""
    _require_profile(username)
    return training_session(username)


@router.post("/profiles/{username}/training/review", response_model=ReviewResponse)
def post_review(username: str, request: ReviewRequest):
    _require_profile(username)
    try:
        return review_card(username, request.source_key, request.ply, request.rating)
    except KeyError:
        raise HTTPException(status_code=404, detail="Card not found")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
