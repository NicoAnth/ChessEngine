from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
import os
import logging
from contextlib import asynccontextmanager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

# Always run as a module from the repo root (python -m uvicorn web.backend.main:app):
# the package uses relative imports, so running this file as a script cannot work.
from .config import PROJECT_ROOT
from .managers.engine_manager import EngineManager
from .routers import game, profiles, engine, training

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: pre-initialize the single live-analysis engine. The concurrent pool
    # used for PGN import is built lazily on first import (EngineManager.get_pool).
    EngineManager.get_instance()
    yield
    # Shutdown: quit every Stockfish process (single instance + pool).
    EngineManager.shutdown()


app = FastAPI(title="ChessEngine Web API", lifespan=lifespan)

# Configure CORS — origines explicites (surchargeables via CORS_ORIGINS, separees
# par des virgules). Le combo '*' + credentials est interdit par la spec CORS et
# inutile ici (l'API n'utilise pas de cookies).
ALLOWED_ORIGINS = os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Every API route lives under /api (the rest of the URL space is the UI).
API_PREFIX = "/api"
app.include_router(game.router, prefix=API_PREFIX)
app.include_router(profiles.router, prefix=API_PREFIX)
app.include_router(engine.router, prefix=API_PREFIX)
app.include_router(training.router, prefix=API_PREFIX)


@app.get(f"{API_PREFIX}/health")
def health():
    return {"status": "ok", "message": "ChessEngine API is running"}


# ── Serve the built frontend (mono-process: one server for API + UI) ──
# Registered AFTER the routers so it never shadows /api or /docs. A single
# catch-all serves real build files (assets, images) and otherwise falls back to
# index.html so the SPA can handle the route — except under /api, where an unknown
# path is a real 404 (a typo in an API call must not look like a success). No-op
# until the frontend is built (web/frontend/dist).
_DIST = (PROJECT_ROOT / "web" / "frontend" / "dist").resolve()
if _DIST.exists():

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = (_DIST / full_path).resolve()
        if full_path and candidate.is_relative_to(_DIST) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_DIST / "index.html")


if __name__ == "__main__":
    import uvicorn
    # Bind to localhost by default: the API is unauthenticated (single-user,
    # local use). Override HOST only if you knowingly expose it AND add auth.
    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=8000)
