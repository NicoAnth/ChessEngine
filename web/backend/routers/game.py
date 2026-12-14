from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
import io
import logging
import chess
import chess.pgn
from typing import Dict, Any, List, Optional

from ..schemas import (
    GameResponse, SessionRequest, MoveRequest, MoveResponse, UndoResponse,
    ImportPgnRequest, ImportPgnResponse, AnalysisResponse, BatchImportRequest,
    GameInsightsResponse, BatchGameSummary, BatchResponse,
)
from ..managers.game_manager import game_manager
from ..managers.engine_manager import EngineManager
from ..managers.batch_manager import batch_manager
from ..services.analysis import (
    LIVE_DEPTH,
    analyse_position_cached,
    position_eval,
    compute_move_insight,
    analyze_pgn,
    parse_games,
    replay_and_snapshot,
    snapshot_fens,
    build_one_insight,
    iter_analyze_fens,
)
from ..services.importer import (
    GameAnalysis,
    sse,
    clean_headers,
    display_headers,
    game_stats,
    turn_name,
    finalize_import,
)
from ..services.clock import game_time_summaries
from ..services.game_report import game_report
from ..services.key_moments import game_key_moments

logger = logging.getLogger(__name__)

router = APIRouter()


def _session_or_404(session_id: str) -> Dict[str, Any]:
    session = game_manager.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game session not found")
    return session


def _move_result(game, success: bool, message=None, played_uci=None, analysis=None) -> Dict[str, Any]:
    return {
        "success": success,
        "fen": game.board.fen(),
        "is_check": game.is_check(),
        "is_checkmate": game.is_checkmate(),
        "message": message,
        "played_uci": played_uci,
        "analysis": analysis,
    }


def _play_and_analyse(session: Dict[str, Any], move: chess.Move) -> Optional[Dict[str, Any]]:
    """Push a legal move, record its insight (a failed insight is logged, not fatal)
    and return the eval of the new position (None if unavailable)."""
    game = session["game"]
    board_before = game.board.copy()
    side = "White" if game.board.turn == chess.WHITE else "Black"
    game.make_move(move)
    try:
        insight = compute_move_insight(game, move, board_before, side, session["score_cache"])
        session["move_evaluations"].append(insight)
    except Exception as insight_error:
        logger.warning("Insight computation failed: %s", insight_error)
    after = session["score_cache"].get(game.board.fen())
    return position_eval(after) if after else None


def _require_pool():
    """The engine pool every import runs on, or a 503 (no analysis without Stockfish)."""
    pool = EngineManager.get_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Moteur Stockfish indisponible : import impossible")
    return pool


def _parse_single_pgn(pgn: str):
    """Parse the first game of a PGN or raise a 400."""
    pgn_text = (pgn or "").strip()
    if not pgn_text:
        raise HTTPException(status_code=400, detail="PGN content is empty")
    try:
        parsed = chess.pgn.read_game(io.StringIO(pgn_text))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid PGN: {e}")
    if parsed is None:
        raise HTTPException(status_code=400, detail="Unable to parse PGN")
    return parsed


@router.post("/game/new", response_model=GameResponse)
def create_new_game():
    session_id = game_manager.create_game()
    game = game_manager.get_game(session_id)
    return {
        "session_id": session_id,
        "fen": game.board.fen(),
        "turn": turn_name(game.board),
        "is_game_over": game.board.is_game_over(),
    }


@router.post("/game/move", response_model=MoveResponse)
def make_move(request: MoveRequest):
    session = _session_or_404(request.session_id)
    game = session["game"]

    try:
        move = chess.Move.from_uci(request.uci)
    except ValueError:
        return _move_result(game, False, "Invalid UCI format")
    if move not in game.board.legal_moves:
        return _move_result(game, False, "Illegal move")

    analysis = _play_and_analyse(session, move)
    return _move_result(game, True, played_uci=request.uci, analysis=analysis)


@router.post("/game/undo", response_model=UndoResponse)
def undo_move(request: SessionRequest):
    """Take back the last move server-side too (board, opening state, its insight)."""
    session = _session_or_404(request.session_id)
    game = session["game"]
    undone = game.undo_move()
    del session["move_evaluations"][len(game.board.move_stack):]
    return {
        "fen": game.board.fen(),
        "turn": turn_name(game.board),
        "is_game_over": game.board.is_game_over(),
        "undone_uci": undone.uci() if undone else None,
    }


