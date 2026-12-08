"""In-memory store for batch-analysis jobs.

Each batch holds the per-game summaries; every game is also a normal session in the
game_manager (so the existing review UI can reopen any of them by session_id). Like
game sessions, batches live in RAM and are lost on restart — game summaries attached
to a profile (profile_manager) are the durable record. Only the MAX_BATCHES most
recent batches are kept.
"""
import os
import uuid
from collections import OrderedDict
from typing import Any, Dict, Optional

MAX_BATCHES = int(os.environ.get("MAX_BATCHES", "20"))


class BatchManager:
    def __init__(self, max_batches: int = MAX_BATCHES) -> None:
        self.max_batches = max_batches
        self.batches: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()  # oldest first

    def create(self) -> str:
        batch_id = str(uuid.uuid4())
        self.batches[batch_id] = {"batch_id": batch_id, "status": "running", "games": []}
        while len(self.batches) > self.max_batches:
            self.batches.popitem(last=False)
        return batch_id

    def add_game(self, batch_id: str, summary: Dict[str, Any]) -> None:
        batch = self.batches.get(batch_id)
        if batch is not None:
            batch["games"].append(summary)

    def finish(self, batch_id: str) -> None:
        batch = self.batches.get(batch_id)
        if batch is not None:
            batch["status"] = "done"

    def get(self, batch_id: str) -> Optional[Dict[str, Any]]:
        return self.batches.get(batch_id)


# Global instance
batch_manager = BatchManager()
