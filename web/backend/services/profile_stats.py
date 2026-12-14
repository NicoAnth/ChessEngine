"""Profile statistics: everything the « Profil » tab shows about the owner's games,
computed from the stored game records (no engine work, no network).

`owner_games` turns the records into one row per analysed game of the profile
owner (side decided with profile_manager.user_view, so the linked accounts count).
`profile_stats` filters those rows by period, cadence and platform, then
aggregates: results, accuracy per game and over time, ratings, move quality,
phases, situations, cadences, colours, openings, opponents, streaks and time
management (the clock summaries of services/clock.py). Every
figure is computed on the same filtered rows, so the numbers always agree.
"""
from datetime import datetime, timedelta, timezone
from statistics import mean
from typing import Any, Dict, Iterable, List, Optional

from src.analysis.classifications import ANALYSED, Classification
from ..managers.profile_manager import identities, user_view

CADENCE_LABEL = {
    "bullet": "Bullet", "blitz": "Blitz", "rapid": "Rapide",
    "classical": "Classique", "correspondence": "Correspondance", "unknown": "Autre",
}
PLATFORM_LABEL = {"chesscom": "Chess.com", "lichess": "Lichess", "pgn": "Fichier PGN"}
PHASE_LABEL = {"opening": "Ouverture", "middlegame": "Milieu de partie", "endgame": "Finale"}
# Opponent rating minus the owner's rating: within ±EVEN_BAND they are « de même niveau ».
EVEN_BAND = 50
TREND_MAX_GAMES = 200
TREND_WINDOW = 10
TOP_OPENINGS = 6


def cadence_of(time_control: Optional[str]) -> str:
    """Speed class of a PGN TimeControl, as Lichess defines it: estimated duration
    = base + 40 × increment (< 3 min bullet, < 8 blitz, < 25 rapid, else classical)."""
    if not time_control or time_control in ("?", "-"):
        return "unknown"
    if "/" in time_control:
        return "correspondence"
    try:
        base, _, inc = time_control.partition("+")
        seconds = int(base) + 40 * int(inc or 0)
    except ValueError:
        return "unknown"
    if seconds < 180:
        return "bullet"
    if seconds < 480:
        return "blitz"
    if seconds < 1500:
        return "rapid"
    return "classical"


def platform_of(record: Dict[str, Any]) -> str:
    where = f"{record.get('source_key') or ''} {record.get('site') or ''}".lower()
    if "chess.com" in where:
        return "chesscom"
    if "lichess.org" in where:
        return "lichess"
    return "pgn"


_FAMILY_SUFFIXES = (" Defense", " Defence", " Opening", " Game")
# Two names of one opening in the ECO base.
_FAMILY_ALIASES = {"Spanish": "Ruy Lopez"}


def opening_family(name: Optional[str]) -> Optional[str]:
    """« Sicilian Defense: Najdorf Variation » → « Sicilian Defense »."""
    if not name or name == "Unknown opening":
        return None
    return name.split(":")[0].strip() or None


def family_key(family: str) -> str:
    """The same family written two ways (« Caro-Kann », « Caro-Kann Defense ») is one."""
    for suffix in _FAMILY_SUFFIXES:
        if family.endswith(suffix):
            family = family[: -len(suffix)]
            break
    return _FAMILY_ALIASES.get(family, family)


