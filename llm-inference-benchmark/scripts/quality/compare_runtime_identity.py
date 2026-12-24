"""Compare Atlas and reference runtime keys from one local system_config JSON object."""

import argparse
import json
import math
import re
from pathlib import Path
from typing import Any

from apps.engine.constants import VLLM_OPTION_UNSPECIFIED_VALUE
from apps.engine.models.reference_identity import (
    reference_runtime_config_key,
    reference_runtime_config_of,
)
from apps.engine.models.reference_weights import reference_weights_path_of
from apps.engine.models.run_identity import runtime_config_key


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError
    return fields


def _finite_float(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError
    return value


def _json_object(text: str) -> dict[str, Any]:
    data = json.loads(
        text,
        object_pairs_hook=_unique_object,
        parse_constant=_finite_float,
        parse_float=_finite_float,
    )
    if not isinstance(data, dict):
        raise ValueError
    return data


def _validate_extras(config: dict[str, Any]) -> None:
    raw = config.get("extra_args") or {}
    extras = {key.lower().replace("-", "_"): value for key, value in raw.items()}
    if any(value is None or isinstance(value, (list, dict)) for value in extras.values()):
        raise ValueError
    if len(extras) != len(raw):
        raise ValueError
    # The reference fallback reads only the literal model_path key.
    if "model_path" in extras and reference_weights_path_of(config).strip() in {
        "",
        VLLM_OPTION_UNSPECIFIED_VALUE,
    }:
        raise ValueError
    for key in ("attention_config", "engram_config"):
        if key in extras:
            if not isinstance(extras[key], str):
                raise ValueError
            _json_object(extras[key])


def _contains_row(value: object) -> bool:
    if isinstance(value, dict):
        return bool({"system_config", "runtime_config"} & value.keys()) or any(
            _contains_row(item) for item in value.values()
        )
    return isinstance(value, list) and any(_contains_row(item) for item in value)


def _read_config(path: Path) -> dict[str, Any]:
    data = _json_object(path.read_text(encoding="utf-8"))
    # A wrapped experiment row would otherwise compare two default projections.
    if _contains_row(data):
        raise ValueError
    for key in ("extra_args", "vllm_options", "serving_env"):
        if data.get(key) is not None and not isinstance(data[key], dict):
            raise ValueError
    _validate_extras(data)
    # The reference only consumes lists. Atlas also serializes no amendments as {}.
    amendments = data.get("request_body_amendments", [])
    if amendments != {} and (
        not isinstance(amendments, list) or not all(isinstance(item, str) for item in amendments)
    ):
        raise ValueError
    return data


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False, exit_on_error=False)
    parser.add_argument("system_config", type=Path, help="Local UTF-8 JSON with no enclosing row")
    parser.add_argument(
        "--expect-reference-key",
        action="append",
        metavar="KEY",
        help="Exit 1 if the reference key differs from these 16 lowercase hex digits",
    )
    try:
        args = parser.parse_args(argv)
        expected = args.expect_reference_key or []
        if len(expected) > 1 or (expected and not re.fullmatch(r"[a-f0-9]{16}", expected[0])):
            return 2
        config = _read_config(args.system_config)
        atlas = runtime_config_key(config)
        reference = reference_runtime_config_key(reference_runtime_config_of(config))
    except (argparse.ArgumentError, OSError, ValueError, TypeError, OverflowError, RecursionError):
        # Parser and codec errors can contain private paths, arguments or field values.
        return 2
    print(f"Atlas {atlas}")
    print(f"Reference {reference}")
    return 1 if expected and reference != expected[0] else 0


if __name__ == "__main__":
    raise SystemExit(main())
