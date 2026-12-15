"""What the profile owner's errors say, for the « Entraînement » tab (no engine, no AI).

- `card_tags`: the themes of one training card: the tactical motifs the error
  missed or allowed (src/analysis/motifs.py), its situation (an advantage to
  convert, a position to defend, an error to punish, time trouble) and its phase.
- `theme_stats`: for each theme, how many cards, the winning chances they cost and
  how the training goes on them (first-try success, cards learned).
- `diagnosis`: the three themes that cost the most, in plain words on the page.
- `conversion`: how often a winning position became a win, a lost one a save.
- `progress`: reviews per day and first-try success over time.

Theme keys are '<kind>:<name>': 'motif:fork', 'situation:convert', 'phase:endgame'.
The frontend words them (web/frontend/src/lib/display.ts).
"""
from datetime import datetime, timedelta
from functools import lru_cache
from typing import Any, Dict, Iterable, List, Optional, Set

from src.analysis.classifications import Classification
from src.analysis.motifs import MOTIFS, error_motifs
from ..managers.profile_manager import user_side
from .clock import TROUBLE_FLOOR, TROUBLE_SHARE, parse_time_control
from .key_moments import PUNISHABLE, win_chance

# An advantage to convert / a position to defend: the mover's score before the move.
CONVERT_SCORE = 2.0
DEFEND_SCORE = -2.0
SITUATIONS = ("convert", "defend", "punish", "time_trouble")
PHASES = ("opening", "middlegame", "endgame")
THEME_ORDER = [f"motif:{m}" for m in MOTIFS] + ["motif:quiet"] + \
    [f"situation:{s}" for s in SITUATIONS] + [f"phase:{p}" for p in PHASES]
# The diagnosis names themes with at least this many cards, never the catch-alls
# (the middlegame, where most errors are, and the errors without a motif).
DIAGNOSIS_MIN_CARDS = 3
NOT_DIAGNOSED = ("phase:middlegame", "motif:quiet")
DIAGNOSIS_SIZE = 3
FIRST_TRY = ("good", "easy")


@lru_cache(maxsize=4096)
def _motifs(fen: str, uci: str, best: tuple, refutation: tuple) -> Dict[str, List[str]]:
    return error_motifs(fen, uci, list(best), list(refutation))


def _clock_before(insight: Dict[str, Any], time_control: Optional[str]) -> Optional[float]:
    """The mover's clock when the move started (clock after + time spent − increment)."""
    control = parse_time_control(time_control)
    if control is None or insight.get("clock") is None or insight.get("time_spent") is None:
        return None
    return insight["clock"] + insight["time_spent"] - control[1]


def card_tags(row: Dict[str, Any]) -> Dict[str, Any]:
    """Motifs ({'missed', 'allowed'}), situations and theme keys of a card row
    (managers/move_store.cards: fen, insight, phase, previous_classification, time_control)."""
    insight = row["insight"]
    best = tuple((insight.get("lines") or [{}])[0].get("uci") or ())
    refutation = tuple((insight.get("refutation") or {}).get("uci") or ())
    motifs = _motifs(row["fen"], insight["uci"], best, refutation)
    situations = []
    score = insight.get("score_before", 0.0)
    if score >= CONVERT_SCORE:
        situations.append("convert")
    if score <= DEFEND_SCORE:
        situations.append("defend")
    if row.get("previous_classification") in PUNISHABLE:
        situations.append("punish")
    control = parse_time_control(row.get("time_control"))
    before = _clock_before(insight, row.get("time_control"))
    if control and before is not None and before < max(TROUBLE_FLOOR, TROUBLE_SHARE * control[0]):
        situations.append("time_trouble")
    names = sorted(set(motifs["missed"]) | set(motifs["allowed"]), key=MOTIFS.index) or ["quiet"]
    themes = [f"motif:{m}" for m in names] + [f"situation:{s}" for s in situations] + [f"phase:{row['phase']}"]
    return {"motifs": motifs, "situations": situations, "themes": themes}


def _loss(insight: Dict[str, Any]) -> float:
    return max(0.0, win_chance(insight.get("score_before", 0.0)) - win_chance(insight.get("score_after", 0.0)))


