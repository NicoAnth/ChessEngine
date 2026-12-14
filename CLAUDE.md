# CLAUDE.md — ChessEngine (« Caissa »)

Carte du dépôt pour les agents. Le code est optimisé pour être compris et modifié par un agent : une source de vérité par concept, des modules courts avec une docstring qui dit leur rôle, des tests qui servent de spécification. Tenir ce fichier à jour à chaque changement de structure.

## En une phrase

Application web locale d'analyse de parties d'échecs : un frontend React (`web/frontend`) appelle une API FastAPI (`web/backend`, toutes les routes sous `/api`), qui s'appuie sur un petit cœur Python (`src/`) et sur Stockfish (binaire externe, UCI). Mono-utilisateur, sur `127.0.0.1`, sans authentification. L'ancienne app desktop Tkinter a été supprimée (historique git).

UI en français ; code, noms et commits en anglais.

## Commandes

| Besoin | Commande (depuis la racine) |
| --- | --- |
| Tout vérifier avant un push (pas de CI) | `./check.ps1` (pytest + ESLint + tsc) ; `./check.ps1 -Bench` ajoute le banc perf |
| Lancer en un clic (API + UI buildée, port 8000) | `start.bat` |
| Lancer en dev (API :8000 + Vite :5173) | `./dev.ps1`, ou `preview_start` `backend` / `frontend` (`.claude/launch.json`) |
| Backend seul | `venv\Scripts\python.exe -m uvicorn web.backend.main:app --host 127.0.0.1 --port 8000` |
| Rebuilder l'UI servie par le backend | `npm --prefix web/frontend run build` |
| Tests seuls | `venv\Scripts\python.exe -m pytest -q` |
| Banc perf + invariant d'analyse | `venv\Scripts\python.exe -u -m bench.perf_bench` (`--mode parallel`, `--update-baseline`) |

