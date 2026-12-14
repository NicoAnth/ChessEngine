"""
Profile CRUD, Chess.com / Lichess linking and profile sync.

⚠️ These endpoints are UNAUTHENTICATED: anyone who can reach the API can list,
read or DELETE any profile. This is only acceptable because the backend is meant
to run on localhost for a single user (it binds 127.0.0.1). Do NOT expose it to
the network without adding authentication and per-user scoping.
"""
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from typing import Any, Dict, List, Optional

from ..schemas import (
    ProfileSummary, CreateProfileRequest, ProfileDetailsResponse,
    LinkChessComRequest, LinkLichessRequest, ExternalGame, SyncRequest, ProfileStatsResponse,
    OpenStoredGameRequest, OpenStoredGameResponse,
)
from ..managers.engine_manager import EngineManager
from ..managers.game_manager import game_manager
from ..managers.profile_manager import format_time_control, profile_manager
from ..services.chesscom import ChessComService
from ..services.importer import restore_stored_game, sse
from ..services.lichess import LichessService
from ..services.online import ExternalServiceError
from ..services.profile_stats import CADENCE_LABEL, PLATFORM_LABEL, profile_stats
from ..services.profile_sync import run_sync, sync_registry

router = APIRouter()


def _profile_or_404(username: str) -> Dict[str, Any]:
    profile = profile_manager.get_profile(username)
    if not profile:
        raise HTTPException(status_code=404, detail="Local profile not found")
    return profile


def _for_display(username: str, games: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Online games as the « Parties » list shows them: readable time control, and
    whether the profile already has each one."""
    known = profile_manager.known_source_keys(username)
    for game in games:
        game["analysed"] = game.get("source_key") in known
        game["time_control"] = format_time_control(game.get("time_control"))
    return games


@router.get("/profiles", response_model=List[ProfileSummary])
def list_profiles():
    return profile_manager.list_profiles()

@router.post("/profiles", response_model=ProfileSummary)
def create_profile(request: CreateProfileRequest):
    try:
        return profile_manager.create_profile(request.username)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.delete("/profiles/{username}")
def delete_profile(username: str):
    if profile_manager.delete_profile(username):
        return {"message": f"Profile '{username}' deleted"}
    raise HTTPException(status_code=404, detail="Profile not found")

@router.get("/profiles/{username}", response_model=ProfileDetailsResponse)
def get_profile(username: str):
    data = profile_manager.get_profile_with_stats(username)
    if not data:
        raise HTTPException(status_code=404, detail="Profile not found")
    return data

@router.get("/profiles/{username}/stats", response_model=ProfileStatsResponse)
def get_profile_stats(
    username: str,
    days: Optional[int] = Query(default=None, ge=1, le=36500),
    cadence: Optional[str] = None,
    platform: Optional[str] = None,
):
    """The owner's statistics over the last `days` days (all games when omitted),
    for one cadence and one platform (all when omitted)."""
    profile = profile_manager.load_profile(username)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found")
    if cadence and cadence not in CADENCE_LABEL:
        raise HTTPException(status_code=400, detail=f"Unknown cadence '{cadence}'")
    if platform and platform not in PLATFORM_LABEL:
        raise HTTPException(status_code=400, detail=f"Unknown platform '{platform}'")
    return profile_stats(profile, days=days, cadence=cadence, platform=platform)

@router.post("/profiles/{username}/games/open", response_model=OpenStoredGameResponse)
def open_stored_game(username: str, request: OpenStoredGameRequest):
    """A new session holding a profile game rebuilt from its stored moves: it opens
    at once, without analysing the game again (only games whose moves are stored)."""
    _profile_or_404(username)
    stored = profile_manager.moves.load_game(username, request.source_key)
    if stored is None:
        raise HTTPException(status_code=404, detail="Les coups de cette partie ne sont pas enregistrés")
    session_id = game_manager.create_game()
    try:
        restore_stored_game(game_manager.get_session(session_id), stored)
    except ValueError as e:
        raise HTTPException(status_code=500, detail=str(e))
    return {"session_id": session_id}

@router.put("/profiles/{username}/link/chesscom", response_model=Dict[str, str])
def link_chesscom_profile(username: str, request: LinkChessComRequest):
    _profile_or_404(username)
    if not ChessComService.validate_user(request.chesscom_username):
        raise HTTPException(status_code=400, detail=f"Chess.com user '{request.chesscom_username}' not found")
    profile_manager.update_profile(username, {"chesscom_username": request.chesscom_username})
    return {"message": f"Successfully linked Chess.com user '{request.chesscom_username}'"}

@router.get("/profiles/{username}/chesscom/games", response_model=List[ExternalGame])
def get_chesscom_games(username: str, limit: int = 50):
    account = _profile_or_404(username).get("chesscom_username")
    if not account:
        raise HTTPException(status_code=400, detail="Profile is not linked to Chess.com")
    try:
        games = ChessComService.get_recent_games(account, limit=limit)
    except ExternalServiceError as e:
        raise HTTPException(status_code=502, detail=str(e))
    return _for_display(username, games)

@router.put("/profiles/{username}/link/lichess", response_model=Dict[str, str])
def link_lichess_profile(username: str, request: LinkLichessRequest):
    _profile_or_404(username)
    if not LichessService.validate_user(request.lichess_username):
        raise HTTPException(status_code=400, detail=f"Lichess user '{request.lichess_username}' not found")
    profile_manager.update_profile(username, {"lichess_username": request.lichess_username})
    return {"message": f"Successfully linked Lichess user '{request.lichess_username}'"}

@router.get("/profiles/{username}/lichess/games", response_model=List[ExternalGame])
def get_lichess_games(username: str, limit: int = 50):
    account = _profile_or_404(username).get("lichess_username")
    if not account:
        raise HTTPException(status_code=400, detail="Profile is not linked to Lichess")
    try:
        games = LichessService.get_recent_games(account, limit=limit)
    except ExternalServiceError as e:
        raise HTTPException(status_code=502, detail=str(e))
    return _for_display(username, games)


# ── Sync: analyse the linked accounts' games the profile does not have yet ──

@router.post("/profiles/{username}/sync/stream")
def sync_profile_stream(username: str, request: SyncRequest):
    """Stream a profile sync as Server-Sent Events (see services/profile_sync.run_sync
    for the events). Starting a sync stops the one already running for the profile."""
    profile = _profile_or_404(username)
    if not profile.get("chesscom_username") and not profile.get("lichess_username"):
        raise HTTPException(status_code=400, detail="Profile has no linked Chess.com or Lichess account")
    pool = EngineManager.get_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Moteur Stockfish indisponible : synchronisation impossible")
    stop = sync_registry.start(username)

    def event_stream():
        try:
            for event in run_sync(username, request.limit, pool, stop):
                yield sse(event)
        finally:
            sync_registry.finish(username, stop)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

@router.delete("/profiles/{username}/sync")
def cancel_sync(username: str):
    """Stop the running sync of the profile (the games already analysed stay)."""
    return {"cancelled": sync_registry.cancel(username)}
