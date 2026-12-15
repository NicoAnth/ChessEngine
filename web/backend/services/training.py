"""Training (« Entraînement »): the profile owner's own errors become « find the
move » cards, reviewed with spaced repetition (FSRS, Anki's scheduler, py-fsrs).

- Cards: every Erreur and Grosse erreur of the owner in the games of the move store
  (managers/move_store.py). The owner's side is decided from the profile's
  identities, like the statistics. An error right after an opponent's error is a
  missed opportunity (« occasion manquée »).
- Rating: the exercise decides it (`again` when the solution had to be shown,
  `hard` when found after a wrong try or a hint, `good` when found at once) and
  FSRS schedules the next review, in whole days.
- A card whose next review is RETIRE_DAYS away or more is learned: it leaves the deck.
- A session: the cards due today, oldest first, then new cards (newest games
  first, blunders before mistakes), at most NEW_PER_DAY new cards a day.
- A themed session (`theme`, see services/diagnosis.py): the active cards of one
  theme (a motif, a situation, a phase), due ones first, then new ones, then the
  others, at most THEMED_MAX; the daily limit of new cards does not apply.
- The overview: the deck summary, each theme's figures, the diagnosis (the themes
  that cost the most), the conversion of winning positions and the progress.

Days are the machine's local days: the server runs on the player's computer.
"""
import json
from datetime import datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from fsrs import Card, Rating, Scheduler

from src.analysis.classifications import Classification
from ..managers.profile_manager import format_time_control, identities, profile_manager, user_side
from .diagnosis import card_tags, conversion, diagnosis, progress, theme_stats
from .key_moments import PUNISHABLE, win_chance

CARD_CLASSIFICATIONS = (Classification.MISTAKE, Classification.BLUNDER)
NEW_PER_DAY = 10
SESSION_MAX = 40
THEMED_MAX = 20
RETIRE_DAYS = 60

RATINGS = {"again": Rating.Again, "hard": Rating.Hard, "good": Rating.Good, "easy": Rating.Easy}
# No intra-day learning steps: a failed card comes back the next day (the session
# itself shows it again at the end, without rating it twice).
scheduler = Scheduler(learning_steps=(), relearning_steps=(), enable_fuzzing=True)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(iso: Optional[str]) -> Optional[datetime]:
    return datetime.fromisoformat(iso) if iso else None


def today_bounds(now: datetime) -> Tuple[datetime, datetime]:
    """Start and end (UTC) of the local day that contains `now`."""
    local = now.astimezone()
    start = datetime.combine(local.date(), time.min, tzinfo=local.tzinfo)
    return start.astimezone(timezone.utc), (start + timedelta(days=1)).astimezone(timezone.utc)


def card_kind(row: Dict[str, Any]) -> str:
    """'missed' (an error right after an opponent's error), 'blunder' or 'mistake'."""
    if row.get("previous_classification") in PUNISHABLE:
        return "missed"
    return "blunder" if row["insight"].get("classification") == Classification.BLUNDER else "mistake"


def refresh_cards(username: str) -> int:
    """Create the cards of the owner's errors that have none yet. Returns how many."""
    profile = profile_manager.get_profile(username) or {}
    names = identities(profile)
    sides = {}
    for game in profile_manager.moves.games(username):
        side = user_side(game["white"], game["black"], names)
        if side != "Unknown":
            sides[game["source_key"]] = side
    return profile_manager.moves.add_cards(username, sides, CARD_CLASSIFICATIONS)


def _owner_cards(username: str) -> List[Dict[str, Any]]:
    """The owner's cards (their side, decided now), retired ones included, each with
    its themes (`tags`, see services/diagnosis.card_tags)."""
    names = identities(profile_manager.get_profile(username) or {})
    rows = [row for row in profile_manager.moves.cards(username, CARD_CLASSIFICATIONS)
            if user_side(row["white"], row["black"], names) == row["side"]]
    for row in rows:
        row["tags"] = card_tags(row)
    return rows


def summarize(rows: List[Dict[str, Any]], now: datetime) -> Dict[str, Any]:
    """Counts of a deck (see schemas.TrainingSummary)."""
    start, end = today_bounds(now)
    active = [r for r in rows if not r["retired"]]
    new = [r for r in active if not r["fsrs"]]
    reviewed = [r for r in active if r["fsrs"]]
    due = [r for r in reviewed if _parse(r["due"]) < end]
    introduced_today = sum(1 for r in rows if r["first_review"] and _parse(r["first_review"]) >= start)
    upcoming = sorted(r["due"] for r in reviewed if _parse(r["due"]) >= end)
    return {
        "total": len(active),
        "due": len(due),
        "new": len(new),
        "new_today": min(len(new), max(0, NEW_PER_DAY - introduced_today)),
        "learning": len(reviewed) - len(due),
        "retired": len(rows) - len(active),
        "next_due": upcoming[0] if upcoming else None,
    }