def theme_stats(cards: List[Dict[str, Any]], log: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Per theme, in THEME_ORDER: cards (learned ones included), active and learned
    cards, missed / allowed (motifs), winning chances lost in all and on average,
    and the first-try success of its reviews (None before any review).
    `cards` are card rows with their `tags` (card_tags) and `insight`."""
    reviews: Dict[tuple, List[str]] = {}
    for review in log:
        reviews.setdefault((review["source_key"], review["ply"]), []).append(review["rating"])
    stats: Dict[str, Dict[str, Any]] = {}
    for card in cards:
        tags = card["tags"]
        ratings = reviews.get((card["source_key"], card["ply"]), [])
        for key in tags["themes"]:
            s = stats.setdefault(key, {"key": key, "cards": 0, "active": 0, "retired": 0, "missed": 0, "allowed": 0,
                                       "lost": 0.0, "reviews": 0, "first_try": 0})
            s["cards"] += 1
            s["retired" if card["retired"] else "active"] += 1
            if key.startswith("motif:"):
                name = key.split(":", 1)[1]
                s["missed"] += name in tags["motifs"]["missed"]
                s["allowed"] += name in tags["motifs"]["allowed"]
            s["lost"] += _loss(card["insight"])
            s["reviews"] += len(ratings)
            s["first_try"] += sum(r in FIRST_TRY for r in ratings)
    out = []
    for key in THEME_ORDER:
        if key in stats:
            s = stats.pop(key)
            out.append({
                "key": key, "cards": s["cards"], "active": s["active"], "retired": s["retired"],
                "missed": s["missed"], "allowed": s["allowed"],
                "lost": round(s["lost"], 1), "average_loss": round(s["lost"] / s["cards"], 1),
                "reviews": s["reviews"],
                "success": round(100 * s["first_try"] / s["reviews"], 1) if s["reviews"] else None,
            })
    return out


def diagnosis(themes: List[Dict[str, Any]]) -> List[str]:
    """The keys of the DIAGNOSIS_SIZE themes that cost the most winning chances."""
    candidates = [t for t in themes if t["cards"] >= DIAGNOSIS_MIN_CARDS and t["key"] not in NOT_DIAGNOSED]
    candidates.sort(key=lambda t: t["lost"], reverse=True)
    return [t["key"] for t in candidates[:DIAGNOSIS_SIZE]]


def conversion(games: Dict[str, List[Dict[str, Any]]], stored: Iterable[Dict[str, Any]],
               names: Set[str]) -> Dict[str, Any]:
    """How the owner's winning positions (score ≥ +2 after one of their moves) ended:
    `converted` of `winning` games won; and their lost ones (≤ −2): `saved` of
    `losing` games drawn or won. `stored` are the move store's game rows."""
    winning = converted = losing = saved = 0
    for game in stored:
        side = user_side(game["white"], game["black"], names)
        moves = games.get(game["source_key"]) or []
        result = {"1-0": "White", "0-1": "Black", "1/2-1/2": "draw"}.get(game.get("result") or "")
        if side == "Unknown" or not moves or result is None:
            continue
        mine = [ev.get("score_after", 0.0) for ev in moves
                if ev.get("side") == side and ev.get("classification") != Classification.UNKNOWN]
        if not mine:
            continue
        if max(mine) >= CONVERT_SCORE:
            winning += 1
            converted += result == side
        if min(mine) <= DEFEND_SCORE:
            losing += 1
            saved += result in (side, "draw")
    return {
        "winning": winning, "converted": converted,
        "conversion_rate": round(100 * converted / winning, 1) if winning else None,
        "losing": losing, "saved": saved,
        "save_rate": round(100 * saved / losing, 1) if losing else None,
    }


def progress(log: List[Dict[str, Any]], now: datetime, days: int = 14) -> Dict[str, Any]:
    """Reviews of the last `days` local days (oldest first), and the first-try success
    of the last 30 days against the 30 before."""
    local_now = now.astimezone()
    today = local_now.date()
    per_day = {today - timedelta(days=i): {"reviews": 0, "first_try": 0} for i in range(days)}
    recent, previous = [0, 0], [0, 0]  # [first-try successes, reviews]
    for review in log:
        when = datetime.fromisoformat(review["reviewed_at"]).astimezone(local_now.tzinfo)
        first = review["rating"] in FIRST_TRY
        if when.date() in per_day:
            per_day[when.date()]["reviews"] += 1
            per_day[when.date()]["first_try"] += first
        age = (local_now - when).days
        bucket = recent if age < 30 else previous if age < 60 else None
        if bucket is not None:
            bucket[0] += first
            bucket[1] += 1
    return {
        "days": [{"date": day.isoformat(), **counts} for day, counts in sorted(per_day.items())],
        "total": len(log),
        "success_30d": round(100 * recent[0] / recent[1], 1) if recent[1] else None,
        "reviews_30d": recent[1],
        "success_previous_30d": round(100 * previous[0] / previous[1], 1) if previous[1] else None,
    }
