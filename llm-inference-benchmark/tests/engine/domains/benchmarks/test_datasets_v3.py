"""Tests du tokeniseur cl100k et du corpus déterministe."""

import pytest

from apps.engine.domains.benchmarks.datasets_v3.corpus import (
    build_corpus_token_ids,
    text_with_exact_token_count,
    wrapped_corpus_slice,
)
from apps.engine.domains.benchmarks.datasets_v3.tokenizer import count_tokens


def test_count_tokens_non_empty() -> None:
    assert count_tokens("hello world") > 0


def test_count_tokens_counts_special_markers_as_text() -> None:
    assert count_tokens("<|endoftext|>") > 0


def test_corpus_is_deterministic() -> None:
    assert build_corpus_token_ids(42) == build_corpus_token_ids(42)


def test_corpus_depends_on_seed() -> None:
    assert build_corpus_token_ids(42) != build_corpus_token_ids(43)


@pytest.mark.parametrize("token_count", [1, 2, 5, 16, 64, 128, 512, 1024, 8192, 32768])
def test_text_with_exact_token_count(token_count: int) -> None:
    text = text_with_exact_token_count(token_count)

    assert count_tokens(text) == token_count


@pytest.mark.parametrize(("token_count", "seed"), [(7, 1), (26, 42), (26, 1)])
def test_text_with_exact_token_count_terminates_on_decode_jump(
    token_count: int,
    seed: int,
) -> None:
    text = text_with_exact_token_count(token_count, seed)

    assert count_tokens(text) == token_count


def test_wrapped_corpus_slice_is_deterministic() -> None:
    first = wrapped_corpus_slice(32)
    second = wrapped_corpus_slice(32)

    assert first == second
    assert count_tokens(first) > 0


def test_negative_token_count_is_rejected() -> None:
    with pytest.raises(ValueError):
        text_with_exact_token_count(-1)


def test_corrupted_asset_is_rejected(monkeypatch: pytest.MonkeyPatch, tmp_path) -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import tokenizer as tokenizer_module

    corrupted = tmp_path / "cl100k_base.tiktoken"
    corrupted.write_bytes(b"corrupted")
    monkeypatch.setattr(tokenizer_module, "CL100K_BASE_PATH", corrupted)
    tokenizer_module.load_cl100k_tokenizer.cache_clear()
    try:
        with pytest.raises(ValueError, match="empreinte"):
            tokenizer_module.load_cl100k_tokenizer()
    finally:
        tokenizer_module.load_cl100k_tokenizer.cache_clear()


# --- 011 : spec v3 ---------------------------------------------------------


def test_v3_turn_shape_and_phases_have_nineteen_turns() -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import spec

    assert len(spec.PERF_TURN_SHAPE_TOKENS) == spec.PERF_TURNS_PER_CONVERSATION
    assert len(spec.PERF_TURN_PHASE_LABELS) == spec.PERF_TURNS_PER_CONVERSATION
    assert spec.PERF_TURN_SHAPE_TOKENS[0] == (2048, 1024)
    assert spec.PERF_TURN_SHAPE_TOKENS[-1] == (1024, 1536)
    assert spec.PERF_TURN_PHASE_LABELS[0] == "kickoff"
    assert spec.PERF_TURN_PHASE_LABELS[-1] == "synthesize"


def test_large_class_footprint_stays_under_v2_worst_case() -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import spec

    footprint = spec.PERF_CLASS_PREFIX_TOKENS[spec.RepoClass.LARGE] + sum(
        prompt + output for prompt, output in spec.PERF_TURN_SHAPE_TOKENS
    )

    assert footprint == 234_752
    assert footprint <= spec.V2_WORST_CASE_CONTEXT_TOKENS


def test_contention_window_defaults_and_counts() -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import spec

    window = spec.PERF_CONTENTION_WINDOW

    assert window.conversations_count == 26
    assert spec.contention_window_class_counts(window) == {
        spec.RepoClass.LARGE: 7,
        spec.RepoClass.MEDIUM: 13,
        spec.RepoClass.SMALL: 6,
    }
    assert spec.contention_window_length(window) == 26
    spec.validate_contention_window(window)


def test_contention_window_rejects_inconsistent_class_totals() -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import spec

    broken = spec.ContentionWindowSpec(conversations_count=26, small_conversations=7)

    with pytest.raises(ValueError, match="incohérente"):
        spec.validate_contention_window(broken)