def card_view(row: Dict[str, Any]) -> Dict[str, Any]:
    """A card as the API sends it (schemas.TrainingCard)."""
    move = row["insight"]
    opponent = row["black"] if row["side"] == "White" else row["white"]
    return {
        "source_key": row["source_key"],
        "ply": row["ply"],
        "kind": card_kind(row),
        "fen": row["fen"],
        "side": row["side"],
        "phase": row["phase"],
        "move": move,
        "previous_uci": row.get("previous_uci"),
        "win_before": win_chance(move.get("score_before", 0.0)),
        "win_after": win_chance(move.get("score_after", 0.0)),
        "opponent": opponent,
        "played_at": row["played_at"],
        "time_control": format_time_control(row["time_control"]) if row["time_control"] else None,
        "opening": row["opening"],
        "is_new": not row["fsrs"],
        "reviews": row["reviews"],
        "due": row["due"],
        "motifs": row["tags"]["motifs"],
        "situations": row["tags"]["situations"],
        "themes": row["tags"]["themes"],
    }


def _new_order(row: Dict[str, Any]):
    """Newest games first, then blunders before mistakes, then in game order."""
    blunder = row["insight"].get("classification") == Classification.BLUNDER
    return (row["played_at"] or "", blunder, -row["ply"])


def training_session(username: str, now: Optional[datetime] = None, theme: Optional[str] = None,
                     limit: Optional[int] = None) -> Dict[str, Any]:
    """Today's cards (due ones, then today's new ones) and the deck summary; with a
    `theme`, that theme's active cards (due, then new, then the soonest due)."""
    now = now or _now()
    refresh_cards(username)
    rows = _owner_cards(username)
    summary = summarize(rows, now)
    _, end = today_bounds(now)
    active = [r for r in rows if not r["retired"]]
    if theme:
        active = [r for r in active if theme in r["tags"]["themes"]]
    due = sorted((r for r in active if r["fsrs"] and _parse(r["due"]) < end), key=lambda r: r["due"])
    new = sorted((r for r in active if not r["fsrs"]), key=_new_order, reverse=True)
    if theme:
        later = sorted((r for r in active if r["fsrs"] and _parse(r["due"]) >= end), key=lambda r: r["due"])
        chosen = (due + new + later)[:limit or THEMED_MAX]
    else:
        chosen = (due + new[:summary["new_today"]])[:limit or SESSION_MAX]
    return {"cards": [card_view(r) for r in chosen], "summary": summary, "theme": theme}


def training_overview(username: str, now: Optional[datetime] = None) -> Dict[str, Any]:
    """Everything the Entraînement tab shows before a session (schemas.TrainingOverview)."""
    now = now or _now()
    refresh_cards(username)
    rows = _owner_cards(username)
    log = profile_manager.moves.review_log(username)
    themes = theme_stats(rows, log)
    names = identities(profile_manager.get_profile(username) or {})
    return {
        "summary": summarize(rows, now),
        "themes": themes,
        "diagnosis": diagnosis(themes),
        "conversion": conversion(profile_manager.moves.game_moves(username), profile_manager.moves.games(username), names),
        "progress": progress(log, now),
    }


def training_summary(username: str, now: Optional[datetime] = None) -> Dict[str, Any]:
    refresh_cards(username)
    return summarize(_owner_cards(username), now or _now())


def review_card(username: str, source_key: str, ply: int, rating: str,
                now: Optional[datetime] = None) -> Dict[str, Any]:
    """Record one review and schedule the next. Raises KeyError for an unknown card,
    ValueError for an unknown rating."""
    if rating not in RATINGS:
        raise ValueError(f"Unknown rating '{rating}'")
    now = now or _now()
    row = profile_manager.moves.card(username, source_key, ply)
    if row is None:
        raise KeyError(f"No card {source_key} #{ply}")
    card = Card.from_dict(json.loads(row["fsrs"])) if row["fsrs"] else Card(due=now)
    card, _ = scheduler.review_card(card, RATINGS[rating], review_datetime=now)
    interval_days = round((card.due - now).total_seconds() / 86400, 1)
    retired = rating in ("good", "easy") and interval_days >= RETIRE_DAYS
    profile_manager.moves.update_card(username, source_key, ply, {
        "fsrs": json.dumps(card.to_dict()),
        "due": card.due.astimezone(timezone.utc).isoformat(),
        "reviews": row["reviews"] + 1,
        "lapses": row["lapses"] + (1 if rating == "again" and row["fsrs"] else 0),
        "first_review": row["first_review"] or now.isoformat(),
        "last_review": now.isoformat(),
        "last_rating": rating,
        "retired": int(retired),
    })
    profile_manager.moves.log_review(username, source_key, ply, now.isoformat(), rating)
    return {"due": None if retired else card.due.astimezone(timezone.utc).isoformat(),
            "interval_days": interval_days, "retired": retired,
            "summary": summarize(_owner_cards(username), now)}
