"""Tests des réglages d'arrêt anticipé."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from apps.engine.models.early_stop_settings import (
    EarlyStopMode,
    EarlyStopSettings,
    early_stop_expectation_of,
)
from apps.engine.models.sustainable_throughput import FRONTIER_EXPECTATION


def test_default_is_recommended() -> None:
    settings = EarlyStopSettings()

    assert settings.mode is EarlyStopMode.RECOMMENDED
    assert early_stop_expectation_of(settings) is FRONTIER_EXPECTATION


def test_disabled_has_no_expectation() -> None:
    assert early_stop_expectation_of(EarlyStopSettings(mode=EarlyStopMode.DISABLED)) is None


def test_custom_resolves_both_thresholds() -> None:
    settings = EarlyStopSettings(
        mode=EarlyStopMode.CUSTOM,
        custom_max_itl_ms=25.0,
        custom_min_prefill_tok_s=1200.0,
    )

    expectation = early_stop_expectation_of(settings)

    assert expectation is not None
    assert expectation.name == "custom"
    assert expectation.max_itl_ms == 25.0
    assert expectation.min_prefill_speed_tok_s == 1200.0
    assert expectation.ttft_threshold_ms(1000) == pytest.approx(1000 / 1200.0 * 1000.0)


def test_custom_requires_both_thresholds() -> None:
    with pytest.raises(ValidationError, match="vont ensemble"):
        EarlyStopSettings(mode=EarlyStopMode.CUSTOM, custom_max_itl_ms=25.0)
    with pytest.raises(ValidationError, match="vont ensemble"):
        EarlyStopSettings(mode=EarlyStopMode.CUSTOM, custom_min_prefill_tok_s=1200.0)


def test_custom_without_thresholds_is_refused() -> None:
    with pytest.raises(ValidationError, match="exige les deux seuils"):
        EarlyStopSettings(mode=EarlyStopMode.CUSTOM)


def test_thresholds_go_together_in_other_modes() -> None:
    with pytest.raises(ValidationError, match="vont ensemble"):
        EarlyStopSettings(mode=EarlyStopMode.RECOMMENDED, custom_max_itl_ms=25.0)


@pytest.mark.parametrize("value", [0.0, -1.0])
def test_thresholds_must_be_positive(value: float) -> None:
    with pytest.raises(ValidationError):
        EarlyStopSettings(
            mode=EarlyStopMode.CUSTOM,
            custom_max_itl_ms=value,
            custom_min_prefill_tok_s=1200.0,
        )


def test_unknown_field_is_refused() -> None:
    with pytest.raises(ValidationError):
        EarlyStopSettings.model_validate({"mode": "recommended", "inconnu": 1})