def test_perf_class_maps_total_the_conversation_count() -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import spec

    assert sum(spec.PERF_CLASS_CONVERSATIONS.values()) == spec.PERF_CONVERSATIONS_COUNT
    assert spec.PERF_CLASS_PREFIX_TOKENS[spec.RepoClass.SMALL] == 8192
    assert spec.PERF_CLASS_PREFIX_TOKENS[spec.RepoClass.MEDIUM] == 32768
    assert spec.PERF_CLASS_PREFIX_TOKENS[spec.RepoClass.LARGE] == 81920
    assert spec.PERF_JITTER_MAX_FRACTION == 0.15


def test_eval_pins_are_consistent() -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import spec

    assert len(spec.EVAL_DOCFINQA_SOURCE_SHA256) == 64
    assert spec.EVAL_DOCFINQA_SOURCE_SIZE_BYTES == 581_393_499
    assert spec.EVAL_TURNS_PER_CONVERSATION == 3
    assert spec.EVAL_MAX_DOC_TOKENS == 380_000
    assert spec.EVAL_BUCKET_UPPER_TOKENS[spec.RepoClass.LARGE] == 380_000
    assert spec.EVAL_ANSWER_MAX_TOKENS == 64
    assert spec.EVAL_EVIDENCE_TURN_TOKEN_RANGES[0] == (0, 0)
    assert spec.EVAL_SMOKE_MAX_DOC_TOKENS <= spec.EVAL_MAX_DOC_TOKENS


# --- 012 : constructeur de performance ------------------------------------


def test_perf_class_sequence_never_has_three_in_a_row() -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import spec
    from apps.engine.domains.benchmarks.datasets_v3.perf_builder import (
        _interleave_class_sequence,
    )

    sequence = _interleave_class_sequence(dict(spec.PERF_CLASS_CONVERSATIONS))

    assert len(sequence) == spec.PERF_CONVERSATIONS_COUNT
    for index in range(2, len(sequence)):
        assert not (sequence[index] is sequence[index - 1] is sequence[index - 2]), (
            f"triplet de {sequence[index]} à l'index {index}"
        )


def test_perf_window_assignments_match_spec_counts() -> None:
    from collections import Counter

    from apps.engine.domains.benchmarks.datasets_v3 import spec
    from apps.engine.domains.benchmarks.datasets_v3.perf_builder import (
        _build_window_assignments,
    )

    window = _build_window_assignments()

    assert len(window) == 26
    classes = Counter(entry.repo_class for entry in window)
    assert classes == {
        spec.RepoClass.LARGE: 7,
        spec.RepoClass.MEDIUM: 13,
        spec.RepoClass.SMALL: 6,
    }
    large_repos = Counter(
        entry.repo_id for entry in window if entry.repo_class is spec.RepoClass.LARGE
    )
    medium_repos = Counter(
        entry.repo_id for entry in window if entry.repo_class is spec.RepoClass.MEDIUM
    )
    assert sorted(large_repos.values(), reverse=True) == [4, 2, 1]
    assert sorted(medium_repos.values(), reverse=True) == [3, 2, 2, 2, 2, 1, 1]


def test_perf_jitter_stays_in_unilateral_bounds() -> None:
    from apps.engine.domains.benchmarks.datasets_v3.perf_builder import _jittered_count

    for target in (1, 2, 384, 768, 1024, 1536, 2048):
        for seed in range(20):
            value = _jittered_count(target, seed, turn_index=3)
            assert round(target * 0.85) - 1 <= value <= target


def test_perf_build_is_deterministic_and_complete(tmp_path) -> None:
    import json
    from pathlib import Path

    from apps.engine.domains.benchmarks.datasets_v3 import spec
    from apps.engine.domains.benchmarks.datasets_v3.perf_builder import (
        PerfBuildParams,
        build_perf_dataset,
    )

    first_path = Path(tmp_path) / "first.jsonl"
    second_path = Path(tmp_path) / "second.jsonl"
    first = build_perf_dataset(
        PerfBuildParams(workload_name="perf", dataset_path=first_path, random_seed=42)
    )
    second = build_perf_dataset(
        PerfBuildParams(workload_name="perf", dataset_path=second_path, random_seed=42)
    )

    assert first.sha256 == second.sha256
    assert first.conversation_count == spec.PERF_CONVERSATIONS_COUNT
    assert first.class_counts == spec.PERF_CLASS_CONVERSATIONS
    assert first.repo_count == {
        spec.RepoClass.SMALL: 24,
        spec.RepoClass.MEDIUM: 48,
        spec.RepoClass.LARGE: 12,
    }
    rows = [json.loads(line) for line in first_path.read_text(encoding="utf-8").splitlines()]
    assert len(rows) == spec.PERF_CONVERSATIONS_COUNT
    assert all(len(row) == 1 + 3 * spec.PERF_TURNS_PER_CONVERSATION for row in rows)


