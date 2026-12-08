import os
from pathlib import Path

# --- Path Configuration ---
# Repo root (web/backend/__init__.py already puts it on sys.path for `import src...`).
PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent

# --- Engine Configuration ---
# Chemin du binaire Stockfish, surchargeable via la variable d'environnement
# STOCKFISH_PATH. Le defaut ci-dessous est specifique a la machine de dev et ne
# sert que de fallback.
DEFAULT_ENGINE_PATH = os.environ.get(
    "STOCKFISH_PATH",
    r"H:\Ouvertures Echecs\stockfish-windows-x86-64-avx2\stockfish\stockfish-windows-x86-64-avx2.exe",
)

# --- Profile Configuration ---
# Profils web (JSON, PII, jamais commites). Sous-dossier dedie : historiquement
# separe des profils de l'ancienne app desktop, au schema incompatible.
PROFILE_DIR = PROJECT_ROOT / "user_profiles" / "web"
