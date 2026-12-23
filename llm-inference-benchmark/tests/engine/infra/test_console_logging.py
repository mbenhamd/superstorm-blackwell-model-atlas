"""Tests de la reprise du sink console."""

from collections.abc import Iterator

import pytest
from loguru import logger

from apps.engine.infra.console_logging import reclaim_console_logging


@pytest.fixture(autouse=True)
def _reset_logger() -> Iterator[None]:
    yield
    logger.remove()


def test_reclaim_console_logging_writes_info_to_stdout(
    capsys: pytest.CaptureFixture[str],
) -> None:
    reclaim_console_logging()

    logger.info("message de test")

    captured = capsys.readouterr()
    assert "message de test" in captured.out


def test_reclaim_console_logging_is_idempotent(capsys: pytest.CaptureFixture[str]) -> None:
    reclaim_console_logging()
    reclaim_console_logging()

    logger.info("une seule ligne")

    captured = capsys.readouterr()
    assert captured.out.count("une seule ligne") == 1
