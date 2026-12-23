"""Vérification des datasets v3 à travers le runtime GuideLLM réel.

Les fichiers JSONL ne sont pas inspectés comme de simples dictionnaires : le
désérialiseur, le mappeur de colonnes, le finaliseur de requêtes et le
formateur chat-completions de GuideLLM sont exercés avec l'historique accumulé,
comme le fera le benchmark. Les autres contrôles portent sur les comptes
déclarés, les bornes de gigue, la composition de contention et la reproductibilité.
"""

from __future__ import annotations

import json
import re
import tempfile
from collections import Counter
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any, cast

from pydantic import BaseModel, ConfigDict

from apps.engine.domains.benchmarks.datasets_v3.eval_builder import (
    EVAL_MANIFEST_FILE_NAME,
    build_eval_dataset,
)
from apps.engine.domains.benchmarks.datasets_v3.perf_builder import (
    PerfBuildParams,
    build_perf_dataset,
)
from apps.engine.domains.benchmarks.datasets_v3.spec import (
    EVAL_ANSWER_MAX_TOKENS,
    EVAL_BUCKET_UPPER_TOKENS,
    EVAL_MAX_DOC_TOKENS,
    EVAL_SYSTEM_PROMPT,
    EVAL_TURNS_PER_CONVERSATION,
    PERF_CLASS_CONVERSATIONS,
    PERF_CLASS_PREFIX_TOKENS,
    PERF_CLASS_REPO_POOL_SIZE,
    PERF_CONTENTION_WINDOW,
    PERF_CONVERSATIONS_COUNT,
    PERF_JITTER_MAX_FRACTION,
    PERF_TURN_SHAPE_TOKENS,
    PERF_TURNS_PER_CONVERSATION,
    V2_WORST_CASE_CONTEXT_TOKENS,
    RepoClass,
    contention_window_class_counts,
)
from apps.engine.domains.benchmarks.datasets_v3.tokenizer import count_tokens

__all__ = [
    "EVAL_CHECK_NAMES",
    "GLM_MML_TOKENS",
    "PERF_CHECK_NAMES",
    "SimulatedResponse",
    "VerificationCheck",
    "VerificationReport",
    "verify_eval_dataset",
    "verify_perf_dataset",
]

PERF_CHECK_NAMES: tuple[str, ...] = (
    "input_loadable",
    "guidellm_contract_multi_turn",
    "schema_homogeneity",
    "counts_match_emitted_text",
    "shape_compliance_jitter_bounds",
    "composition_class_mix_pools_contention_window",
    "determinism",
)

EVAL_CHECK_NAMES: tuple[str, ...] = (
    "input_loadable",
    "guidellm_contract_natural_eos",
    "schema_homogeneity_fixed_turns",
    "variable_turn_payloads",
    "question_visibility(doc_disjointness)",
    "manifest_matches_declared_source",
    "mml_guard",
    "determinism",
)

GLM_MML_TOKENS = 400_000
_PERF_MODEL = "datasets-v3-verifier"
_EVAL_MODEL = "datasets-v3-verifier"


class VerificationCheck(BaseModel):
    """Un contrôle nommé et son verdict."""

    model_config = ConfigDict(extra="forbid")

    name: str
    passed: bool
    details: dict[str, Any] = {}


class VerificationReport(BaseModel):
    """Rapport ordonné des contrôles d'un dataset."""

    model_config = ConfigDict(extra="forbid")

    dataset_kind: str
    checks: list[VerificationCheck]

    @property
    def all_passed(self) -> bool:
        return all(check.passed for check in self.checks)


class SimulatedResponse(BaseModel):
    """Réponse synthétique utilisée pour reconstruire l'historique d'un tour."""

    model_config = ConfigDict(extra="forbid")

    text: str = "simulated answer"