# --- 014 : constructeur d'évaluation --------------------------------------


def _docfinqa_source(count: int = 10) -> list[dict[str, str]]:
    records: list[dict[str, str]] = []
    for doc_index in range(count):
        context = f"Document {doc_index} " + " the" * 500
        for turn_index in range(3):
            answer = str(1000 + doc_index * 10 + turn_index)
            records.append(
                {
                    "Context": context,
                    "Question": f"what is the value for document {doc_index} turn {turn_index}?",
                    "Program": f"value = {answer}\nanswer = value",
                    "Answer": answer,
                }
            )
    return records


def test_eval_distractor_rejects_answer_literal() -> None:
    from apps.engine.domains.benchmarks.datasets_v3.eval_builder import (
        _excerpt_is_distractor,
        _program_numeric_literals,
    )

    assert _program_numeric_literals("net_revenue = 5829\nanswer = 94") == ("5829", "94")
    assert _excerpt_is_distractor("net revenue was 5829", "94", "net_revenue = 5829")
    assert not _excerpt_is_distractor("the company reported revenue", "94", "net_revenue = 5829")


def test_eval_questions_are_deduplicated() -> None:
    from apps.engine.domains.benchmarks.datasets_v3.eval_builder import (
        EvalSourceRecord,
        _deduplicate_questions,
    )

    records = [
        EvalSourceRecord(Context="doc", Question="What is revenue?", Program="", Answer="1"),
        EvalSourceRecord(Context="doc", Question="  what   is revenue? ", Program="", Answer="1"),
        EvalSourceRecord(Context="doc", Question="What is profit?", Program="", Answer="2"),
    ]

    unique = _deduplicate_questions(records)

    assert [record.question for record in unique] == ["What is revenue?", "What is profit?"]

    filtered = _deduplicate_questions(records, exclude=["  WHAT   is   REVENUE? "])
    assert [record.question for record in filtered] == ["What is profit?"]


def test_eval_buckets_follow_doc_token_upper_bounds() -> None:
    from apps.engine.domains.benchmarks.datasets_v3 import spec
    from apps.engine.domains.benchmarks.datasets_v3.eval_builder import _bucket_for_doc_tokens

    assert (
        _bucket_for_doc_tokens(spec.EVAL_BUCKET_UPPER_TOKENS[spec.RepoClass.SMALL])
        is spec.RepoClass.SMALL
    )
    assert (
        _bucket_for_doc_tokens(spec.EVAL_BUCKET_UPPER_TOKENS[spec.RepoClass.SMALL] + 1)
        is spec.RepoClass.MEDIUM
    )
    assert (
        _bucket_for_doc_tokens(spec.EVAL_BUCKET_UPPER_TOKENS[spec.RepoClass.MEDIUM] + 1)
        is spec.RepoClass.LARGE
    )


def test_eval_build_has_one_turn_per_question_and_is_deterministic(tmp_path) -> None:
    import json
    from pathlib import Path

    from apps.engine.domains.benchmarks.datasets_v3 import spec
    from apps.engine.domains.benchmarks.datasets_v3.eval_builder import build_eval_dataset

    source_path = Path(tmp_path) / "source.json"
    source_path.write_text(json.dumps(_docfinqa_source(10)), encoding="utf-8")
    first = build_eval_dataset(
        source_path,
        Path(tmp_path) / "first.jsonl",
        Path(tmp_path) / "first_manifest.json",
    )
    second = build_eval_dataset(
        source_path,
        Path(tmp_path) / "second.jsonl",
        Path(tmp_path) / "second_manifest.json",
    )

    assert first.conversations_count == 10
    assert first.turns_per_conversation == spec.EVAL_TURNS_PER_CONVERSATION
    assert first.output_sha256 == second.output_sha256
    assert first.manifest_sha256 == second.manifest_sha256
    rows = [json.loads(line) for line in first.output_path.read_text(encoding="utf-8").splitlines()]
    assert len(rows) == 10
    assert all(len(row) == 1 + 2 * spec.EVAL_TURNS_PER_CONVERSATION for row in rows)
    assert all("output_tokens_count_0" not in row for row in rows)
    manifest = json.loads(first.manifest_path.read_text(encoding="utf-8"))
    assert len(manifest["conversations"]) == 10
    assert all(
        len(entry["turns"]) == spec.EVAL_TURNS_PER_CONVERSATION
        for entry in manifest["conversations"]
    )


