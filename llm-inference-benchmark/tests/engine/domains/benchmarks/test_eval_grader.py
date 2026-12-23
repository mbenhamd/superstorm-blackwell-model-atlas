"""Tests de la notation d'évaluation et du préflight de contexte."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import requests

from apps.engine.domains.benchmarks import eval_grader
from apps.engine.domains.benchmarks.datasets_v3.eval_builder import (
    EVAL_MANIFEST_FILE_NAME,
    EvalConversationRecord,
    EvalManifest,
    EvalTurnRecord,
)
from apps.engine.domains.benchmarks.datasets_v3.spec import RepoClass
from apps.engine.domains.benchmarks.eval_grader import (
    EVAL_SCORES_FILE_NAME,
    EvalScores,
    GradingError,
    _assert_every_question_joined,
    _assert_request_count_matches_questions,
    _assert_retention_kept_request_args,
    _ContentJoin,
    _derive_argless_questions,
    _derive_dispatch_chain_successors,
    _join_questions_by_content,
    _load_run_inputs,
    _longest_suffix_question,
    _question_by_conversation_turn,
    answers_match,
    assert_eval_context_fits,
    grade_eval_run,
    load_eval_scores,
    normalize_answer,
    wilson_interval,
)
from apps.engine.domains.benchmarks.eval_preflight import (
    CHAT_TEMPLATE_ALLOWANCE_TOKENS,
    EvalPreflightError,
    _deepest_request_contents,
    _sut_token_count,
    preflight_eval_tokenizer,
)


def _manifest(
    conversations: list[tuple[int, list[tuple[int, str, str]]]] | None = None,
) -> EvalManifest:
    if conversations is None:
        conversations = [
            (0, [(0, "What is revenue?", "42.0"), (1, "What is margin?", "12.5")]),
            (1, [(0, "What is revenue?", "43.0"), (1, "What is margin?", "13.5")]),
        ]
    records = [
        EvalConversationRecord(
            conversation_index=index,
            doc_tokens=1000,
            bucket=RepoClass.SMALL,
            turns=[
                EvalTurnRecord(turn=turn, question=question, answer=answer)
                for turn, question, answer in turns
            ],
        )
        for index, turns in conversations
    ]
    return EvalManifest(
        source_sha256="0" * 64,
        max_doc_tokens=380_000,
        turns_per_conversation=len(records[0].turns) if records else 0,
        conversations=records,
    )


def _request(
    conversation_index: int,
    turn: int,
    question: str,
    output: str | None,
    *,
    conversation_id: str | None = None,
    status: str = "completed",
    request_args: Any | None = None,
    include_args: bool = True,
) -> dict[str, Any]:
    body = {
        "messages": [
            {"role": "system", "content": "system"},
            {
                "role": "user",
                "content": f"Question: {question}\n\nAnswer with the final value only.",
            },
        ]
    }
    stats: dict[str, Any] = {
        "request_args": (json.dumps({"body": body}) if request_args is None else request_args),
        "output": output,
        "info": {
            "conversation_id": conversation_id or f"conv-{conversation_index}",
            "turn_index": turn,
            "request_id": f"req-{conversation_index}-{turn}",
            "status": status,
        },
    }
    if not include_args:
        stats["request_args"] = None
    return stats


def _report(*requests: dict[str, Any], benchmark_count: int = 1) -> dict[str, Any]:
    benchmarks = [
        {
            "requests": {
                "successful": list(requests),
                "errored": [],
                "incomplete": [],
            }
        }
        for _ in range(benchmark_count)
    ]
    return {"benchmarks": benchmarks}


def _write_run(
    tmp_path: Path,
    manifest: EvalManifest,
    report: dict[str, Any],
) -> Path:
    tmp_path.mkdir(parents=True, exist_ok=True)
    (tmp_path / "benchmarks.json").write_text(json.dumps(report), encoding="utf-8")
    (tmp_path / EVAL_MANIFEST_FILE_NAME).write_text(manifest.model_dump_json(), encoding="utf-8")
    return tmp_path


def _requests_for_manifest(
    manifest: EvalManifest,
    outputs: dict[tuple[int, int], str | None] | None = None,
) -> list[dict[str, Any]]:
    outputs = outputs or {}
    requests: list[dict[str, Any]] = []
    for conversation in manifest.conversations:
        for question in conversation.turns:
            requests.append(
                _request(
                    conversation.conversation_index,
                    question.turn,
                    question.question,
                    outputs.get((conversation.conversation_index, question.turn), question.answer),
                )
            )
    return requests


def test_normalize_answer_strips_currency_and_grouping() -> None:
    assert normalize_answer(" $1,234.50 ") == "1234.50"
    assert normalize_answer("1,234") == "1234"
    assert normalize_answer("12,5 %") == "12.5"
    assert normalize_answer("12,50") == "12.50"
    assert normalize_answer(".5") == ".5"
    assert normalize_answer("-.5") == "-.5"
    assert normalize_answer("  Yes. ") == "yes"


def test_gt_decimals_is_private_but_pinned() -> None:
    from apps.engine.domains.benchmarks.eval_grader import _gt_decimals

    assert _gt_decimals("42") == 0
    assert _gt_decimals("42.0") == 1
    assert _gt_decimals("$1,234.50") == 2


def test_answers_match_requires_numeric_value_and_decimals() -> None:
    assert answers_match("42.0", "42.0")
    assert answers_match("$42.00", "42.00")
    assert answers_match("42.0", "42.0 ")
    assert answers_match(".5", "0.5")
    assert not answers_match("42", "42.0")
    assert not answers_match("42.0", "42")
    assert not answers_match("42.1", "42.0")
    assert not answers_match("", "")
    assert not answers_match(None, "42")


def test_answers_match_non_numeric_fallback() -> None:
    assert answers_match("Yes.", "yes")
    assert not answers_match("no", "yes")


def test_wilson_interval_brackets_proportion() -> None:
    low, high = wilson_interval(5, 10)
    assert 0.0 <= low < 0.5 < high <= 1.0
    assert low < 0.5 < high


def test_wilson_interval_zero_total_is_uninformative() -> None:
    assert wilson_interval(0, 0) == (0.0, 1.0)


def test_wilson_interval_rejects_out_of_range() -> None:
    with pytest.raises(ValueError):
        wilson_interval(3, 2)
    with pytest.raises(ValueError):
        wilson_interval(True, 2)


def test_longest_suffix_question_prefers_longest() -> None:
    questions = ["revenue", "What is revenue?"]
    assert _longest_suffix_question("Question: What is revenue?", questions) == "What is revenue?"


def test_join_by_content_handles_shared_questions_and_prefixes() -> None:
    manifest = _manifest(
        [
            (
                0,
                [
                    (0, "What is revenue?", "42.0"),
                    (1, "What is revenue growth?", "7.0"),
                ],
            ),
            (
                1,
                [
                    (0, "What is revenue?", "43.0"),
                    (1, "What is revenue growth?", "8.0"),
                ],
            ),
        ]
    )
    requests = [
        _request(0, 0, "What is revenue?", "42.0", conversation_id="a"),
        _request(0, 1, "What is revenue growth?", "7.0", conversation_id="a"),
        _request(1, 0, "What is revenue?", "43.0", conversation_id="b"),
        _request(1, 1, "What is revenue growth?", "8.0", conversation_id="b"),
    ]
    joined = _join_questions_by_content(requests, manifest)
    assert [(item.conversation_index, item.turn) for item in joined] == [
        (0, 0),
        (0, 1),
        (1, 0),
        (1, 1),
    ]
    assert [item.request["output"] for item in joined] == ["42.0", "7.0", "43.0", "8.0"]


def test_content_join_never_assigns_one_request_to_two_questions() -> None:
    manifest = _manifest([(0, [(0, "What is revenue?", "42.0"), (1, "What is margin?", "12.5")])])
    request = _request(0, 0, "What is revenue?", "42.0")
    request["info"].pop("turn_index")

    joined = _join_questions_by_content([request], manifest)

    assert [(item.conversation_index, item.turn) for item in joined] == [(0, 0)]
    assert joined[0].request is request


def test_content_join_accepts_manifest_first_or_requests_first() -> None:
    manifest = _manifest()
    requests = _requests_for_manifest(manifest)
    by_manifest = _ContentJoin(manifest, requests).join()
    by_requests = _ContentJoin(requests, manifest).join()
    assert [(item.conversation_index, item.turn) for item in by_manifest] == [
        (item.conversation_index, item.turn) for item in by_requests
    ]


def test_join_derives_argless_requests_from_turn_index() -> None:
    manifest = _manifest()
    requests = [
        _request(
            0,
            0,
            "What is revenue?",
            "42.0",
            request_args=json.dumps({"body": {"messages": []}}),
        ),
        _request(
            0,
            1,
            "What is margin?",
            "12.5",
            request_args=json.dumps({"body": {"messages": []}}),
        ),
    ]
    joined = _join_questions_by_content(requests, manifest)
    assert [(item.conversation_index, item.turn) for item in joined] == [(0, 0), (0, 1)]
    assert _derive_argless_questions(requests, manifest) == joined


def test_dispatch_chain_successors_fill_missing_turns() -> None:
    manifest = _manifest()
    joined = [_join_questions_by_content(_requests_for_manifest(manifest)[:1], manifest)[0]]
    successors = _derive_dispatch_chain_successors(joined, manifest, 0)
    assert [(item.conversation_index, item.turn) for item in successors] == [
        (0, 0),
        (0, 1),
    ]


def test_question_by_conversation_turn() -> None:
    manifest = _manifest()
    question = _question_by_conversation_turn(manifest, 1, 1)
    assert question is not None
    assert question.question == "What is margin?"
    assert _question_by_conversation_turn(manifest, 9, 0) is None


def test_assert_every_question_joined_rejects_missing() -> None:
    manifest = _manifest()
    joined = _join_questions_by_content(_requests_for_manifest(manifest)[:1], manifest)
    with pytest.raises(GradingError, match="jointure incomplète"):
        _assert_every_question_joined(joined, manifest)


def test_assert_request_count_matches_questions_rejects_sampling() -> None:
    manifest = _manifest()
    with pytest.raises(GradingError, match="sample_size"):
        _assert_request_count_matches_questions(
            _report(_request(0, 0, "What is revenue?", "42.0")), manifest
        )


def test_assert_request_count_chooses_single_matching_level() -> None:
    manifest = _manifest()
    requests = _requests_for_manifest(manifest)
    report = {
        "benchmarks": [
            {"requests": {"successful": requests[:2], "errored": [], "incomplete": []}},
            {"requests": {"successful": requests, "errored": [], "incomplete": []}},
        ]
    }
    chosen = _assert_request_count_matches_questions(report, manifest)
    assert len(chosen["requests"]["successful"]) == 4


def test_assert_request_count_rejects_ambiguous_levels() -> None:
    manifest = _manifest()
    requests = _requests_for_manifest(manifest)
    report = _report(*requests, benchmark_count=2)
    with pytest.raises(GradingError, match="un seul niveau"):
        _assert_request_count_matches_questions(report, manifest)


def test_grade_eval_run_prefers_successful_retry(tmp_path: Path) -> None:
    manifest = _manifest([(0, [(0, "What is revenue?", "42.0")])])
    errored = _request(0, 0, "What is revenue?", None, status="errored")
    successful = _request(0, 0, "What is revenue?", "42.0")
    run = _write_run(tmp_path, manifest, _report(errored, successful))
    scores = grade_eval_run(run)
    assert scores.total == 1
    assert scores.correct == 1


def test_assert_retention_rejects_missing_args() -> None:
    with pytest.raises(GradingError, match="request_args absent"):
        _assert_retention_kept_request_args(
            [_request(0, 0, "What is revenue?", "42.0", include_args=False)]
        )


def test_assert_retention_rejects_argless_body() -> None:
    with pytest.raises(GradingError, match="sans contenu"):
        _assert_retention_kept_request_args(
            [
                _request(
                    0,
                    0,
                    "What is revenue?",
                    "42.0",
                    request_args=json.dumps({"body": {"messages": []}}),
                )
            ]
        )


def test_grade_eval_run_end_to_end_and_reload(tmp_path: Path) -> None:
    manifest = _manifest()
    run = _write_run(tmp_path, manifest, _report(*_requests_for_manifest(manifest)))
    scores = grade_eval_run(run, "chat")
    assert scores.total == 4
    assert scores.correct == 4
    assert scores.accuracy == 1.0
    assert [bucket.bucket for bucket in scores.buckets] == ["S"]
    assert (run / EVAL_SCORES_FILE_NAME).is_file()
    reloaded = load_eval_scores(run)
    assert reloaded == scores
    summary = reloaded.compact_summary()
    assert summary["correct"] == 4
    assert summary["buckets"][0]["bucket"] == "S"


def test_write_eval_scores_cleans_its_unique_temporary_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    scores = EvalScores(
        correct=0,
        total=0,
        accuracy=0.0,
        wilson_low=0.0,
        wilson_high=1.0,
    )

    def failing_replace(self: Path, target: str | Path) -> None:
        raise OSError("remplacement interrompu")

    monkeypatch.setattr(Path, "replace", failing_replace)
    with pytest.raises(OSError, match="remplacement"):
        eval_grader._write_eval_scores(tmp_path, scores)

    assert not list(tmp_path.glob(".eval_scores.yml.*.tmp"))


def test_grade_eval_run_counts_errored_and_empty_outputs_as_incorrect(
    tmp_path: Path,
) -> None:
    manifest = _manifest([(0, [(0, "What is revenue?", "42.0"), (1, "What is margin?", "")])])
    requests = [
        _request(0, 0, "What is revenue?", None, status="errored"),
        _request(0, 1, "What is margin?", ""),
    ]
    run = _write_run(tmp_path, manifest, _report(*requests))
    scores = grade_eval_run(run)
    assert scores.total == 2
    assert scores.correct == 0
    assert scores.wilson_low == 0.0


def test_grade_eval_run_rejects_sampled_report(tmp_path: Path) -> None:
    manifest = _manifest()
    requests = _requests_for_manifest(manifest)
    run = _write_run(tmp_path, manifest, _report(requests[0]))
    with pytest.raises(GradingError, match="sample_size"):
        grade_eval_run(run)


def test_grade_eval_run_accepts_completion_regime(tmp_path: Path) -> None:
    manifest = _manifest([(0, [(0, "What is revenue?", "42.0")])])
    stats = {
        "request_args": json.dumps(
            {"body": {"prompt": "Question: What is revenue?\n\nAnswer with the final value only."}}
        ),
        "output": "42.0",
        "info": {
            "conversation_id": "c",
            "turn_index": 0,
            "request_id": "r",
            "status": "completed",
        },
    }
    run = _write_run(tmp_path, manifest, _report(stats))
    scores = grade_eval_run(run, "completion")
    assert scores.correct == 1


def test_grade_eval_run_preserves_natural_eos_regime(tmp_path: Path) -> None:
    manifest = _manifest([(0, [(0, "What is revenue?", "42.0")])])
    run = _write_run(tmp_path, manifest, _report(*_requests_for_manifest(manifest)))
    scores = grade_eval_run(run, "natural_eos")
    assert scores.request_regime == "natural_eos"
    assert scores.correct == 1


def test_grade_eval_run_rejects_unknown_regime(tmp_path: Path) -> None:
    manifest = _manifest()
    run = _write_run(tmp_path, manifest, _report(*_requests_for_manifest(manifest)))
    with pytest.raises(GradingError, match="request_regime"):
        grade_eval_run(run, "streaming")


def test_load_run_inputs_finds_nested_manifest(tmp_path: Path) -> None:
    manifest = _manifest()
    run = _write_run(tmp_path, manifest, _report(*_requests_for_manifest(manifest)))
    nested = run / "dataset"
    nested.mkdir()
    (run / EVAL_MANIFEST_FILE_NAME).replace(nested / EVAL_MANIFEST_FILE_NAME)
    report, loaded = _load_run_inputs(run)
    assert report["benchmarks"]
    assert loaded.conversations[0].conversation_index == 0


def test_load_eval_scores_missing_raises(tmp_path: Path) -> None:
    with pytest.raises(GradingError, match="absents"):
        load_eval_scores(tmp_path)


def test_assert_eval_context_fits() -> None:
    assert_eval_context_fits({"max_model_len": 400_000}, 400_000)
    with pytest.raises(GradingError, match="insuffisant"):
        assert_eval_context_fits({"max_model_len": 131_072}, 400_000)
    with pytest.raises(GradingError, match="absent"):
        assert_eval_context_fits({}, 400_000)


def _write_jsonl(path: Path, rows: list[dict[str, Any]]) -> Path:
    path.write_text("\n".join(json.dumps(row) for row in rows) + "\n", encoding="utf-8")
    return path


def test_deepest_request_contents_uses_cumulative_chain(tmp_path: Path) -> None:
    path = _write_jsonl(
        tmp_path / "eval.jsonl",
        [
            {
                "prefix": "small",
                "prompt_0": "a" * 1000,
                "prompt_tokens_count_0": 1000,
                "prompt_1": "b",
                "prompt_tokens_count_1": 1,
                "prompt_2": "c",
                "prompt_tokens_count_2": 1,
            },
            {
                "prefix": "large",
                "prompt_0": "a",
                "prompt_tokens_count_0": 1,
                "prompt_1": "b",
                "prompt_tokens_count_1": 1,
                "prompt_2": "z" * 5000,
                "prompt_tokens_count_2": 5000,
            },
        ],
    )
    deepest = _deepest_request_contents(path, 1)
    assert len(deepest) == 1
    assert "z" * 5000 in deepest[0]


def test_preflight_raises_when_deepest_exceeds_budget(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = _write_jsonl(
        tmp_path / "eval.jsonl",
        [{"prefix": "p", "prompt_0": "q", "prompt_tokens_count_0": 1}],
    )
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight._sut_token_count",
        lambda *_args, **_kwargs: 1000,
    )
    with pytest.raises(EvalPreflightError, match="contexte insuffisant"):
        preflight_eval_tokenizer(
            "http://sut", path, 1500, turns_per_conversation=3, answer_max_tokens=64
        )


def test_preflight_passes_when_deepest_fits(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = _write_jsonl(
        tmp_path / "eval.jsonl",
        [{"prefix": "p", "prompt_0": "q", "prompt_tokens_count_0": 1}],
    )
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight._sut_token_count",
        lambda *_args, **_kwargs: 100,
    )
    assert (
        preflight_eval_tokenizer(
            "http://sut", path, 1000, turns_per_conversation=3, answer_max_tokens=64
        )
        is None
    )
    assert CHAT_TEMPLATE_ALLOWANCE_TOKENS > 0


def test_preflight_empty_dataset_raises(tmp_path: Path) -> None:
    path = _write_jsonl(tmp_path / "eval.jsonl", [{"prefix": "p"}])
    with pytest.raises(EvalPreflightError, match="aucune requête"):
        preflight_eval_tokenizer("http://sut", path, 1000)


class _FakeResponse:
    def __init__(self, payload: dict[str, Any], status_code: int = 200) -> None:
        self._payload = payload
        self.status_code = status_code

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise requests.HTTPError(f"HTTP {self.status_code}")

    def json(self) -> dict[str, Any]:
        return self._payload


def test_sut_token_count_reads_count(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight.requests.post",
        lambda *_args, **_kwargs: _FakeResponse({"count": 123}),
    )
    assert _sut_token_count("http://sut", "hello") == 123


def test_sut_token_count_authenticates_to_the_pinned_origin(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    def fake_post(*_args: Any, **kwargs: Any) -> _FakeResponse:
        captured.update(kwargs)
        return _FakeResponse({"count": 123})

    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "http://127.0.0.1")
    monkeypatch.setattr("apps.engine.domains.benchmarks.eval_preflight.requests.post", fake_post)

    assert _sut_token_count("http://127.0.0.1", "hello") == 123
    assert captured["headers"] == {"Authorization": "Bearer test-secret"}
    assert captured["allow_redirects"] is False


def test_sut_token_count_fails_closed_on_authenticated_refusal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "http://127.0.0.1")
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight.requests.post",
        lambda *_args, **_kwargs: _FakeResponse({}, status_code=401),
    )

    with pytest.raises(EvalPreflightError, match="refused authenticated"):
        _sut_token_count("http://127.0.0.1", "hello")


def test_sut_token_count_rejects_auth_origin_mismatch_before_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BENCH_ENDPOINT_API_KEY", "test-secret")
    monkeypatch.setenv("BENCH_ENDPOINT_AUTH_ORIGIN", "http://trusted")
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight.requests.post", lambda *_a, **_k: None
    )

    with pytest.raises(EvalPreflightError, match="authentication configuration"):
        _sut_token_count("http://other", "hello")


def test_sut_token_count_reads_tokens(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight.requests.post",
        lambda *_args, **_kwargs: _FakeResponse({"tokens": [1, 2, 3]}),
    )
    assert _sut_token_count("http://sut", "hello") == 3


def test_sut_token_count_rejects_negative_count(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight.requests.post",
        lambda *_args, **_kwargs: _FakeResponse({"count": -1}),
    )
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight.count_tokens",
        lambda _content: 7,
    )
    assert _sut_token_count("http://sut", "hello") == 7


def test_sut_token_count_rejects_redirect_without_following_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    def fake_post(*_args: Any, **kwargs: Any) -> _FakeResponse:
        captured.update(kwargs)
        return _FakeResponse({"count": 99}, status_code=302)

    monkeypatch.setattr("apps.engine.domains.benchmarks.eval_preflight.requests.post", fake_post)
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight.count_tokens",
        lambda _content: 7,
    )
    assert _sut_token_count("http://sut", "hello") == 7
    assert captured["allow_redirects"] is False


def test_sut_token_count_falls_back_to_cl100k(monkeypatch: pytest.MonkeyPatch) -> None:
    def _raise(*_args: Any, **_kwargs: Any) -> Any:
        raise requests.ConnectionError("down")

    monkeypatch.setattr("apps.engine.domains.benchmarks.eval_preflight.requests.post", _raise)
    monkeypatch.setattr(
        "apps.engine.domains.benchmarks.eval_preflight.count_tokens",
        lambda _content: 7,
    )
    assert _sut_token_count("http://sut", "hello") == 7


def test_compact_summary_does_not_include_full_questions() -> None:
    manifest = _manifest()
    run_requests = _requests_for_manifest(manifest)
    scores = EvalScores(
        correct=4,
        total=4,
        accuracy=1.0,
        wilson_low=0.0,
        wilson_high=1.0,
        questions=[],
        buckets=[],
    )
    summary = scores.compact_summary()
    assert "questions" not in summary
    assert run_requests