@router.post("/game/bestmove", response_model=MoveResponse)
def play_best_move(request: SessionRequest):
    session = _session_or_404(request.session_id)
    game = session["game"]

    engine_instance = EngineManager.get_instance()
    if not engine_instance:
        raise HTTPException(status_code=503, detail="Chess engine not available")

    try:
        best_move = engine_instance.get_best_move(game.board, depth=LIVE_DEPTH)
        if not best_move or best_move not in game.board.legal_moves:
            return _move_result(game, False, "Engine could not find a legal move")
        analysis = _play_and_analyse(session, best_move)
        return _move_result(game, True, f"Engine played {best_move.uci()}", best_move.uci(), analysis)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/game/analyze", response_model=AnalysisResponse)
def analyze_game(request: SessionRequest):
    """Eval of the session's current position (served from the session cache when
    a move or an import already analysed it)."""
    session = _session_or_404(request.session_id)
    try:
        analysis = analyse_position_cached(session["game"].board, session["score_cache"])
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    if analysis is None:
        raise HTTPException(status_code=503, detail="Chess engine not available")
    return position_eval(analysis)


@router.post("/game/import", response_model=ImportPgnResponse)
def import_pgn_game(request: ImportPgnRequest):
    session = game_manager.get_session(request.session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game session not found")
    parsed = _parse_single_pgn(request.pgn)
    _require_pool()

    # Parallel analysis: phase 1 sequential replay (freezes opening context) →
    # phase 2 concurrent analysis on the engine pool → phase 3 in-order rebuild.
    try:
        imported_game, evaluations, analyses = analyze_pgn(parsed)
    except ValueError as illegal:
        raise HTTPException(status_code=400, detail=f"Illegal move in PGN: {illegal}")

    headers = clean_headers(parsed)
    finalize_import(session, imported_game, evaluations, headers, request.profile_username, analyses)

    return {
        "success": True,
        "fen": imported_game.board.fen(),
        "turn": turn_name(imported_game.board),
        "is_game_over": imported_game.board.is_game_over(),
        "imported_moves": len(evaluations),
        "headers": display_headers(headers),
        "message": "PGN imported successfully",
    }


# ── SSE streaming import ──

@router.post("/game/import/stream")
def import_pgn_stream(request: ImportPgnRequest):
    """Stream analysis progress via Server-Sent Events while importing a PGN."""
    session = game_manager.get_session(request.session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game session not found")
    parsed = _parse_single_pgn(request.pgn)
    headers = clean_headers(parsed)
    pool = _require_pool()

    def event_stream():
        # Phase 1 (sequential): replay + freeze each ply's opening context.
        try:
            imported_game, snapshots = replay_and_snapshot(parsed)
        except ValueError as illegal:
            yield sse({"type": "error", "message": f"Illegal move: {illegal}"})
            return

        # Phase 2 (parallel): analyse the unique positions on the engine pool and,
        # as each completes, emit every move that just became "ready" (both its
        # before/after positions analysed) — in move order, with classification, so
        # the progress bar stays smooth AND informative. We never yield from a worker
        # thread: the as_completed loop runs in this (the generator's) thread.
        total_moves = len(snapshots)
        analyses: Dict[str, Any] = {}
        evaluations: List[Any] = [None] * total_moves
        next_move = 0

        for fen, info, _done, _total in iter_analyze_fens(pool, snapshot_fens(snapshots)):
            analyses[fen] = info
            while next_move < total_moves:
                s = snapshots[next_move]
                if s["before_fen"] not in analyses or s["after_fen"] not in analyses:
                    break
                insight = build_one_insight(s, analyses)
                evaluations[next_move] = insight
                yield sse({"type": "progress", "current": next_move + 1, "total": total_moves,
                           "side": s["side"], "san": insight.get("san", ""),
                           "classification": insight.get("classification", "")})
                next_move += 1

        # Safety net: build any move not yet flushed (shouldn't happen once every FEN
        # has been processed, since all positions are then available).
        while next_move < total_moves:
            evaluations[next_move] = build_one_insight(snapshots[next_move], analyses)
            next_move += 1

        finalize_import(session, imported_game, evaluations, headers, request.profile_username, analyses)
        yield sse({
            "type": "done",
            "success": True,
            "fen": imported_game.board.fen(),
            "turn": turn_name(imported_game.board),
            "is_game_over": imported_game.board.is_game_over(),
            "imported_moves": len(evaluations),
            "headers": display_headers(headers),
        })

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ── Batch import: analyse many games at once over the engine pool ──

@router.post("/game/batch/import/stream")
def import_batch_stream(request: BatchImportRequest):
    """Analyse a whole set of games (a multi-game PGN and/or a list of PGNs) in one go,
    streaming progress per game. Each analysed game becomes its own session so the
    review UI can reopen it; a per-game failure is skipped, not fatal. Games are
    analysed one after another, each saturating the engine pool."""
    sources: List[str] = []
    if request.pgns:
        sources.extend(request.pgns)
    if request.pgn:
        sources.append(request.pgn)

    parsed_games: List[Any] = []
    for src in sources:
        parsed_games.extend(parse_games(src or ""))

    if not parsed_games:
        raise HTTPException(status_code=400, detail="No game found in the provided PGN")

    profile_username = request.profile_username
    pool = _require_pool()

    def event_stream():
        total = len(parsed_games)
        batch_id = batch_manager.create()
        yield sse({"type": "batch_start", "batch_id": batch_id, "total_games": total})

        for i, parsed in enumerate(parsed_games):
            headers = clean_headers(parsed)
            label = f"{headers.get('White', '?')} – {headers.get('Black', '?')}"

            # Phase 1: replay (skip-and-continue on an illegal game).
            try:
                analysis = GameAnalysis(pool, parsed)
            except ValueError as illegal:
                yield sse({"type": "game_error", "index": i, "label": label,
                           "message": f"Illegal move: {illegal}"})
                continue

            pos_total = analysis.position_total
            yield sse({"type": "batch_progress", "game_current": i + 1, "game_total": total,
                       "game_label": label, "move_current": 0, "move_total": pos_total})

            # Phase 2: analyse this game's positions on the pool, streaming progress.
            for done, _t in analysis.run():
                yield sse({"type": "batch_progress", "game_current": i + 1, "game_total": total,
                           "game_label": label, "move_current": done, "move_total": pos_total})

            imported_game = analysis.game
            evaluations = analysis.evaluations

            # Each analysed game becomes its own session -> reuses the review UI as-is.
            sid = game_manager.create_game()
            stats = finalize_import(game_manager.get_session(sid), imported_game,
                                    evaluations, headers, profile_username, analysis.analyses)

            # Use the last *theoretical* opening (the current one is None once the
            # game leaves book), matching the /insights endpoint.
            opening = (
                imported_game.opening_detector.get_last_theoretical_move_opening()
                or imported_game.get_current_opening()
                or {}
            )
            summary = BatchGameSummary(
                index=i,
                session_id=sid,
                white=headers.get("White", "?"),
                black=headers.get("Black", "?"),
                result=headers.get("Result", "*"),
                date=headers.get("Date", ""),
                eco=opening.get("eco", ""),
                opening=opening.get("name", ""),
                moves=len(evaluations),
                white_accuracy=stats["white_stats"].get("accuracy"),
                black_accuracy=stats["black_stats"].get("accuracy"),
                fen=imported_game.board.fen(),
            ).model_dump()
            batch_manager.add_game(batch_id, summary)
            yield sse({"type": "game_done", "index": i, "summary": summary})

        batch_manager.finish(batch_id)
        analyzed = len(batch_manager.get(batch_id)["games"])
        yield sse({"type": "done", "batch_id": batch_id, "total_games": total, "analyzed": analyzed})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/game/batch/{batch_id}", response_model=BatchResponse)
def get_batch(batch_id: str):
    batch = batch_manager.get(batch_id)
    if batch is None:
        raise HTTPException(status_code=404, detail="Batch not found")
    return batch


@router.get("/game/{session_id}/insights", response_model=GameInsightsResponse)
def get_game_insights(session_id: str):
    session = game_manager.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game session not found")
    game = session["game"]
    move_evaluations = session["move_evaluations"]

    eval_chart = []
    for i, ev in enumerate(move_evaluations):
        score = ev.get("score_after", 0.0)
        if ev.get("side") == "Black":
            score = -score
        eval_chart.append({"ply": i + 1, "score": round(float(score), 2)})

    stats = game_stats(move_evaluations)
    times = game_time_summaries(move_evaluations, session.get("headers", {}).get("TimeControl"))
    return {
        "initial_fen": game.board.root().fen(),
        "opening": game.get_current_opening(),
        "last_opening": game.opening_detector.get_last_theoretical_move_opening(),
        "moves": move_evaluations,
        "white_stats": stats["white_stats"],
        "black_stats": stats["black_stats"],
        "headers": display_headers(session.get("headers", {})),
        "eval_chart": eval_chart,
        "difficulty": stats["difficulty"],
        "key_moments": game_key_moments(move_evaluations),
        "white_time": times["white"],
        "black_time": times["black"],
        "report": game_report(move_evaluations, session.get("headers", {})),
    }