# --- 015 : vérification des datasets v3 -----------------------------------


def test_verification_package_exports_exactly_the_eight_names() -> None:
    from apps.engine.domains.benchmarks import datasets_v3

    assert datasets_v3.__all__ == [
        "EvalBuildReport",
        "PerfBuildParams",
        "PerfBuildReport",
        "VerificationReport",
        "build_eval_dataset",
        "build_perf_dataset",
        "verify_eval_dataset",
        "verify_perf_dataset",
    ]


def test_verify_perf_dataset_runs_every_check_on_a_fresh_build(tmp_path) -> None:
    import json
    from pathlib import Path

    from apps.engine.domains.benchmarks.datasets_v3 import (
        PerfBuildParams,
        build_perf_dataset,
        verify_perf_dataset,
    )
    from apps.engine.domains.benchmarks.datasets_v3.verification import (
        PERF_CHECK_NAMES,
    )

    path = Path(tmp_path) / "perf.jsonl"
    build_perf_dataset(PerfBuildParams(workload_name="agentic-code-long-v3", dataset_path=path))
    report = verify_perf_dataset(path)

    assert [check.name for check in report.checks] == list(PERF_CHECK_NAMES)
    assert report.all_passed
    assert report.dataset_kind == "perf"

    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    rows[0]["prompt_tokens_count_0"] = rows[0]["prompt_tokens_count_0"] + 1
    flipped = Path(tmp_path) / "flipped.jsonl"
    flipped.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
    from apps.engine.domains.benchmarks.datasets_v3.verification import (
        _check_perf_counts_match_emitted_text,
    )

    check = _check_perf_counts_match_emitted_text(rows)
    assert not check.passed
    assert check.details["mismatch_count"] == 1


def test_verify_eval_dataset_runs_every_check_on_a_fresh_build(tmp_path) -> None:
    import json
    from pathlib import Path

    from apps.engine.domains.benchmarks.datasets_v3 import (
        build_eval_dataset,
        verify_eval_dataset,
    )
    from apps.engine.domains.benchmarks.datasets_v3.verification import (
        EVAL_CHECK_NAMES,
        _question_findings,
    )

    source_path = Path(tmp_path) / "source.json"
    source_path.write_text(json.dumps(_docfinqa_source(6)), encoding="utf-8")
    output = Path(tmp_path) / "eval.jsonl"
    manifest_path = Path(tmp_path) / "eval_manifest.json"
    build_eval_dataset(source_path, output, manifest_path)
    report = verify_eval_dataset(output, manifest_path, source_path=source_path)

    assert [check.name for check in report.checks] == list(EVAL_CHECK_NAMES)
    assert report.all_passed
    assert report.dataset_kind == "eval"

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    rows = [json.loads(line) for line in output.read_text(encoding="utf-8").splitlines()]
    assert _question_findings(rows, manifest) == []
    manifest["conversations"][0]["turns"][0]["question"] = "question jamais émise"
    assert _question_findings(rows, manifest)


def test_eval_mml_guard_boundary_and_two_answer_variant() -> None:
    from apps.engine.domains.benchmarks.datasets_v3.verification import (
        _check_eval_mml_guard,
    )

    three = _check_eval_mml_guard(prefix_tokens=399_750, question_tokens=60, answers=3)
    two = _check_eval_mml_guard(prefix_tokens=399_750, question_tokens=60, answers=2)

    assert three.details["worst_case_tokens"] == 400_050
    assert not three.passed
    assert two.details["worst_case_tokens"] == 399_986
    assert two.passed


def test_verification_reports_unloadable_dataset_without_raising(tmp_path) -> None:
    from pathlib import Path

    from apps.engine.domains.benchmarks.datasets_v3 import verify_perf_dataset

    report = verify_perf_dataset(Path(tmp_path) / "absent.jsonl")

    assert not report.all_passed
    assert [check.name for check in report.checks] == ["input_loadable"]
    assert not report.checks[0].passed