def verify_perf_dataset(
    dataset_path: Path | str,
    *,
    expected_sha256: str | None = None,
    random_seed: int = 42,
    rebuild: bool = True,
) -> VerificationReport:
    """Vérifie le dataset de performance canonique (300 × 19 tours)."""
    path = Path(dataset_path)
    try:
        rows = _load_rows(path)
    except Exception as exc:  # noqa: BLE001 - contract: report, never raise
        return _unloadable_report("perf", exc)

    checks = [
        _safe_check("input_loadable", lambda: _input_loadable_check(rows)),
        _safe_check(
            "guidellm_contract_multi_turn",
            lambda: _check_perf_guidellm_contract(path, rows),
        ),
        _safe_check("schema_homogeneity", lambda: _check_perf_schema(rows)),
        _safe_check(
            "counts_match_emitted_text",
            lambda: _check_perf_counts_match_emitted_text(rows),
        ),
        _safe_check(
            "shape_compliance_jitter_bounds",
            lambda: _check_perf_shape_compliance(rows),
        ),
        _safe_check(
            "composition_class_mix_pools_contention_window",
            lambda: _check_perf_composition(rows),
        ),
        _safe_check(
            "determinism",
            lambda: _check_perf_determinism(
                path,
                rows,
                expected_sha256=expected_sha256,
                random_seed=random_seed,
                rebuild=rebuild,
            ),
        ),
    ]
    return VerificationReport(dataset_kind="perf", checks=checks)


def verify_eval_dataset(
    dataset_path: Path | str,
    manifest_path: Path | str | None = None,
    *,
    source_path: Path | str | None = None,
    expected_sha256: str | None = None,
) -> VerificationReport:
    """Vérifie le dataset d'évaluation et son manifeste de vérité terrain."""
    path = Path(dataset_path)
    manifest_file = (
        Path(manifest_path)
        if manifest_path is not None
        else path.with_name(EVAL_MANIFEST_FILE_NAME)
    )
    try:
        rows = _load_rows(path)
        manifest = _load_manifest(manifest_file)
    except Exception as exc:  # noqa: BLE001
        return _unloadable_report("eval", exc)

    checks = [
        _safe_check("input_loadable", lambda: _input_loadable_check(rows)),
        _safe_check(
            "guidellm_contract_natural_eos",
            lambda: _check_eval_guidellm_contract(path, rows),
        ),
        _safe_check(
            "schema_homogeneity_fixed_turns",
            lambda: _check_eval_schema(rows),
        ),
        _safe_check(
            "variable_turn_payloads",
            lambda: _check_eval_variable_payloads(rows, manifest),
        ),
        _safe_check(
            "question_visibility(doc_disjointness)",
            lambda: _check_eval_question_visibility(rows, manifest),
        ),
        _safe_check(
            "manifest_matches_declared_source",
            lambda: _check_eval_manifest_matches_source(rows, manifest, source_path=source_path),
        ),
        _safe_check("mml_guard", lambda: _check_eval_mml_guard(rows)),
        _safe_check(
            "determinism",
            lambda: _check_eval_determinism(
                path,
                manifest_file,
                source_path=source_path,
                expected_sha256=expected_sha256,
            ),
        ),
    ]
    return VerificationReport(dataset_kind="eval", checks=checks)


def _safe_check(
    name: str,
    func: Callable[[], VerificationCheck | bool | dict[str, Any]],
) -> VerificationCheck:
    try:
        result = func()
    except Exception as exc:  # noqa: BLE001 - a crash is a failed check
        message = f"crashed: {type(exc).__name__}: {exc}"
        return VerificationCheck(name=name, passed=False, details={"crashed": message})
    if isinstance(result, VerificationCheck):
        return result
    if isinstance(result, bool):
        return VerificationCheck(name=name, passed=result, details={})
    return VerificationCheck(
        name=name, passed=bool(result.get("passed", True)), details=dict(result)
    )


def _unloadable_report(dataset_kind: str, exc: Exception) -> VerificationReport:
    return VerificationReport(
        dataset_kind=dataset_kind,
        checks=[
            VerificationCheck(
                name="input_loadable",
                passed=False,
                details={"error": f"{type(exc).__name__}: {exc}"},
            )
        ],
    )


