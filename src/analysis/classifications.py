"""Move classification labels — the single list used by the classifier, the stats,
the difficulty score and the API.

The values are the French labels sent to the frontend as-is. Mirror:
web/frontend/src/lib/classifications.ts (keep both in sync).
"""
from enum import StrEnum


class Classification(StrEnum):
    THEORY = "Théorie"            # still in known opening theory
    SUPER = "Super coup"          # the only good move in a complex position
    BEST = "Meilleur coup"        # engine's first choice
    EXCELLENT = "Excellent"
    GOOD = "Bon coup"
    INACCURACY = "Imprécision"
    MISTAKE = "Erreur"
    BLUNDER = "Grosse erreur"
    UNKNOWN = "Inconnu"           # no engine analysis available (degraded mode)


# Every label a real analysis can produce (UNKNOWN excluded), in display order.
ANALYSED = (
    Classification.BEST,
    Classification.EXCELLENT,
    Classification.GOOD,
    Classification.THEORY,
    Classification.SUPER,
    Classification.INACCURACY,
    Classification.MISTAKE,
    Classification.BLUNDER,
)