def _when(record: Dict[str, Any]) -> Optional[datetime]:
    raw = record.get("played_at") or (record.get("date") or "").replace(".", "-")
    for fmt in ("%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d"):
        try:
            return datetime.strptime(raw, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def _int(value: Any) -> Optional[int]:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def owner_games(profile: Dict[str, Any]) -> List[Dict[str, Any]]:
    """One row per stored game of the owner that has an accuracy, oldest first."""
    names = identities(profile)
    rows = []
    for record in profile.get("games", []):
        view = user_view(record, names)
        if view["user_accuracy"] is None:
            continue
        colour = view["user_side"].lower()
        side_stats = record.get(f"{colour}_stats") or {}
        rows.append({
            "id": record.get("id"),
            "when": _when(record),
            "played_at": record.get("played_at") or record.get("date"),
            "side": view["user_side"],
            "accuracy": float(view["user_accuracy"]),
            "result": view["user_result"],
            "elo": _int(view["user_elo"]),
            "opponent": view["opponent"],
            "opponent_elo": _int(view["opponent_elo"]),
            "cadence": cadence_of(record.get("time_control")),
            "platform": platform_of(record),
            "eco": record.get("eco"),
            "opening": opening_family(record.get("opening_name")),
            "counts": side_stats.get("counts"),
            "moves": side_stats.get("total_moves"),
            "critical": side_stats.get("critical_accuracy"),
            "ahead": side_stats.get("t1_accuracy"),
            "behind": side_stats.get("t2_accuracy"),
            "phases": record.get(f"{colour}_phases"),
            "time": record.get(f"{colour}_time"),
        })
    oldest = datetime.min.replace(tzinfo=timezone.utc)
    rows.sort(key=lambda r: r["when"] or oldest)
    return rows


def _avg(values: Iterable[Optional[float]], skip_zero: bool = False) -> Optional[float]:
    kept = [v for v in values if v is not None and not (skip_zero and v == 0)]
    return round(mean(kept), 1) if kept else None


def _results(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    wins = sum(r["result"] == "win" for r in rows)
    draws = sum(r["result"] == "draw" for r in rows)
    losses = sum(r["result"] == "loss" for r in rows)
    decided = wins + draws + losses
    return {
        "games": len(rows), "wins": wins, "draws": draws, "losses": losses,
        "score": round(100 * (wins + draws / 2) / decided, 1) if decided else None,
    }


def _group(key: str, label: str, rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    return {"key": key, "label": label, **_results(rows), "accuracy": _avg(r["accuracy"] for r in rows)}


def _trend(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    rows = rows[-TREND_MAX_GAMES:]
    points = []
    for i, r in enumerate(rows):
        window = rows[max(0, i - TREND_WINDOW + 1): i + 1]
        points.append({
            "id": r["id"], "played_at": r["played_at"], "accuracy": r["accuracy"],
            "average": round(mean(w["accuracy"] for w in window), 1),
            "result": r["result"], "opponent": r["opponent"], "opponent_elo": r["opponent_elo"],
            "side": r["side"], "cadence": r["cadence"],
        })
    return points


def _ratings(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    series: Dict[tuple, List[Dict[str, Any]]] = {}
    for r in rows:
        if r["elo"] and r["platform"] != "pgn":
            series.setdefault((r["platform"], r["cadence"]), []).append(r)
    out = []
    for (platform, cadence), games in series.items():
        out.append({
            "platform": platform, "cadence": cadence,
            "label": f"{PLATFORM_LABEL[platform]} · {CADENCE_LABEL[cadence]}",
            "games": len(games),
            "current": games[-1]["elo"],
            "change": games[-1]["elo"] - games[0]["elo"],
            "points": [{"played_at": g["played_at"], "rating": g["elo"]} for g in games],
        })
    return sorted(out, key=lambda s: s["games"], reverse=True)


def _quality(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    detailed = [r for r in rows if r["counts"]]
    totals = {label: sum(int((r["counts"] or {}).get(label, 0)) for r in detailed) for label in ANALYSED}
    moves = sum(totals.values())

    def per_100(label: str) -> Optional[float]:
        return round(100 * totals[label] / moves, 1) if moves else None

    return {
        "games": len(detailed),
        "moves": moves,
        "rows": [{"classification": label, "count": count,
                  "share": round(100 * count / moves, 1) if moves else 0.0}
                 for label, count in totals.items()],
        "blunders_per_100": per_100(Classification.BLUNDER),
        "mistakes_per_100": per_100(Classification.MISTAKE),
        "inaccuracies_per_100": per_100(Classification.INACCURACY),
    }


def _phases(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out = []
    for phase, label in PHASE_LABEL.items():
        parts = [(r["phases"] or {}).get(phase) or {} for r in rows]
        parts = [p for p in parts if p.get("total_moves")]
        moves = sum(p["total_moves"] for p in parts)
        blunders = sum(int((p.get("counts") or {}).get(Classification.BLUNDER, 0)) for p in parts)
        mistakes = sum(int((p.get("counts") or {}).get(Classification.MISTAKE, 0)) for p in parts)
        out.append({
            "phase": phase, "label": label, "games": len(parts), "moves": moves,
            # Weighted by moves: a 3-move endgame weighs less than a 30-move one.
            "accuracy": round(sum(p["accuracy"] * p["total_moves"] for p in parts) / moves, 1) if moves else None,
            "blunders_per_100": round(100 * blunders / moves, 1) if moves else None,
            "mistakes_per_100": round(100 * mistakes / moves, 1) if moves else None,
        })
    return out


def _time(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    """The owner's time management over the games that have clock data."""
    parts = [r["time"] for r in rows if r.get("time") and r["time"].get("moves")]

    def total(key: str) -> int:
        return sum(p.get(key) or 0 for p in parts)

    def share(part: float, whole: float) -> Optional[float]:
        return round(100 * part / whole, 1) if whole else None

    moves, errors = total("moves"), total("errors")
    trouble_moves, trouble_errors = total("trouble_moves"), total("trouble_errors")
    only, fast = total("only_moves"), total("only_moves_fast")
    missed, fast_missed = total("only_moves_missed"), total("only_moves_fast_missed")
    return {
        "games": len(parts),
        "moves": moves,
        "average_move_time": round(total("total") / moves, 1) if moves else None,
        "opening_share": _avg(100 * p["opening"] / p["base"] for p in parts if p.get("base")),
        "trouble_games": sum(1 for p in parts if p.get("trouble_moves")),
        "trouble_moves": trouble_moves,
        "trouble_errors_per_100": share(trouble_errors, trouble_moves),
        "normal_errors_per_100": share(errors - trouble_errors, moves - trouble_moves),
        "trouble_error_share": share(trouble_errors, errors),
        "only_moves": only,
        "only_moves_fast_share": share(fast, only),
        "fast_miss_rate": share(fast_missed, fast),
        "slow_miss_rate": share(missed - fast_missed, only - fast),
    }


def _openings(rows: List[Dict[str, Any]], side: str) -> List[Dict[str, Any]]:
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for r in rows:
        if r["side"] == side and r["opening"]:
            groups.setdefault(family_key(r["opening"]), []).append(r)

    def most_common(values: List[str]) -> Optional[str]:
        return max(dict.fromkeys(values), key=values.count) if values else None

    out = []
    for key, games in groups.items():
        name = most_common([g["opening"] for g in games])
        out.append({**_group(key, name, games), "eco": most_common([g["eco"] for g in games if g["eco"]])})
    out.sort(key=lambda o: (o["games"], o["score"] or 0), reverse=True)
    return out[:TOP_OPENINGS]


def _opponents(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    rated = [r for r in rows if r["elo"] and r["opponent_elo"]]
    buckets = {"stronger": [], "even": [], "weaker": []}
    for r in rated:
        diff = r["opponent_elo"] - r["elo"]
        buckets["stronger" if diff > EVEN_BAND else "weaker" if diff < -EVEN_BAND else "even"].append(r)
    labels = {"stronger": "Plus forts", "even": "De même niveau", "weaker": "Moins forts"}
    return {
        "average_elo": round(mean(r["opponent_elo"] for r in rated)) if rated else None,
        "average_gap": round(mean(r["opponent_elo"] - r["elo"] for r in rated)) if rated else None,
        "groups": [_group(key, labels[key], games) for key, games in buckets.items() if games],
    }


def _streaks(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    best_win = run = 0
    for r in rows:
        run = run + 1 if r["result"] == "win" else 0
        best_win = max(best_win, run)
    current_kind, current = None, 0
    for r in reversed(rows):
        if r["result"] is None:
            break
        if current_kind is None:
            current_kind = r["result"]
        if r["result"] != current_kind:
            break
        current += 1
    best = max(rows, key=lambda r: r["accuracy"], default=None)
    return {
        "current": {"kind": current_kind, "length": current},
        "best_win_streak": best_win,
        "best_game": {k: best[k] for k in ("id", "played_at", "accuracy", "opponent", "opponent_elo", "result", "side")}
        if best else None,
    }


def profile_stats(
    profile: Dict[str, Any],
    days: Optional[int] = None,
    cadence: Optional[str] = None,
    platform: Optional[str] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """The « Profil » statistics for the games of the last `days` days (all when
    None), of one cadence and one platform (all when None)."""
    rows = owner_games(profile)
    if days:
        since = (now or datetime.now(timezone.utc)) - timedelta(days=days)
        rows = [r for r in rows if r["when"] and r["when"] >= since]
    # The filter choices offered are the ones that exist in the chosen period.
    cadences = [{"key": k, "label": CADENCE_LABEL[k], "games": sum(r["cadence"] == k for r in rows)}
                for k in CADENCE_LABEL if any(r["cadence"] == k for r in rows)]
    platforms = [{"key": k, "label": PLATFORM_LABEL[k], "games": sum(r["platform"] == k for r in rows)}
                 for k in PLATFORM_LABEL if any(r["platform"] == k for r in rows)]
    if cadence:
        rows = [r for r in rows if r["cadence"] == cadence]
    if platform:
        rows = [r for r in rows if r["platform"] == platform]

    return {
        "days": days, "cadence": cadence, "platform": platform,
        "cadences": cadences, "platforms": platforms,
        "results": _results(rows),
        "accuracy": _avg(r["accuracy"] for r in rows),
        "situations": {
            "critical": _avg((r["critical"] for r in rows), skip_zero=True),
            "ahead": _avg((r["ahead"] for r in rows), skip_zero=True),
            "behind": _avg((r["behind"] for r in rows), skip_zero=True),
        },
        "colours": [_group("White", "Avec les Blancs", [r for r in rows if r["side"] == "White"]),
                    _group("Black", "Avec les Noirs", [r for r in rows if r["side"] == "Black"])],
        "trend": _trend(rows),
        "trend_window": TREND_WINDOW,
        "ratings": _ratings(rows),
        "quality": _quality(rows),
        "phases": _phases(rows),
        "by_cadence": sorted((_group(k, CADENCE_LABEL[k], [r for r in rows if r["cadence"] == k])
                              for k in CADENCE_LABEL if any(r["cadence"] == k for r in rows)),
                             key=lambda g: g["games"], reverse=True),
        "openings_white": _openings(rows, "White"),
        "openings_black": _openings(rows, "Black"),
        "opponents": _opponents(rows),
        "streaks": _streaks(rows),
        "time": _time(rows),
    }