def test_perf_worst_case_budget_sums_all_turns_not_single_turn_max() -> None:
    from apps.engine.domains.benchmarks.datasets_v3.spec import (
        PERF_TURNS_PER_CONVERSATION,
        V2_WORST_CASE_CONTEXT_TOKENS,
    )
    from apps.engine.domains.benchmarks.datasets_v3.verification import (
        _check_perf_worst_case_budget,
    )

    # Chaque tour pris isolément reste sous 20k jetons (prefix + max < 102k),
    # mais le cumul des 19 tours (81920 + 19 * 10000 = 271920) dépasse 237056.
    row: dict[str, object] = {"prefix": " the" * 81_920}
    for turn_index in range(PERF_TURNS_PER_CONVERSATION):
        row[f"prompt_tokens_count_{turn_index}"] = 9_000
        row[f"output_tokens_count_{turn_index}"] = 1_000

    check = _check_perf_worst_case_budget([row])

    assert not check.passed
    assert check.details["worst_case_tokens"] > V2_WORST_CASE_CONTEXT_TOKENS


def test_eval_mml_guard_sums_all_turns_and_allows_answers_in_document() -> None:
    from apps.engine.domains.benchmarks.datasets_v3.verification import (
        _check_eval_mml_guard,
        _question_findings,
    )

    # Trois tours de 150k jetons chacun : max=150k (<400k), somme=450k (>400k).
    row = {
        "prefix": "Header\n\nDocument:\nRevenue was 42.5 million.",
        "prompt_0": " the" * 150_000,
        "prompt_1": " the" * 150_000,
        "prompt_2": " the" * 150_000,
    }
    guard = _check_eval_mml_guard([row])
    assert not guard.passed
    assert guard.details["worst_case_tokens"] > 400_000

    # La réponse numérique d'un document financier peut apparaître dans Document:\n...,
    # mais ne doit pas fuiter dans l'en-tête système.
    doc_row = {
        "prefix": "Answer with the final value only.\n\nDocument:\nRevenue was 42.5 million.",
        "prompt_0": "Question: What was revenue?",
        "prompt_1": "Question: What was margin?",
        "prompt_2": "Question: What was net income?",
    }
    manifest = {
        "conversations": [
            {
                "turns": [
                    {"question": "What was revenue?", "answer": "42.5"},
                    {"question": "What was margin?", "answer": "12"},
                    {"question": "What was net income?", "answer": "9"},
                ]
            }
        ]
    }
    assert _question_findings([doc_row], manifest) == []

    leaked_header = {
        **doc_row,
        "prefix": "Answer is 42.5\n\nDocument:\nRevenue was 42.5 million.",
    }
    assert _question_findings([leaked_header], manifest)

    missing_separator = {**doc_row, "prefix": "No document separator here"}
    assert any("Document:" in item for item in _question_findings([missing_separator], manifest))


def test_eval_builder_deduplicates_questions_globally_across_documents(tmp_path) -> None:
    import json
    from pathlib import Path

    from apps.engine.domains.benchmarks.datasets_v3.eval_builder import build_eval_dataset

    shared_question = "What was total revenue in 2021?"
    records = [
        {
            "Context": "Document A " + " the" * 400,
            "Question": shared_question,
            "Program": "a = 10",
            "Answer": "10",
        },
        {
            "Context": "Document A " + " the" * 400,
            "Question": "What was doc A operating income?",
            "Program": "a = 20",
            "Answer": "20",
        },
        {
            "Context": "Document A " + " the" * 400,
            "Question": "What was doc A net income?",
            "Program": "a = 30",
            "Answer": "30",
        },
        {
            "Context": "Document B " + " the" * 400,
            "Question": shared_question,
            "Program": "b = 40",
            "Answer": "40",
        },
        {
            "Context": "Document B " + " the" * 400,
            "Question": "What was doc B operating income?",
            "Program": "b = 50",
            "Answer": "50",
        },
        {
            "Context": "Document B " + " the" * 400,
            "Question": "What was doc B net income?",
            "Program": "b = 60",
            "Answer": "60",
        },
        {
            "Context": "Document B " + " the" * 400,
            "Question": "What was doc B cash flow?",
            "Program": "b = 70",
            "Answer": "70",
        },
    ]
    source_path = Path(tmp_path) / "source.json"
    source_path.write_text(json.dumps(records), encoding="utf-8")
    report = build_eval_dataset(
        source_path,
        Path(tmp_path) / "eval.jsonl",
        Path(tmp_path) / "eval_manifest.json",
    )
    manifest = json.loads(report.manifest_path.read_text(encoding="utf-8"))
    all_questions = [
        turn["question"]
        for conversation in manifest["conversations"]
        for turn in conversation["turns"]
    ]
    assert len(all_questions) == len(set(all_questions))
    assert all_questions.count(shared_question) == 1
