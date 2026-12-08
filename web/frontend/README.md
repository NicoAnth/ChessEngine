# Caissa — Frontend (React + Vite + TypeScript)

Client web de ChessEngine : jeu contre Stockfish, analyse coup par coup, import PGN (streaming SSE), rapport de partie et profils (Chess.com / Lichess). Stack : React 19, Vite 7, TypeScript, Tailwind v4, `chess.js` + `react-chessboard`.

## Démarrage

```bash
npm install          # une fois
npm run dev          # serveur de dev sur http://localhost:5173
```

Tous les appels HTTP passent par `src/lib/api.ts`, vers `${VITE_API_URL}/api/...`. Sans `VITE_API_URL`, l'API est appelée sur la même origine (build servi par FastAPI) ; en dev, `.env.development` la fixe à `http://localhost:8000`. Pour pointer ailleurs, copier `.env.example` en `.env` et ajuster :

```
VITE_API_URL=http://localhost:8000
```

Organisation : `src/lib/` (client API, types miroirs de `web/backend/schemas.py`, classifications, helpers chess.js), `src/hooks/` (`useChessGame` plateau + session, `useReviewNavigation`, `useImport`, `useProfiles`), `src/components/` (présentation).

> Le backend FastAPI doit tourner (cf [README racine](../../README.md) ou `./dev.ps1`).

## Scripts

- `npm run dev` — serveur de dev (HMR)
- `npm run build` — type-check + build de production (`tsc -b && vite build`)
- `npm run preview` — sert le build de production
- `npm run lint` — ESLint