Pièges d'environnement :
- Seul le Python de `venv/` a les dépendances (le `python` du PATH non). Toujours lancer le backend **en module** depuis la racine (imports relatifs).
- Sous Git Bash, `node`/`npx` ne sont pas dans le PATH : lancer ESLint/tsc/npm via PowerShell (ou `check.ps1`).
- Le port 8000 peut être pris par un autre programme de la machine : passer `--port 8001` à uvicorn (l'UI buildée appelle la même origine, donc tout port marche).
- Fichiers en CRLF dans la copie de travail (`core.autocrlf=true`) : normal, git normalise.
- Le backend sert `web/frontend/dist`, qui n'est pas versionné : après un `git pull` qui touche l'UI, `start.bat` réinstalle les dépendances et rebuild tout seul ; en lançant uvicorn à la main, faire `npm --prefix web/frontend install` puis `run build`.

## Où changer quoi

| Pour… | Fichier(s) |
| --- | --- |
| Profondeur, multipv, score de mat, taille du pool, Hash | `src/utils/config.py` (`ENGINE_ANALYSIS`, seule source) |
| Seuils de classification d'un coup | `src/utils/config.py` (`MOVE_CLASSIFICATION`) + `src/analysis/move_classifier.py` |
| Libellés de classification | `src/analysis/classifications.py` **et** son miroir `web/frontend/src/lib/classifications.ts` (+ ordre, slug ; la couleur est `--cls-<slug>` dans `styles/theme.css`) |
| Calcul d'un coup analysé (insight) | `web/backend/services/analysis.py` (`build_insight` pur ; `compute_move_insight` en direct) |
| Précision, ACPL, compteurs | `src/analysis/player_stats.py` |
| Statistiques du profil (score, courbe, classement, qualité des coups, phases, ouvertures, adversaires, séries) | `web/backend/services/profile_stats.py` (pur, filtres période / cadence / plateforme) → `GET /api/profiles/{u}/stats` ; UI `components/profile/stats/` (`ProfileDashboard`, `AccuracyTrend`, `StatParts`) + `hooks/useProfileStats.ts` |
| Difficulté de partie (1-10) | `web/backend/services/difficulty.py` |
| Fin d'un import (session, stats, profil) | `web/backend/services/importer.py` (`finalize_import`) |
| Routes de partie / import / lot | `web/backend/routers/game.py` |
| Routes de profils, comptes Chess.com / Lichess | `web/backend/routers/profiles.py`, `services/chesscom.py`, `services/lichess.py` (parties récentes, plus récente d'abord) |
| Synchro d'un profil avec ses comptes liés | `web/backend/services/profile_sync.py` (collecte, analyse, arrêt) ; UI `components/profile/ProfileSync.tsx` + `useProfiles.syncProfile` |
| Identité d'une partie (dédoublonnage) | `web/backend/services/online.py` `url_key` (lit les en-têtes PGN [Link] / [Site]), utilisé par `profile_manager.game_key` |
| Camp du joueur dans une partie stockée | `profile_manager.user_view` (nom du profil + comptes liés, décidé à la lecture) |
| Contrat API (requêtes, réponses) | `web/backend/schemas.py` **et** son miroir `web/frontend/src/lib/types.ts` |
| Tout appel HTTP du frontend, lecture SSE | `web/frontend/src/lib/api.ts` (seul endroit) |
| Encodage des évals / affichage des mats | `services/analysis.py` `position_eval` + `web/frontend/src/lib/utils.ts` `parseEval` / `formatScore` |
| État de la partie côté UI | `hooks/useChessGame.ts` (plateau + session), `useReviewNavigation.ts`, `useImport.ts`, `useProfiles.ts` |
| Onglets (Analyse, Rapport, Parties, Profil) | `web/frontend/src/App.tsx` (onglet actif, vues toujours montées) + une vue par onglet dans `src/views/` ; en-tête `components/AppHeader.tsx` |
| Couleurs, polices, thème clair/sombre | `web/frontend/src/styles/theme.css` (seule source des couleurs : surfaces, texte, accent, classifications, résultats `--result-*`, échiquier) ; classes partagées (boutons, onglets, listes, icônes) dans `styles/ui.css` |
| Textes français affichés (coup, éval, précision, ouverture, dates) | `web/frontend/src/lib/display.ts` (fonctions pures) |
| Échiquier, pièces, flèche, barre d'éval, promotion | `web/frontend/src/components/board/` ; pièces `assets/pieces/*.svg` branchées dans `caissaPieces.tsx` |
| Icônes de qualité d'un coup | `assets/classifications/<slug>.svg` (glyphes en `currentColor`) + `components/ClassificationIcon.tsx` (masque CSS) |
| Panneau d'analyse (éval, dernier coup, précision, coups, courbe) | `web/frontend/src/components/analysis/` |
| Détection d'ouverture (base ECO) | `src/analysis/opening_detector.py` + `eco.json/` |
| Sessions en mémoire, lots | `web/backend/managers/game_manager.py`, `batch_manager.py` |
| Persistance des profils | `web/backend/managers/profile_manager.py` → `user_profiles/web/<slug>.json` |
| Pool Stockfish | `src/engine/engine_manager.py` (`EngineInstance`, pool) + `web/backend/managers/engine_manager.py` (accès web) |

## Flux principaux

- **Coup en direct** : `POST /api/game/move` → `compute_move_insight` analyse la position avant et après avec le cache FEN de la session (une seule recherche Stockfish neuve par coup) → la réponse contient l'éval de la nouvelle position → l'UI recharge `GET /api/game/{id}/insights`. `POST /api/game/undo` reprend le coup côté serveur.
- **Import d'une partie** : `POST /api/game/import/stream` (SSE). Phase 1 : rejeu séquentiel qui fige l'ouverture de chaque coup. Phase 2 : analyse parallèle des positions uniques sur le pool. Phase 3 : reconstruction ordonnée, puis `finalize_import`. Les analyses amorcent le cache de la session.
- **Lot** : `POST /api/game/batch/import/stream` ; chaque partie devient une session normale, rouverte par l'UI via ses insights.
- **Synchro d'un profil** : `POST /api/profiles/{u}/sync/stream` (SSE, `{limit}`) → lit Chess.com (archives mensuelles, de la plus récente à la plus ancienne) et Lichess (export NDJSON), garde les parties standard dont la `source_key` n'est pas déjà dans le profil, les plus récentes d'abord, puis les analyse une à une (`importer.GameAnalysis`) et les rattache (`importer.attach_to_profile`). Chaque partie est enregistrée dès qu'elle est analysée ; `DELETE /api/profiles/{u}/sync` ou une nouvelle synchro du même profil arrête la précédente.
- **Session perdue** (redémarrage, éviction) : l'API répond 404, l'UI recrée une session avec `POST /api/game/import` sur ses coups et rejoue l'action (`useChessGame.withSession`).

## Invariants à ne pas casser

- **Analyse déterministe** : `EngineInstance.analyze_position` envoie `ucinewgame` avant chaque recherche, donc un score ne dépend que de la position. C'est ce qui permet le pool parallèle et le cache. `bench/snapshots/baseline.json` est la référence : après tout changement d'analyse, `./check.ps1 -Bench` doit afficher « INVARIANT : OK », sinon re-baseliner volontairement.
- **État d'ouverture** (`OpeningDetector`) mutable et dépendant de l'ordre : il n'est lu qu'en phase 1, jamais depuis un thread du pool.
- **Mode dégradé** (pas de Stockfish) : les imports répondent 503 ; un coup sans analyse est classé `Inconnu`, exclu des stats, et une partie qui en contient n'est jamais rattachée à un profil.
- **Profils** : écriture atomique (fichier temporaire + `os.replace`) sous verrou ; une partie réimportée remplace l'existante (même `source_key`). La `source_key` se calcule depuis les en-têtes PGN, jamais depuis l'URL de l'API (Chess.com : `url` ≠ `[Link]`). Une partie stockée garde les stats des deux camps (`white_stats` / `black_stats`, par phase, et son PGN) : le camp du propriétaire est décidé à la lecture, donc lier un compte après coup réattribue les parties déjà là.
- **Sessions** en RAM, bornées : LRU au-delà de `MAX_SESSIONS` (200) ou après `SESSION_TTL_HOURS` (24 h).

## Règles de design (UI)

Validées par Nicolas (maquette « Caissa 2027 », identité « Marbre, ardoise et bronze »).
- Pas de badges ni de pastilles autour d'un texte.
- Pas de cadres ni de cartes à bordure : les zones se séparent par contraste de fond (`--ground` < `--panel` < `--raise`).
- Pas de point de statut coloré ou clignotant : le statut de Stockfish est du texte.
- Pas de rose ni de magenta. Accent « Glacier » (`--accent`), titres en Bricolage Grotesque (`.font-display`), texte en Inter.
- Toute couleur passe par une variable de `theme.css` (jamais d'hex dans un composant) ; `.on-board` force la palette sombre des classifications sur l'échiquier.

## Configuration (variables d'environnement)

`STOCKFISH_PATH` (fallback machine dans `web/backend/config.py`), `POOL_SIZE` (6), `STOCKFISH_HASH_MB` (64), `MAX_SESSIONS`, `SESSION_TTL_HOURS`, `MAX_BATCHES`, `CORS_ORIGINS` (`http://localhost:5173`), `HOST`, et côté frontend `VITE_API_URL` (vide = même origine ; `.env.development` → `http://localhost:8000`).

## Workflow Git

- **Pas de PR** : committer et pousser directement sur `master` (`git pull --rebase` avant si le remote a bougé, jamais de merge commit).
- Commits petits, au format Conventional Commits, en anglais. **Aucun trailer `Co-Authored-By`**.
- Lancer `./check.ps1` avant chaque push.
- Ne jamais committer `user_profiles/` (PII, gitignoré).

## Sécurité

API non authentifiée (dont `DELETE /api/profiles/{username}`) : le backend écoute sur `127.0.0.1` uniquement. Ne jamais l'exposer au réseau sans ajouter une authentification et une vraie base de données.

## Dette connue

- Pas de tests frontend (pas de Vitest) : la logique pure de `lib/` est testée seulement à la main dans le navigateur.
- ACPL gonflé par les mats : `player_stats.py` soustrait des scores de mat encodés à ±100 pions sans les plafonner (ex. 624 pour les Noirs dans la partie de l'Opéra).
- La classification « Coup brillant » a sa couleur et son glyphe côté UI, mais aucun libellé backend ne la produit encore.
- Les vieux fichiers de profil gardent les données de l'ancienne appli de bureau (`aggregated_stats`, `game_analyses`), que le web ne lit pas ; les parties stockées avant la synchro n'ont ni compteurs par coup ni stats par phase (la qualité des coups et les phases ne comptent que les parties synchronisées ou importées depuis).
- Les profils peuvent contenir des doublons importés avant la déduplication ; ils sont remplacés au prochain réimport de la même partie.
- Les parties stockées avant la synchro avec un camp « Unknown » n'ont pas de précision : elles ne comptent dans les stats qu'une fois resynchronisées (la synchro remonte l'historique, 20 à 200 parties par passage).
