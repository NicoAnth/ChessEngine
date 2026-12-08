"""S-8 — les sessions en mémoire sont bornées (LRU + durée de vie)."""
import time

from web.backend.managers.game_manager import GameManager
from web.backend.managers.batch_manager import BatchManager


def test_least_recently_used_session_is_evicted_beyond_the_cap():
    gm = GameManager(max_sessions=3, ttl_seconds=3600)
    a, b, c = gm.create_game(), gm.create_game(), gm.create_game()
    gm.get_session(a)          # a becomes the most recently used
    d = gm.create_game()       # over the cap: b (least recently used) goes
    assert gm.get_session(b) is None
    assert all(gm.get_session(s) is not None for s in (a, c, d))


def test_expired_session_is_dropped(monkeypatch):
    gm = GameManager(max_sessions=10, ttl_seconds=60)
    sid = gm.create_game()
    now = time.monotonic()
    monkeypatch.setattr(time, "monotonic", lambda: now + 61)
    assert gm.get_session(sid) is None


def test_only_recent_batches_are_kept():
    bm = BatchManager(max_batches=2)
    first = bm.create()
    bm.create()
    bm.create()
    assert bm.get(first) is None and len(bm.batches) == 2