def _load_rows(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            item = json.loads(line)
            if not isinstance(item, dict):
                raise ValueError("une ligne JSONL doit être un objet")
            rows.append(item)
    if not rows:
        raise ValueError("le dataset est vide")
    return rows


def _load_manifest(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("le manifeste doit être un objet JSON")
    return payload


def _input_loadable_check(rows: Sequence[dict[str, Any]]) -> VerificationCheck:
    if not rows:
        raise ValueError("aucune ligne chargée")
    return VerificationCheck(
        name="input_loadable",
        passed=True,
        details={"rows": len(rows)},
    )


# --- GuideLLM : désérialisation, mapping, finalisation, formatage -------


def _guidellm_graphs(path: Path, limit: int) -> list[Any]:
    """Charge les ``limit`` premières lignes avec le vrai pipeline GuideLLM."""
    from guidellm.data.deserializers.file import JSONFileDatasetDeserializer
    from guidellm.data.finalizers.generative import GenerativeRequestFinalizer
    from guidellm.data.loaders.torch import DatasetsIterator
    from guidellm.data.preprocessors.mappers import GenerativeColumnMapper
    from guidellm.schemas.data.deserializers import FileDataArgs
    from guidellm.schemas.data.finalizers.generative import GenerativeRequestFinalizerArgs
    from guidellm.schemas.data.preprocessors.mappers import GenerativeColumnMapperArgs

    rows = _load_rows(path)[:limit]
    with tempfile.TemporaryDirectory() as directory:
        sample = Path(directory) / "sample.jsonl"
        sample.write_text(
            "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows),
            encoding="utf-8",
        )
        dataset = JSONFileDatasetDeserializer()(
            FileDataArgs(kind="json_file", path=sample),
            cast(Any, lambda: None),
            42,
        )
        if hasattr(dataset, "keys"):
            dataset = dataset["train"]
        mapper = GenerativeColumnMapper(GenerativeColumnMapperArgs())
        finalizer = GenerativeRequestFinalizer(GenerativeRequestFinalizerArgs())
        iterator = DatasetsIterator(
            [cast(Any, dataset)],
            data_samples=len(rows),
            preprocessors=[mapper],
            finalizer=finalizer,
        )
        return list(iterator)


def _format_conversation(
    graph: Any,
    *,
    model: str,
) -> list[dict[str, Any]]:
    from guidellm.backends.openai.request_handlers import (
        ChatCompletionsRequestHandler,
    )
    from guidellm.schemas import GenerationResponse

    handler = ChatCompletionsRequestHandler()
    history: list[tuple[Any, Any]] = []
    bodies: list[dict[str, Any]] = []
    for node in graph.nodes.values():
        request = node.request
        arguments = handler.format(request, history=history or None, model=model)
        _require_body(arguments)
        body = arguments.body
        if not isinstance(body, dict):
            raise ValueError("GuideLLM n'a produit aucun corps de requête")
        bodies.append(body)
        history.append(
            (
                request,
                GenerationResponse(
                    request_id=request.request_id,
                    request_args="{}",
                    text=SimulatedResponse().text,
                ),
            )
        )
    return bodies


def _require_body(arguments: Any) -> None:
    if not getattr(arguments, "body", None):
        raise ValueError("GuideLLM n'a produit aucun corps de requête")


def _message_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(str(part.get("text", "")) for part in content if isinstance(part, dict))
    return ""


def _assert_message_structure(
    messages: Sequence[dict[str, Any]],
    *,
    expected_turns: int,
    prefix: str | None = None,
) -> None:
    expected_roles: list[str] = ["user"]
    for _ in range(expected_turns - 1):
        expected_roles.extend(["assistant", "user"])
    if prefix is not None:
        expected_roles = ["system", *expected_roles]
    roles = [str(message.get("role")) for message in messages]
    if roles != expected_roles:
        raise ValueError(f"rôles inattendus: {roles!r} au lieu de {expected_roles!r}")
    if prefix is not None and _message_text(messages[0].get("content")) != prefix:
        raise ValueError("le préfixe système n'est pas celui du dataset")
    for message in messages:
        if message.get("role") == "user" and not _message_text(message.get("content")):
            raise ValueError("un message utilisateur est vide")


def _check_perf_guidellm_contract(
    path: Path,
    rows: Sequence[dict[str, Any]],
) -> VerificationCheck:
    graphs = _guidellm_graphs(path, limit=2)
    if len(graphs) != 2:
        raise ValueError(f"GuideLLM a produit {len(graphs)} conversations au lieu de 2")
    turns_checked = 0
    for graph, row in zip(graphs, rows[:2], strict=False):
        bodies = _format_conversation(graph, model=_PERF_MODEL)
        if len(bodies) != PERF_TURNS_PER_CONVERSATION:
            raise ValueError(f"conversation à {len(bodies)} tours au lieu de 19")
        prefix = str(row["prefix"])
        for turn_index, body in enumerate(bodies):
            _assert_message_structure(
                body.get("messages", []),
                expected_turns=turn_index + 1,
                prefix=prefix,
            )
            if "max_completion_tokens" not in body or "ignore_eos" not in body:
                raise ValueError("le contrat de sortie multi-tour n'est pas respecté")
            turns_checked += 1
    return VerificationCheck(
        name="guidellm_contract_multi_turn",
        passed=True,
        details={"conversations": len(graphs), "turns": turns_checked},
    )


def _check_eval_guidellm_contract(
    path: Path,
    rows: Sequence[dict[str, Any]],
) -> VerificationCheck:
    graphs = _guidellm_graphs(path, limit=2)
    if len(graphs) != 2:
        raise ValueError(f"GuideLLM a produit {len(graphs)} conversations au lieu de 2")
    turns_checked = 0
    for graph, row in zip(graphs, rows[:2], strict=False):
        bodies = _format_conversation(graph, model=_EVAL_MODEL)
        if len(bodies) != EVAL_TURNS_PER_CONVERSATION:
            raise ValueError(f"conversation à {len(bodies)} tours au lieu de 3")
        prefix = str(row["prefix"])
        for turn_index, body in enumerate(bodies):
            _assert_message_structure(
                body.get("messages", []),
                expected_turns=turn_index + 1,
                prefix=prefix,
            )
            if "max_completion_tokens" in body or "ignore_eos" in body:
                raise ValueError("l'évaluation doit laisser le modèle terminer naturellement")
            turns_checked += 1
    return VerificationCheck(
        name="guidellm_contract_natural_eos",
        passed=True,
        details={"conversations": len(graphs), "turns": turns_checked},
    )


# --- Contrôles de schéma et de comptes ----------------------------------


def _perf_expected_keys() -> set[str]:
    keys = {"prefix"}
    for turn_index in range(PERF_TURNS_PER_CONVERSATION):
        keys.add(f"prompt_{turn_index}")
        keys.add(f"prompt_tokens_count_{turn_index}")
        keys.add(f"output_tokens_count_{turn_index}")
    return keys


def _check_perf_schema(rows: Sequence[dict[str, Any]]) -> VerificationCheck:
    if len(rows) != PERF_CONVERSATIONS_COUNT:
        raise ValueError(f"{len(rows)} lignes au lieu de {PERF_CONVERSATIONS_COUNT}")
    expected = _perf_expected_keys()
    for index, row in enumerate(rows):
        if set(row) != expected:
            missing = expected - set(row)
            extra = set(row) - expected
            raise ValueError(
                f"ligne {index}: clés incohérentes (manquantes={sorted(missing)}, "
                f"en trop={sorted(extra)})"
            )
        if not isinstance(row["prefix"], str):
            raise ValueError(f"ligne {index}: préfixe non textuel")
        for turn_index in range(PERF_TURNS_PER_CONVERSATION):
            for key in (
                f"prompt_{turn_index}",
                f"prompt_tokens_count_{turn_index}",
                f"output_tokens_count_{turn_index}",
            ):
                if key not in row:
                    raise ValueError(f"ligne {index}: clé {key} absente")
    return VerificationCheck(
        name="schema_homogeneity",
        passed=True,
        details={"rows": len(rows), "keys": len(expected)},
    )


def _declared_vs_emitted_prompt_counts(
    rows: Sequence[dict[str, Any]],
) -> list[tuple[int, int, int, int]]:
    mismatches: list[tuple[int, int, int, int]] = []
    for index, row in enumerate(rows):
        for turn_index in range(PERF_TURNS_PER_CONVERSATION):
            declared = int(row[f"prompt_tokens_count_{turn_index}"])
            emitted = count_tokens(str(row[f"prompt_{turn_index}"]))
            if declared != emitted:
                mismatches.append((index, turn_index, declared, emitted))
    return mismatches


def _check_perf_counts_match_emitted_text(
    rows: Sequence[dict[str, Any]],
) -> VerificationCheck:
    mismatches = _declared_vs_emitted_prompt_counts(rows)
    return VerificationCheck(
        name="counts_match_emitted_text",
        passed=not mismatches,
        details={"mismatches": mismatches[:20], "mismatch_count": len(mismatches)},
    )


def _check_perf_shape_compliance(
    rows: Sequence[dict[str, Any]],
) -> VerificationCheck:
    if len(rows) != PERF_CONVERSATIONS_COUNT:
        raise ValueError(f"{len(rows)} conversations au lieu de 300")
    worst_case = 0
    for index, row in enumerate(rows):
        prefix_tokens = count_tokens(str(row["prefix"]))
        repo_class = _repo_class_of_tokens(prefix_tokens)
        conversation_total = prefix_tokens
        for turn_index, (input_tokens, output_tokens) in enumerate(PERF_TURN_SHAPE_TOKENS):
            declared_prompt = int(row[f"prompt_tokens_count_{turn_index}"])
            # 012 mesure le texte émis : l'en-tête de phase et la ligne du
            # dépôt ajoutent quelques jetons au-delà de la cible de forme.
            if abs(declared_prompt - input_tokens) > 64:
                raise ValueError(
                    f"ligne {index} tour {turn_index}: {declared_prompt} jetons "
                    f"d'entrée au lieu de {input_tokens} (±64)"
                )
            output = int(row[f"output_tokens_count_{turn_index}"])
            lower = max(1, round(output_tokens * (1.0 - PERF_JITTER_MAX_FRACTION)))
            if not lower <= output <= output_tokens:
                raise ValueError(
                    f"ligne {index} tour {turn_index}: sortie {output} hors bornes "
                    f"[{lower}, {output_tokens}]"
                )
            conversation_total += declared_prompt + output
        worst_case = max(worst_case, conversation_total)
        if repo_class not in PERF_CLASS_PREFIX_TOKENS:
            raise ValueError(f"ligne {index}: classe de préfixe inconnue")
    passed = worst_case <= V2_WORST_CASE_CONTEXT_TOKENS
    return VerificationCheck(
        name="shape_compliance_jitter_bounds",
        passed=passed,
        details={
            "rows": len(rows),
            "worst_case_tokens": worst_case,
            "budget": {
                "worst_case_tokens": worst_case,
                "budget_tokens": V2_WORST_CASE_CONTEXT_TOKENS,
            },
        },
    )


def _check_perf_worst_case_budget(
    rows: Sequence[dict[str, Any]],
) -> VerificationCheck:
    worst_case = 0
    for row in rows:
        prefix_tokens = count_tokens(str(row["prefix"]))
        turns_total = sum(
            int(row[f"prompt_tokens_count_{turn_index}"])
            + int(row[f"output_tokens_count_{turn_index}"])
            for turn_index in range(PERF_TURNS_PER_CONVERSATION)
        )
        worst_case = max(worst_case, prefix_tokens + turns_total)
    return VerificationCheck(
        name="worst_case_budget",
        passed=worst_case <= V2_WORST_CASE_CONTEXT_TOKENS,
        details={
            "worst_case_tokens": worst_case,
            "budget_tokens": V2_WORST_CASE_CONTEXT_TOKENS,
        },
    )


# --- Composition du dataset de performance ------------------------------


def _repo_id_of_prefix(prefix: str) -> str | None:
    marker = "Repository "
    start = prefix.find(marker)
    if start < 0:
        return None
    rest = prefix[start + len(marker) :]
    repo_id = rest.split(" ", 1)[0].strip()
    return repo_id or None


def _repo_class_of_tokens(tokens: int) -> RepoClass:
    if tokens <= 16_384:
        return RepoClass.SMALL
    if tokens <= 49_152:
        return RepoClass.MEDIUM
    return RepoClass.LARGE


def _classify_rows(rows: Sequence[dict[str, Any]]) -> list[tuple[RepoClass, str]]:
    classified: list[tuple[RepoClass, str]] = []
    for row in rows:
        prefix = str(row["prefix"])
        repo_id = _repo_id_of_prefix(prefix)
        if repo_id is None:
            raise ValueError("préfixe sans identifiant de dépôt")
        repo_class = _repo_class_of_tokens(count_tokens(prefix))
        classified.append((repo_class, repo_id))
    return classified


def _window_repo_conversation_counts(
    rows: Sequence[dict[str, Any]],
) -> dict[RepoClass, int]:
    window = rows[: PERF_CONTENTION_WINDOW.conversations_count]
    counts: Counter[RepoClass] = Counter(repo_class for repo_class, _ in _classify_rows(window))
    return {repo_class: counts.get(repo_class, 0) for repo_class in RepoClass}


def _window_class_matches(rows: Sequence[dict[str, Any]]) -> bool:
    return _window_repo_conversation_counts(rows) == contention_window_class_counts(
        PERF_CONTENTION_WINDOW
    )


def _window_matches_spec(rows: Sequence[dict[str, Any]]) -> bool:
    if not _window_class_matches(rows):
        return False
    window = _classify_rows(rows[: PERF_CONTENTION_WINDOW.conversations_count])
    for repo_class, repetitions in (
        (RepoClass.LARGE, PERF_CONTENTION_WINDOW.large_repo_repetitions),
        (RepoClass.MEDIUM, PERF_CONTENTION_WINDOW.medium_repo_repetitions),
    ):
        counts = Counter(repo_id for klass, repo_id in window if klass is repo_class)
        if sorted(counts.values(), reverse=True) != sorted(repetitions, reverse=True):
            return False
    return True


def _has_no_run_of_three(classes: Sequence[RepoClass]) -> bool:
    return all(
        not (classes[index] is classes[index - 1] is classes[index - 2])
        for index in range(2, len(classes))
    )


def _check_perf_composition(rows: Sequence[dict[str, Any]]) -> VerificationCheck:
    classified = _classify_rows(rows)
    classes = [repo_class for repo_class, _ in classified]
    class_counts = Counter(classes)
    expected_counts = PERF_CLASS_CONVERSATIONS
    if dict(class_counts) != expected_counts:
        raise ValueError(f"mélange de classes {dict(class_counts)} au lieu de {expected_counts}")
    repo_pools: dict[RepoClass, set[str]] = {repo_class: set() for repo_class in RepoClass}
    for repo_class, repo_id in classified:
        repo_pools[repo_class].add(repo_id)
    for repo_class, expected_size in PERF_CLASS_REPO_POOL_SIZE.items():
        if len(repo_pools[repo_class]) != expected_size:
            raise ValueError(
                f"pool {repo_class.value}: {len(repo_pools[repo_class])} dépôts "
                f"au lieu de {expected_size}"
            )
    if not _window_class_matches(rows):
        raise ValueError("la fenêtre de contention n'a pas le mélange de classes attendu")
    if not _window_matches_spec(rows):
        raise ValueError("les répétitions de dépôts de la fenêtre sont incohérentes")
    if not _has_no_run_of_three(classes):
        raise ValueError("trois classes identiques consécutives")
    return VerificationCheck(
        name="composition_class_mix_pools_contention_window",
        passed=True,
        details={
            "class_counts": {key.value: value for key, value in class_counts.items()},
            "repo_counts": {key.value: len(value) for key, value in repo_pools.items()},
            "window_counts": {
                key.value: value for key, value in _window_repo_conversation_counts(rows).items()
            },
        },
    )


# --- Évaluation ----------------------------------------------------------


def _eval_expected_keys() -> set[str]:
    keys = {"prefix"}
    for turn_index in range(EVAL_TURNS_PER_CONVERSATION):
        keys.add(f"prompt_{turn_index}")
        keys.add(f"prompt_tokens_count_{turn_index}")
    return keys


def _check_eval_schema(rows: Sequence[dict[str, Any]]) -> VerificationCheck:
    expected = _eval_expected_keys()
    for index, row in enumerate(rows):
        if set(row) != expected:
            raise ValueError(f"ligne {index}: clés incohérentes")
        if not isinstance(row["prefix"], str):
            raise ValueError(f"ligne {index}: préfixe non textuel")
        for turn_index in range(EVAL_TURNS_PER_CONVERSATION):
            if not isinstance(row[f"prompt_{turn_index}"], str):
                raise ValueError(f"ligne {index}: invite non textuelle")
            if int(row[f"prompt_tokens_count_{turn_index}"]) <= 0:
                raise ValueError(f"ligne {index}: compte d'invite nul")
    return VerificationCheck(
        name="schema_homogeneity_fixed_turns",
        passed=True,
        details={"rows": len(rows), "keys": len(expected)},
    )


def _check_eval_variable_payloads(
    rows: Sequence[dict[str, Any]],
    manifest: dict[str, Any],
) -> VerificationCheck:
    turns = manifest.get("conversations", [])
    if len(turns) != len(rows):
        raise ValueError("manifeste et JSONL n'ont pas le même nombre de conversations")
    for index, row in enumerate(rows):
        prompts = [str(row[f"prompt_{turn_index}"]) for turn_index in range(3)]
        if len(set(prompts)) != len(prompts):
            raise ValueError(f"ligne {index}: invites de tours identiques")
        for turn_index, prompt in enumerate(prompts):
            question = str(turns[index]["turns"][turn_index]["question"])
            if question not in prompt:
                raise ValueError(f"ligne {index} tour {turn_index}: question invisible")
    return VerificationCheck(
        name="variable_turn_payloads",
        passed=True,
        details={"rows": len(rows), "turns": 3},
    )


def _question_findings(
    rows: Sequence[dict[str, Any]],
    manifest: dict[str, Any],
) -> list[str]:
    findings: list[str] = []
    conversations = manifest.get("conversations", [])
    if len(conversations) != len(rows):
        findings.append("manifeste et JSONL n'ont pas le même nombre de conversations")
        return findings
    for index, (row, conversation) in enumerate(zip(rows, conversations, strict=False)):
        prefix = str(row.get("prefix", ""))
        header, separator, document = prefix.partition("Document:\n")
        if not separator:
            findings.append(f"conversation {index}: séparateur 'Document:\\n' absent du préfixe")
            header, document = "", prefix
        for turn_index, turn in enumerate(conversation.get("turns", [])):
            question = str(turn.get("question", "")).strip()
            answer = str(turn.get("answer", "")).strip()
            prompt = str(row.get(f"prompt_{turn_index}", ""))
            if not question:
                findings.append(f"conversation {index} tour {turn_index}: question vide")
                continue
            if question not in prompt:
                findings.append(
                    f"conversation {index} tour {turn_index}: question absente de l'invite"
                )
            if question.casefold() in document.casefold():
                findings.append(
                    f"conversation {index} tour {turn_index}: question présente dans le document"
                )
            if answer and header and header.strip() != EVAL_SYSTEM_PROMPT:
                pattern = rf"(?<![\w.]){re.escape(answer)}(?![\w.])"
                if re.search(pattern, header, re.IGNORECASE):
                    findings.append(
                        f"conversation {index} tour {turn_index}: réponse présente dans l'en-tête "
                        "du préfixe"
                    )
    return findings


def _check_eval_question_visibility(
    rows: Sequence[dict[str, Any]],
    manifest: dict[str, Any],
) -> VerificationCheck:
    findings = _question_findings(rows, manifest)
    return VerificationCheck(
        name="question_visibility(doc_disjointness)",
        passed=not findings,
        details={"findings": findings[:20], "finding_count": len(findings)},
    )


def _check_eval_manifest_matches_source(
    rows: Sequence[dict[str, Any]],
    manifest: dict[str, Any],
    *,
    source_path: Path | str | None = None,
) -> VerificationCheck:
    conversations = manifest.get("conversations", [])
    if len(conversations) != len(rows):
        raise ValueError("le manifeste ne couvre pas toutes les lignes")
    if manifest.get("turns_per_conversation") != EVAL_TURNS_PER_CONVERSATION:
        raise ValueError("turns_per_conversation incohérent")
    for index, conversation in enumerate(conversations):
        turns = conversation.get("turns", [])
        if len(turns) != EVAL_TURNS_PER_CONVERSATION:
            raise ValueError(f"conversation {index}: {len(turns)} tours")
        doc_tokens = int(conversation.get("doc_tokens", 0))
        if doc_tokens <= 0 or doc_tokens > EVAL_MAX_DOC_TOKENS:
            raise ValueError(f"conversation {index}: taille de document invalide")
        if conversation.get("bucket") not in {item.value for item in RepoClass}:
            raise ValueError(f"conversation {index}: classe invalide")
        if doc_tokens > EVAL_BUCKET_UPPER_TOKENS[RepoClass(conversation["bucket"])]:
            raise ValueError(f"conversation {index}: classe incohérente avec la taille")
    source_sha = str(manifest.get("source_sha256", ""))
    if len(source_sha) != 64:
        raise ValueError("source_sha256 absent ou invalide")
    if source_path is not None:
        import hashlib

        actual = hashlib.sha256(Path(source_path).read_bytes()).hexdigest()
        if actual != source_sha:
            raise ValueError("le manifeste ne référence pas la source fournie")
    return VerificationCheck(
        name="manifest_matches_declared_source",
        passed=True,
        details={"conversations": len(conversations), "source_sha256": source_sha},
    )


def _check_eval_mml_guard(
    rows: Sequence[dict[str, Any]] | None = None,
    manifest: dict[str, Any] | None = None,
    *,
    prefix_tokens: int | None = None,
    question_tokens: int = 0,
    turns: int = EVAL_TURNS_PER_CONVERSATION,
    answers: int = EVAL_TURNS_PER_CONVERSATION,
) -> VerificationCheck:
    """Borne le pire tour contre la limite de contexte GLM (400k)."""
    del manifest
    worst_case = 0
    worst_detail: dict[str, Any] = {}
    candidates: list[tuple[int, int, int]] = []
    if rows is not None:
        for index, row in enumerate(rows):
            current_prefix = count_tokens(str(row.get("prefix", "")))
            turn_prompts = [
                count_tokens(str(row[f"prompt_{turn_index}"]))
                for turn_index in range(turns)
                if f"prompt_{turn_index}" in row
            ]
            current_question = sum(turn_prompts) if turn_prompts else question_tokens
            candidates.append((index, current_prefix, current_question))
    if prefix_tokens is not None:
        candidates.append((-1, prefix_tokens, question_tokens))
    if not candidates:
        candidates.append((-1, 0, question_tokens))
    for index, current_prefix, current_question in candidates:
        total = current_prefix + current_question + answers * EVAL_ANSWER_MAX_TOKENS + turns * 16
        if total > worst_case:
            worst_case = total
            worst_detail = {
                "conversation": index,
                "prefix_tokens": current_prefix,
                "question_tokens": current_question,
                "answers": answers,
                "turns": turns,
            }
    return VerificationCheck(
        name="mml_guard",
        passed=worst_case <= GLM_MML_TOKENS,
        details={
            "worst_case_tokens": worst_case,
            "budget_tokens": GLM_MML_TOKENS,
            **worst_detail,
        },
    )


# --- Reproductibilité ----------------------------------------------------


def _check_perf_determinism(
    path: Path,
    rows: Sequence[dict[str, Any]],
    *,
    expected_sha256: str | None,
    random_seed: int,
    rebuild: bool,
) -> VerificationCheck:
    import hashlib

    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if expected_sha256 is not None and actual != expected_sha256:
        raise ValueError("l'empreinte du dataset ne correspond pas à l'attendue")
    if not rebuild:
        return VerificationCheck(
            name="determinism",
            passed=True,
            details={"sha256": actual, "rebuilt": False},
        )
    with tempfile.TemporaryDirectory() as directory:
        rebuilt = build_perf_dataset(
            PerfBuildParams(
                workload_name="agentic-code-long-v3",
                dataset_path=Path(directory) / "perf.jsonl",
                random_seed=random_seed,
            )
        )
        rebuilt_sha = rebuilt.sha256
    if rebuilt_sha != actual:
        raise ValueError("une reconstruction avec la même graine change le fichier")
    return VerificationCheck(
        name="determinism",
        passed=True,
        details={"sha256": actual, "rows": len(rows), "rebuilt": True},
    )


def _check_eval_determinism(
    path: Path,
    manifest_path: Path,
    *,
    source_path: Path | str | None,
    expected_sha256: str | None,
) -> VerificationCheck:
    import hashlib

    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    manifest_bytes = manifest_path.read_bytes()
    if expected_sha256 is not None and actual != expected_sha256:
        raise ValueError("l'empreinte du dataset ne correspond pas à l'attendue")
    if source_path is None:
        return VerificationCheck(
            name="determinism",
            passed=True,
            details={"sha256": actual, "rebuilt": False, "reason": "source absente"},
        )
    with tempfile.TemporaryDirectory() as directory:
        rebuilt = build_eval_dataset(
            Path(source_path),
            Path(directory) / "eval.jsonl",
            Path(directory) / "eval_manifest.json",
        )
        rebuilt_sha = rebuilt.output_sha256
        rebuilt_manifest = (Path(directory) / "eval_manifest.json").read_bytes()
    if rebuilt_sha != actual:
        raise ValueError("une reconstruction avec la même source change le JSONL")
    if rebuilt_manifest != manifest_bytes:
        raise ValueError("une reconstruction avec la même source change le manifeste")
    return VerificationCheck(
        name="determinism",
        passed=True,
        details={
            "sha256": actual,
            "manifest_sha256": hashlib.sha256(manifest_bytes).hexdigest(),
            "rebuilt": True,
        },
    )
