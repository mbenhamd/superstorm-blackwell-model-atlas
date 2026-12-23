"""Reprise du sink console après l'import de guidellm."""

import sys

from loguru import logger


def _console_sink(message: str) -> None:
    """Écrit sur le ``sys.stdout`` du processus émetteur (picklable, spawn-safe)."""
    stream = sys.stdout
    stream.write(str(message))
    stream.flush()


def reclaim_console_logging() -> None:
    """Réinstalle un sink INFO unique après le ``logger.remove()`` de guidellm."""
    logger.remove()
    logger.add(_console_sink, level="INFO")
