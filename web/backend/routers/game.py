from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
import io
import logging
import chess
import chess.pgn
from typing import Dict, Any, List

from ..schemas import (
    GameResponse, MoveRequest, MoveResponse, ImportPgnRequest,
    ImportPgnResponse, AnalysisResponse, BatchImportRequest
)
from ..managers.game_manager import game_manager
from ..managers.engine_manager import EngineManager
from ..managers.batch_manager import batch_manager
from ..services.analysis import (
    LIVE_DEPTH,
    MATE_SCORE,
    compute_move_insight,
    analyze_pgn,
    parse_games,
    replay_and_snapshot,
    snapshot_fens,
    build_one_insight,
    build_evaluations,
    iter_analyze_fens,
)
from ..services.importer import (
    sse,
    clean_headers,
    display_headers,
    game_stats,
    turn_name,
    finalize_import,
)

logger = logging.getLogger(__name__)

router = APIRouter()


def _move_result(game, success: bool, message=None, played_uci=None) -> Dict[str, Any]:
    return {
        "success": success,
        "fen": game.board.fen(),
        "is_check": game.is_check(),
        "is_checkmate": game.is_checkmate(),
        "message": message,
        "played_uci": played_uci,
    }


def _play_and_analyse(session_id: str, game, move: chess.Move) -> None:
    """Push a legal move and record its insight (a failed insight is logged, not fatal)."""
    board_before = game.board.copy()
    side = "White" if game.board.turn == chess.WHITE else "Black"
    game.make_move(move)
    try:
        insight = compute_move_insight(game, move, board_before, side)
        game_manager.append_move_evaluation(session_id, insight)
    except Exception as insight_error:
        logger.warning("Insight computation failed: %s", insight_error)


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
    game = game_manager.get_game(request.session_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game session not found")

    try:
        move = chess.Move.from_uci(request.uci)
    except ValueError:
        return _move_result(game, False, "Invalid UCI format")
    if move not in game.board.legal_moves:
        return _move_result(game, False, "Illegal move")

    _play_and_analyse(request.session_id, game, move)
    return _move_result(game, True, played_uci=request.uci)


@router.post("/game/bestmove", response_model=MoveResponse)
def play_best_move(request: MoveRequest):
    game = game_manager.get_game(request.session_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game session not found")

    engine_instance = EngineManager.get_instance()
    if not engine_instance:
        raise HTTPException(status_code=503, detail="Chess engine not available")

    try:
        best_move = engine_instance.get_best_move(game.board, depth=LIVE_DEPTH)
        if not best_move or best_move not in game.board.legal_moves:
            return _move_result(game, False, "Engine could not find a legal move")
        _play_and_analyse(request.session_id, game, best_move)
        return _move_result(game, True, f"Engine played {best_move.uci()}", best_move.uci())
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/game/analyze", response_model=AnalysisResponse)
def analyze_game(request: MoveRequest):
    game = game_manager.get_game(request.session_id)
    if not game:
        raise HTTPException(status_code=404, detail="Game session not found")

    engine_instance = EngineManager.get_instance()
    if not engine_instance:
        raise HTTPException(status_code=503, detail="Chess engine not available")

    try:
        info = engine_instance.analyze_position(game.board, depth=LIVE_DEPTH)
        score_str = "0.00"

        pov_score = info.get("score")
        if pov_score is not None:
            white_score = pov_score.white()
            mate = white_score.mate()
            if mate is not None:
                score_str = f"#{mate}"
            else:
                cp = white_score.score(mate_score=MATE_SCORE)
                if cp is not None:
                    score_str = f"{cp / 100:.2f}"

        pv = info.get("pv")
        best_move = pv[0].uci() if pv else ""

        return {
            "score": score_str,
            "best_move": best_move,
            "depth": info.get("depth", 0),
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/game/import", response_model=ImportPgnResponse)
def import_pgn_game(request: ImportPgnRequest):
    session = game_manager.get_session(request.session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game session not found")
    parsed = _parse_single_pgn(request.pgn)

    # Parallel analysis: phase 1 sequential replay (freezes opening context) →
    # phase 2 concurrent analysis on the engine pool → phase 3 in-order rebuild.
    try:
        imported_game, evaluations = analyze_pgn(parsed)
    except ValueError as illegal:
        raise HTTPException(status_code=400, detail=f"Illegal move in PGN: {illegal}")

    headers = clean_headers(parsed)
    finalize_import(session, imported_game, evaluations, headers, request.profile_username)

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
        pool = EngineManager.get_pool()
        total_moves = len(snapshots)
        analyses: Dict[str, Any] = {}
        evaluations: List[Any] = [None] * total_moves
        next_move = 0

        if pool is not None:
            completed = iter_analyze_fens(pool, snapshot_fens(snapshots))
        else:
            # No engine: every unique position "resolves" instantly to None (degraded).
            uniq = list(dict.fromkeys(snapshot_fens(snapshots)))
            completed = ((fen, None, i + 1, len(uniq)) for i, fen in enumerate(uniq))

        for fen, info, _done, _total in completed:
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

        finalize_import(session, imported_game, evaluations, headers, request.profile_username)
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

    def event_stream():
        total = len(parsed_games)
        batch_id = batch_manager.create()
        yield sse({"type": "batch_start", "batch_id": batch_id, "total_games": total})

        for i, parsed in enumerate(parsed_games):
            headers = clean_headers(parsed)
            label = f"{headers.get('White', '?')} – {headers.get('Black', '?')}"

            # Phase 1: replay (skip-and-continue on an illegal game).
            try:
                imported_game, snapshots = replay_and_snapshot(parsed)
            except ValueError as illegal:
                yield sse({"type": "game_error", "index": i, "label": label,
                           "message": f"Illegal move: {illegal}"})
                continue

            fens = snapshot_fens(snapshots)
            pos_total = len(dict.fromkeys(fens))
            yield sse({"type": "batch_progress", "game_current": i + 1, "game_total": total,
                       "game_label": label, "move_current": 0, "move_total": pos_total})

            # Phase 2: analyse this game's positions on the pool, streaming progress.
            pool = EngineManager.get_pool()
            analyses: Dict[str, Any] = {}
            if pool is not None:
                for fen, info, done, _t in iter_analyze_fens(pool, fens):
                    analyses[fen] = info
                    yield sse({"type": "batch_progress", "game_current": i + 1, "game_total": total,
                               "game_label": label, "move_current": done, "move_total": pos_total})

            evaluations = build_evaluations(snapshots, analyses)

            # Each analysed game becomes its own session -> reuses the review UI as-is.
            sid = game_manager.create_game()
            stats = finalize_import(game_manager.get_session(sid), imported_game,
                                    evaluations, headers, profile_username)

            # Use the last *theoretical* opening (the current one is None once the
            # game leaves book), matching the /insights endpoint.
            opening = (
                imported_game.opening_detector.get_last_theoretical_move_opening()
                or imported_game.get_current_opening()
                or {}
            )
            summary = {
                "index": i,
                "session_id": sid,
                "white": headers.get("White", "?"),
                "black": headers.get("Black", "?"),
                "result": headers.get("Result", "*"),
                "date": headers.get("Date", ""),
                "eco": opening.get("eco", ""),
                "opening": opening.get("name", ""),
                "moves": len(evaluations),
                "white_accuracy": stats["white_stats"].get("accuracy"),
                "black_accuracy": stats["black_stats"].get("accuracy"),
                "fen": imported_game.board.fen(),
            }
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


@router.get("/game/batch/{batch_id}")
def get_batch(batch_id: str):
    batch = batch_manager.get(batch_id)
    if batch is None:
        raise HTTPException(status_code=404, detail="Batch not found")
    return batch


@router.get("/game/{session_id}/insights")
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
    }
