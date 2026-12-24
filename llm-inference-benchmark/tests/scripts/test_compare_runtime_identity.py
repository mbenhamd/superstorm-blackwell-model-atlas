"""The offline comparison must disclose only the two runtime keys."""

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

from apps.engine.models.reference_identity import (
    reference_runtime_config_key,
    reference_runtime_config_of,
)
from apps.engine.models.run_identity import runtime_config_key
from scripts.quality.compare_runtime_identity import main

_ROOT = Path(__file__).resolve().parents[2]
_DEFAULT_KEYS = "Atlas 364ba77e2b603ef4\nReference 7830765182d77f09\n"
_SGLANG_KEYS = "Atlas afef5de5d9642e56\nReference d057cb5befbf7365\n"
_SGLANG = {
    "extra_args": {
        "speculative_algorithm": "NEXTN",
        "speculative_num_steps": 3,
        "chunked_prefill_size": 16384,
        "max_running_requests": 128,
        "mem_fraction_static": 0.88,
        "context_length": 131072,
        "kv-cache-dtype": "fp8_e4m3",
        "attention-backend": "aiter",
    }
}


@pytest.mark.parametrize(
    ("config", "expected", "status", "output"),
    [
        ({}, None, 0, _DEFAULT_KEYS),
        (_SGLANG, "d057cb5befbf7365", 0, _SGLANG_KEYS),
        (_SGLANG, "afef5de5d9642e56", 1, _SGLANG_KEYS),
    ],
)
def test_module_compares_original_input_without_writing(
    tmp_path: Path, config: dict[str, Any], expected: str | None, status: int, output: str
) -> None:
    path = tmp_path / "private-input.json"
    payload = json.dumps({**config, "target": "private-target"}).encode()
    path.write_bytes(payload)
    command = [sys.executable, "-m", "scripts.quality.compare_runtime_identity", str(path)]
    if expected is not None:
        command.extend(["--expect-reference-key", expected])
    result = subprocess.run(command, cwd=_ROOT, capture_output=True, text=True)
    assert result.returncode == status
    assert result.stdout == output
    assert result.stderr == ""
    assert path.read_bytes() == payload
    assert list(tmp_path.iterdir()) == [path]


@pytest.mark.parametrize(
    "payload",
    [
        b"\xff",
        b'{"private": ',
        b"null",
        b"[]",
        b'{"system_config": {"max_num_seqs": 2}}',
        b'{"runtime_config": {}}',
        b'{"model":"private","model":"different"}',
        rb'{"extra_args":{"key":0,"\u006bey":1}}',
        b'{"extra_args":{"nested":[NaN]}}',
        b'{"value":Infinity}',
        b'{"value":-Infinity}',
        b'{"value":1e999}',
        b'{"campaign_recipe_sha256":"private-invalid-digest"}',
        b'{"request_body_amendments":[42]}',
    ],
)
def test_invalid_input_never_echoes_a_path_field_or_parser_error(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], payload: bytes
) -> None:
    path = tmp_path / "private-input.json"
    path.write_bytes(payload)
    assert main([str(path)]) == 2
    assert capsys.readouterr() == ("", "")


@pytest.mark.parametrize(
    "args",
    [
        ["--unexpected-private-option"],
        ["--expect-reference-key"],
        ["--expect-reference-key", "ABCDEF0123456789"],
        ["--expect-reference-key", "0123456789abcde"],
        ["--expect-reference-key", "0123456789abcdef0"],
        ["--expect-reference-key", "0123456789abcdeg"],
        ["--expect-reference-key", "7830765182d77f09"] * 2,
    ],
)
def test_invalid_arguments_are_silent(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], args: list[str]
) -> None:
    path = tmp_path / "private-input.json"
    path.write_text("{}", encoding="utf-8")
    assert main([str(path), *args]) == 2
    assert capsys.readouterr() == ("", "")


def test_missing_input_is_silent(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main([]) == 2
    assert main([str(tmp_path / "private-missing.json")]) == 2
    assert main([str(tmp_path)]) == 2
    assert capsys.readouterr() == ("", "")


@pytest.mark.parametrize(
    "config",
    [
        {"row": {"system_config": {"max_num_seqs": 2}}},
        {"rows": [{"runtime_config": {}}]},
        {"extra_args": {"max-running-requests": [3]}},
        {"extra_args": {"speculative_num_steps": None}},
        {"extra_args": {"speculative_algorithm": {"algorithm": "NEXTN"}}},
        {"extra_args": ["--max-running-requests=3"]},
        {"extra_args": ""},
        {"vllm_options": []},
        {"serving_env": False},
        {"extra_args": {"context-length": 2, "context_length": 2}},
        {"extra_args": {"Quantization": "fp8", "quantization": "nvfp4"}},
        {"extra_args": {"model-path": "Org/Test-FP8"}},
        {"model": "default", "extra_args": {"MODEL_PATH": "Org/Test-FP8"}},
        {"model": "  ", "extra_args": {"Model-Path": "Org/Test-FP8"}},
        {"request_body_amendments": {"flag": True}},
        {"request_body_amendments": "flag"},
        {"request_body_amendments": None},
        {"request_body_amendments": ["flag", {"path": "b", "value": "2"}]},
    ],
)
def test_ambiguous_or_unsupported_shapes_are_silent(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], config: dict[str, Any]
) -> None:
    path = tmp_path / "config.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    assert main([str(path)]) == 2
    assert capsys.readouterr() == ("", "")


@pytest.mark.parametrize("key", ["Attention-Config", "engram_config"])
@pytest.mark.parametrize(
    "value",
    [
        {},
        {"use_thp": True},
        "invalid JSON",
        "[]",
        '{"outer":{"name":1,"name":2}}',
        '{"value":NaN}',
        '{"value":1e999}',
    ],
)
def test_embedded_configs_require_strict_json_object_strings(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], key: str, value: object
) -> None:
    path = tmp_path / "config.json"
    path.write_text(json.dumps({"extra_args": {key: value}}), encoding="utf-8")
    assert main([str(path)]) == 2
    assert capsys.readouterr() == ("", "")


@pytest.mark.parametrize(
    "config",
    [
        {
            "extra_args": None,
            "vllm_options": None,
            "serving_env": None,
            "request_body_amendments": {},
        },
        {"extra_args": {"Quantization": "modelopt_fp4"}},
        {"extra_args": {"model_path": "Org/Test-FP8"}},
        {"model": "Org/Test-FP8", "extra_args": {"Model-Path": "Org/Other-NVFP4"}},
        {
            "extra_args": {
                "attention-config": '{"backend":"FLASH_ATTN","flash_attn_version":4}',
                "Engram-Config": '{"use_thp":true}',
            },
            "request_body_amendments": ["z=2", "a=1"],
        },
    ],
)
def test_supported_options_reach_both_codecs_unchanged(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], config: dict[str, Any]
) -> None:
    path = tmp_path / "config.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    assert main([str(path)]) == 0
    atlas = runtime_config_key(config)
    reference = reference_runtime_config_key(reference_runtime_config_of(config))
    assert capsys.readouterr() == (f"Atlas {atlas}\nReference {reference}\n", "")
