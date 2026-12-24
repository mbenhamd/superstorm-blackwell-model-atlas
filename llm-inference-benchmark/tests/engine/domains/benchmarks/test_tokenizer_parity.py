"""Offline agreement on ordinary text, including boundaries in the pinned corpus."""

from transformers import AutoTokenizer

from apps.engine.domains.benchmarks.datasets_v3.tokenizer import count_tokens, load_cl100k_tokenizer
from apps.engine.infra.file_loader import DEFAULT_GUIDELLM_TOKENIZER_PATH


def test_local_fast_tokenizer_matches_cl100k() -> None:
    tokenizer = AutoTokenizer.from_pretrained(
        DEFAULT_GUIDELLM_TOKENIZER_PATH, local_files_only=True
    )
    assert tokenizer is not None
    reference = load_cl100k_tokenizer()
    assert tokenizer.vocab_size == 100_256
    sample = (
        "def solve(x: int) -> int:\n"
        "    # Leading spaces + newlines + contractions: don't, we've, it's\n"
        "    return x * 2  # trailing   spaces\n\n"
    )
    assert count_tokens(sample) == 41
    assert count_tokens(" the") == 1
    for text in (
        sample,
        " the" * 64,
        " the",
        " don't WE'LL! You've replied..\n   \n",
        "tête\n\n🐱 中原 12345\r\n\n",
        "Voici l’été !     ",
        "      \n\t",
        "\n \t   𝛂 💡",
        "[unique-prompts] conversation 1050 turn 0:\n",
        "def foo(x):\n    return x + 1234567890\n",
    ):
        assert tokenizer.encode(text, add_special_tokens=False) == reference.encode_ordinary(text)


def test_full_corpus_gate_detects_mismatched_ids_and_row_counts(tmp_path, monkeypatch) -> None:
    import pytest

    from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import PerfWorkloadShape
    from scripts.quality import verify_performance_inputs as check

    monkeypatch.setitem(check.PERF_WORKLOAD_SHAPES, "tiny", PerfWorkloadShape(1, 1, 1, 1, None))
    tokenizer = AutoTokenizer.from_pretrained(
        DEFAULT_GUIDELLM_TOKENIZER_PATH, local_files_only=True
    )
    path = tmp_path / "tiny.jsonl"
    row = '{"prefix":"","prompt_0":" the"}\n'
    path.write_text(row)
    assert check.verify_rows(path, "tiny", tokenizer) == 2
    path.write_text(row * 2)
    with pytest.raises(ValueError, match="conversations"):
        check.verify_rows(path, "tiny", tokenizer)
    path.write_text(row.replace(" the", " the the"))
    with pytest.raises(ValueError, match="prompt_0"):
        check.verify_rows(path, "tiny", tokenizer)


def test_serialized_identity_gate_is_separate_from_corpus_parity(tmp_path, monkeypatch, capsys):
    import hashlib

    import pytest

    from scripts.quality import verify_performance_inputs as check

    path = tmp_path / "tokenizer.json"
    reference = b'{"a":1}'
    monkeypatch.setattr(check, "REFERENCE_TOKENIZER_SHA256", hashlib.sha256(reference).hexdigest())
    monkeypatch.setattr(check, "REFERENCE_TOKENIZER_BYTES", len(reference))
    path.write_bytes(reference)
    assert check.check_tokenizer_file(path, require_reference=True)
    assert "reference MATCH" in capsys.readouterr().out
    for other in (reference + b"\n", b'{"a":2}'):
        path.write_bytes(other)
        assert not check.check_tokenizer_file(path, require_reference=False)
        assert "reference MISMATCH" in capsys.readouterr().out
        with pytest.raises(SystemExit, match="SHA-256"):
            check.check_tokenizer_file(path, require_reference=True)
