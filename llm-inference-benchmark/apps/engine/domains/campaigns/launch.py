"""Empreinte portable de la commande de service et de ses artefacts."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping, Sequence


def launch_sha256(
    repo: str,
    revision: str,
    image: str,
    command: Sequence[str],
    args: Sequence[str],
    env: Mapping[str, str],
) -> str:
    """Conserve l'ordre de argv et normalise seulement l'ordre des clés."""
    payload = [repo, revision, image, command, args, env]
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
