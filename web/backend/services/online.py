"""What the Chess.com and Lichess services share: the error they raise and the
identity of a game across sources, so the same game is never stored twice.

A game fetched from Chess.com or Lichess and the same game imported from a PGN file
must get the same key: it is read from the PGN headers alone (Chess.com [Link],
Lichess [Site]), never from the API payload, whose URLs differ from the headers.
"""
import re
from typing import Dict, Optional

_HEADER = re.compile(r'^\[(\w+)\s+"(.*)"\]\s*$', re.MULTILINE)
# Lichess writes its game URL as https://lichess.org/<id> or .../game/<id>; a player's
# view adds 4 characters to the 8-character game id.
_LICHESS_GAME = re.compile(r"^https?://(?:www\.)?lichess\.org/(?:game/)?([A-Za-z0-9]{8})")


class ExternalServiceError(Exception):
    """Chess.com or Lichess could not be reached or answered an error."""


def pgn_headers(pgn: str) -> Dict[str, str]:
    """Tag pairs of the first game of a PGN text (cheap: no move parsing)."""
    head = (pgn or "").split("\n\n", 1)[0]
    return {name: value for name, value in _HEADER.findall(head)}


def url_key(headers: Dict[str, str]) -> Optional[str]:
    """The game's own URL when the headers carry one, normalised; else None."""
    link = headers.get("Link") or ""
    if link.startswith("http"):
        return link
    site = headers.get("Site") or ""
    lichess = _LICHESS_GAME.match(site)
    if lichess:
        return f"https://lichess.org/{lichess.group(1)}"
    if site.startswith("http") and "/game/" in site:
        return site
    return None
