"""Lecture des profils de campagne et application à un banc existant.

Le CSV MI355X décrit des recettes de lancement, pas des mesures. Un profil
« prêt » porte une image, une révision de poids, un moteur, un TP et un
contexte exploitables. Un profil « en attente » conserve son motif : il reste
visible dans l'application et ne doit lancer aucun appel.

Les fixtures locales utilisent le même format, avec un endpoint simulé déjà
démarré. Le profil ne remplace jamais la cible ni le nom de modèle servi : il
fournit les paramètres effectifs (TP, contexte, séquences, quantization) et
l'identité de recette (id, révision, image, moteur).
"""

from __future__ import annotations

import csv
import json
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path
from typing import Any

from apps.engine.constants import DATASETS_SETTINGS_PATH, PROJECT_ROOT
from apps.engine.domains.benchmarks.dataset import (
    GRADED_WORKLOAD_MIN_MODEL_LEN,
    load_datasets_from_yml,
)
from apps.engine.domains.benchmarks.datasets_v3.perf_workloads import PERF_WORKLOAD_SHAPES
from apps.engine.domains.benchmarks.datasets_v3.spec import V2_WORST_CASE_CONTEXT_TOKENS
from apps.engine.domains.campaigns.launch import launch_sha256
from apps.engine.models.dataset import Dataset
from apps.engine.models.metadata import SystemMetadata, launch_standard_reasons

CAMPAIGN_ROOT = PROJECT_ROOT / "config" / "campaigns"
DEFAULT_CAMPAIGN_FILE = CAMPAIGN_ROOT / "mi355x.csv"
FIXTURE_CAMPAIGN_FILE = CAMPAIGN_ROOT / "local-fixtures.csv"
CAMPAIGN_SOURCES: dict[str, Path] = {
    "campaign": DEFAULT_CAMPAIGN_FILE,
    "fixtures": FIXTURE_CAMPAIGN_FILE,
}

# Moteurs connus du manifeste. ``vllm-atom`` reste une variante vLLM ; ``atom``
# et ``max`` ne partagent pas le contrat OpenAI utilisé par le runner.
_ENGINE_FAMILIES = {
    "vllm": "vllm",
    "vllm-atom": "vllm",
    "sglang": "sglang",
    "atom": "atom",
    "max": "max",
}
_RUNNABLE_ENGINES = frozenset({"vllm", "sglang"})
_PENDING_MARKERS = ("pending", "blocked", "en attente", "no verified")
_REQUIRED_FIELDS = ("repo", "revision", "engine", "image", "tp", "context_cap")


class CampaignProfileError(ValueError):
    """Profil inconnu, incomplet ou incompatible avec le manifeste."""


@dataclass(frozen=True)
class CampaignProfile:
    """Une ligne du CSV de campagne, normalisée et qualifiée."""

    profile_id: str
    scope: str
    key: str
    repo: str
    revision: str
    engine: str
    engine_family: str
    image: str
    tp: int | None
    context_cap: int | None
    max_sequences: int | None
    entrypoint: str
    args: tuple[str, ...]
    env: dict[str, str]
    preview: str
    notes: str
    recorded_model_name: str
    status: str
    pending_reason: str = ""
    family: str = ""
    raw: Mapping[str, str] = field(default_factory=dict, repr=False, compare=False)

    @property
    def ready(self) -> bool:
        return self.status == "ready"

    @property
    def served_model_name(self) -> str:
        """Nom servi déclaré dans les arguments, sans supposer sa présence."""
        return _arg_value(self.args, "--served-model-name")

    @property
    def hardware(self) -> str:
        """Matériel de la campagne, déduit de l'espace de noms des identifiants.

        Les recettes ``MI-*`` viennent de la campagne MI355X. Les fixtures
        ``FIX-*`` sont volontairement indépendantes du matériel : un endpoint
        simulé peut tourner sur un autre GPU sans invalider la recette. Un
        identifiant hors de l'espace ``MI-*`` ne permet donc pas de prouver le
        matériel, et la comparaison est omise.
        """
        return "MI355X" if self.profile_id.startswith("MI-") else ""

    @property
    def quantization(self) -> str | None:
        return _arg_value(self.args, "--quantization") or _arg_value(self.args, "--quant")

    @property
    def max_model_len(self) -> int | None:
        value = _arg_value(self.args, "--max-model-len") or _arg_value(
            self.args, "--context-length"
        )
        return _positive_int(value)

    @property
    def tensor_parallel_size(self) -> int | None:
        value = _arg_value(self.args, "--tensor-parallel-size") or _arg_value(
            self.args, "--tp-size"
        )
        return _positive_int(value)

    @property
    def launch_digest(self) -> str:
        return launch_sha256(
            self.repo, self.revision, self.image, [self.entrypoint], self.args, self.env
        )

    @property
    def single_client(self) -> bool:
        return (
            self.ready
            and self.hardware == "MI355X"
            and self.scope
            in {"coding", "runtime comparison", "Mistral probe", "Mistral TP4", "context opt-in"}
        )

    def as_dict(self, workloads: Mapping[str, Dataset] | None = None) -> dict[str, Any]:
        """Vue API stable, sans champ privé ni secret d'environnement."""
        return {
            "id": self.profile_id,
            "single_client": self.single_client,
            "workload_issues": {
                name: issues
                for name, dataset in (workloads or {}).items()
                if self.hardware and self.ready and (issues := workload_issues(self, name, dataset))
            },
            "scope": self.scope,
            "key": self.key,
            "repo": self.repo,
            "revision": self.revision,
            "engine": self.engine,
            "engine_family": self.engine_family,
            "image": self.image,
            "tp": self.tp,
            "context_cap": self.context_cap,
            "max_sequences": self.max_sequences,
            "entrypoint": self.entrypoint,
            "served_model_name": self.served_model_name,
            "quantization": self.quantization,
            "max_model_len": self.max_model_len,
            "preview": self.preview,
            "notes": self.notes,
            "recorded_model_name": self.recorded_model_name,
            "status": self.status,
            "pending_reason": self.pending_reason,
            "family": self.family,
        }


def _positive_int(value: str | None) -> int | None:
    if value is None or not str(value).strip():
        return None
    try:
        number = int(str(value).strip())
    except ValueError:
        return None
    return number if number > 0 else None


def _arg_value(args: Iterable[str], flag: str) -> str:
    values = tuple(args)
    for index, value in enumerate(values):
        if value == flag and index + 1 < len(values):
            return values[index + 1]
        prefix = f"{flag}="
        if value.startswith(prefix):
            return value[len(prefix) :]
    return ""


def _engine_family(engine: str) -> str:
    return _ENGINE_FAMILIES.get(engine.strip().lower(), "")


def _family_of(repo: str) -> str:
    name = repo.strip().rstrip("/").rsplit("/", 1)[-1].lower()
    for prefix in ("deepseek", "mistral", "qwen", "glm", "gemma", "llama", "gpt-oss", "kimi"):
        if name.startswith(prefix):
            return prefix
    # Un nom hors des familles connues (``gpt2``, identifiant interne) ne
    # prouve aucune famille : le traiter comme inconnu évite un faux conflit
    # avec une recette dont la famille est, elle, établie.
    return ""


def _pending_reason(row: Mapping[str, str], *, engine_family: str) -> str:
    notes = str(row.get("notes") or "").strip()
    preview = str(row.get("preview") or "").strip()
    lowered = f"{notes} {preview}".lower()
    missing = [name for name in _REQUIRED_FIELDS if not str(row.get(name) or "").strip()]
    if missing:
        detail = ", ".join(missing)
        return f"champs manquants : {detail}" + (f" ; {notes}" if notes else "")
    invalid_numbers = [
        name
        for name in ("tp", "context_cap")
        if str(row.get(name) or "").strip() and _positive_int(row.get(name)) is None
    ]
    if invalid_numbers:
        detail = ", ".join(invalid_numbers)
        return f"valeurs numériques invalides : {detail}" + (f" ; {notes}" if notes else "")
    if engine_family not in _RUNNABLE_ENGINES:
        engine = str(row.get("engine") or "").strip() or "(vide)"
        return f"moteur non exécutable par le runner : {engine}" + (f" ; {notes}" if notes else "")
    if any(marker in lowered for marker in _PENDING_MARKERS):
        return notes or preview or "profil marqué en attente"
    return ""


def _mi355x_issue(row: Mapping[str, str], args: list[str], engine: str) -> str:
    if not re.fullmatch(r"[a-f0-9]{40}", row.get("revision") or ""):
        return "révision Hub non épinglée"
    if not re.fullmatch(r"[^@\s]+@sha256:[a-f0-9]{64}", row.get("image") or ""):
        return "digest d’image absent ou invalide"
    if not (row.get("entrypoint") or "").strip() or not _arg_value(args, "--served-model-name"):
        return "commande ou nom servi absent"
    # Le volume vérifié par la plateforme est la source de ces poids.
    # Une révision Hub déclarée ne doit pas masquer un chargement distant.
    prefix = (
        ["-m", "sglang.launch_server", "--model-path", "/model"]
        if engine == "sglang"
        else ["serve", "/model"]
    )
    if args[: len(prefix)] != prefix or any(
        flag.partition("=")[0].replace("_", "-") in {"--model", "--model-path", "--revision"}
        for flag in args[len(prefix) :]
    ):
        return "chargement attendu depuis le montage de révision vérifié /model"
    if _positive_int(row.get("tp")) not in (1, 2, 4, 8):
        return "TP incompatible avec le nœud de huit GPU"
    flags = (
        ("--tp-size", "--context-length", "--max-running-requests")
        if engine == "sglang"
        else ("--tensor-parallel-size", "--max-model-len", "--max-num-seqs")
    )
    for name, flag in zip(("tp", "context_cap", "max_sequences"), flags, strict=True):
        expected = _positive_int(row.get(name))
        matches = [arg for arg in args if arg.partition("=")[0] == flag]
        if (
            expected is None
            or len(matches) != 1
            or _positive_int(_arg_value(args, flag)) != expected
        ):
            return f"{name} incompatible avec {flag}"
    return ""


def _parse_row(row: Mapping[str, str]) -> CampaignProfile:
    profile_id = str(row.get("id") or "").strip()
    if not profile_id:
        raise CampaignProfileError("profil sans identifiant")
    args_raw = str(row.get("args_json") or "").strip()
    try:
        args_value = json.loads(args_raw) if args_raw else []
    except json.JSONDecodeError as exc:
        raise CampaignProfileError(f"{profile_id} : args_json illisible : {exc}") from exc
    if not isinstance(args_value, list) or not all(isinstance(item, str) for item in args_value):
        raise CampaignProfileError(f"{profile_id} : args_json doit être une liste de chaînes")
    env_raw = str(row.get("env_json") or "").strip()
    try:
        env_value = json.loads(env_raw) if env_raw else {}
    except json.JSONDecodeError as exc:
        raise CampaignProfileError(f"{profile_id} : env_json illisible : {exc}") from exc
    if not isinstance(env_value, dict) or not all(
        isinstance(key, str) and isinstance(value, str) for key, value in env_value.items()
    ):
        raise CampaignProfileError(f"{profile_id} : env_json doit être un objet de chaînes")
    engine = str(row.get("engine") or "").strip().lower()
    engine_family = _engine_family(engine)
    reason = _pending_reason(row, engine_family=engine_family)
    if not reason and profile_id.startswith("MI-"):
        reason = _mi355x_issue(row, args_value, engine_family)
    return CampaignProfile(
        profile_id=profile_id,
        scope=str(row.get("scope") or "").strip(),
        key=str(row.get("key") or "").strip(),
        repo=str(row.get("repo") or "").strip(),
        revision=str(row.get("revision") or "").strip(),
        engine=engine,
        engine_family=engine_family,
        image=str(row.get("image") or "").strip(),
        tp=_positive_int(row.get("tp")),
        context_cap=_positive_int(row.get("context_cap")),
        max_sequences=_positive_int(row.get("max_sequences")),
        entrypoint=str(row.get("entrypoint") or "").strip(),
        args=tuple(args_value),
        env=dict(env_value),
        preview=str(row.get("preview") or "").strip(),
        notes=str(row.get("notes") or "").strip(),
        recorded_model_name=str(row.get("recorded_model_name") or "").strip(),
        status="pending" if reason else "ready",
        pending_reason=reason,
        family=_family_of(str(row.get("repo") or "")),
        raw=dict(row),
    )


def outside_mi355x_campaign(repo: str) -> bool:
    """Seul l'export MXFP4 de LightSeek est admis dans la famille Inkling."""
    if repo == "lightseekorg/Inkling-MXFP4":
        return False
    model = re.sub(r"[^a-z0-9]", "", repo.rsplit("/", 1)[-1].lower())
    return bool(re.search(r"glm52(?![0-9])|inkling|qwen[0-9]*flashnext", model))


def load_campaign_profiles(path: str | Path = DEFAULT_CAMPAIGN_FILE) -> tuple[CampaignProfile, ...]:
    """Charge toutes les lignes d'un CSV, dans l'ordre du fichier."""
    source = Path(path)
    if not source.is_file():
        raise CampaignProfileError(f"fichier de campagne introuvable : {source}")
    with source.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames is None:
            raise CampaignProfileError(f"CSV sans en-tête : {source}")
        profiles = tuple(_parse_row(row) for row in reader)
    for profile in profiles:
        if profile.hardware and outside_mi355x_campaign(profile.repo):
            raise CampaignProfileError(f"{profile.profile_id} : modèle hors campagne MI355X")
    if not profiles:
        raise CampaignProfileError(f"CSV vide : {source}")
    if len({profile.profile_id for profile in profiles}) != len(profiles):
        raise CampaignProfileError("identifiant de profil de campagne dupliqué")
    return profiles


def load_campaign_profile(
    profile_id: str,
    path: str | Path = DEFAULT_CAMPAIGN_FILE,
) -> CampaignProfile:
    """Retourne un profil par identifiant, avec refus explicite s'il est en attente."""
    wanted = str(profile_id).strip()
    for profile in load_campaign_profiles(path):
        if profile.profile_id == wanted:
            return profile
    known = ", ".join(profile.profile_id for profile in load_campaign_profiles(path)[:8])
    raise CampaignProfileError(f"profil de campagne inconnu : {wanted} (exemples : {known})")


def _runtime_engine(runtime_version: str) -> str:
    from apps.engine.models.run_identity import parse_runtime

    parsed = parse_runtime(runtime_version)
    return parsed.engine if parsed is not None else ""


def apply_campaign_profile(metadata: SystemMetadata, profile: CampaignProfile) -> SystemMetadata:
    """Applique une recette prête aux métadonnées d'un endpoint déjà démarré.

    Le manifeste reste la source de la cible, du runtime et du nom servi. Le
    profil ne peut donc pas changer silencieusement de moteur : une divergence
    est refusée avant tout appel.
    """
    if not profile.ready:
        raise CampaignProfileError(
            f"profil {profile.profile_id} en attente : {profile.pending_reason}"
        )
    manifest_family = _family_of(metadata.model)
    if manifest_family and profile.family and manifest_family != profile.family:
        raise CampaignProfileError(
            f"profil {profile.profile_id} : famille de poids {profile.family!r} "
            f"incompatible avec le modèle du manifeste {metadata.model!r}"
        )
    manifest_repo = (metadata.model or "").strip().rstrip("/").lower()
    profile_repo = profile.repo.strip().rstrip("/").lower()
    if manifest_repo and profile_repo and manifest_repo != profile_repo:
        raise CampaignProfileError(
            f"profil {profile.profile_id} : dépôt de poids {profile.repo!r} "
            f"incompatible avec le modèle du manifeste {metadata.model!r}"
        )
    manifest_hardware = (metadata.gpu_type or "").strip().upper()
    profile_hardware = profile.hardware.upper()
    if manifest_hardware and profile_hardware and manifest_hardware != profile_hardware:
        raise CampaignProfileError(
            f"profil {profile.profile_id} : matériel {profile.hardware!r} "
            f"incompatible avec le GPU du manifeste {metadata.gpu_type!r}"
        )
    runtime_engine = _runtime_engine(metadata.runtime_version)
    if runtime_engine and runtime_engine != profile.engine_family:
        raise CampaignProfileError(
            f"profil {profile.profile_id} : moteur {profile.engine!r} incompatible "
            f"avec le runtime du manifeste {metadata.runtime_version!r}"
        )
    if metadata.observed_launch_sha256 and not profile.hardware:
        raise CampaignProfileError("un profil de test ne peut pas remplacer un lancement annoté")
    if profile.hardware:
        if not metadata.manifest_sha256 or metadata.observed_launch_sha256 != profile.launch_digest:
            raise CampaignProfileError(
                f"profil {profile.profile_id} : manifeste absent ou différent "
                "(dépôt, révision, image, commande, arguments ou environnement)"
            )
        if not metadata.target.strip():
            raise CampaignProfileError(f"profil {profile.profile_id} : route KServe absente")
        if (
            manifest_hardware != profile_hardware
            or metadata.model_identity != metadata.canonical_model_name
            or metadata.num_gpus != profile.tp
            or metadata.max_system_replicas != 1
            or metadata.served_model_name != profile.served_model_name
            or metadata.max_model_len != profile.context_cap
            or metadata.max_num_seqs != profile.max_sequences
            or metadata.tensor_parallel_size != profile.tp
            or metadata.engine_setting_conflicts
        ):
            raise CampaignProfileError(
                f"profil {profile.profile_id} : topologie ou paramètres incompatibles"
            )
        metadata.campaign_recipe_sha256 = profile.launch_digest
        # Le vecteur complet est verrouillé par son empreinte. Ne pas recopier
        # les chemins, adresses ou options libres dans les résultats portables.
        metadata.extra_args = {}
    if profile.tp is not None:
        if metadata.num_gpus is not None and profile.tp > metadata.num_gpus:
            raise CampaignProfileError(
                f"profil {profile.profile_id} : TP{profile.tp} dépasse les "
                f"{metadata.num_gpus} GPU du manifeste"
            )
        if (
            metadata.tensor_parallel_size is not None
            and metadata.tensor_parallel_size != profile.tp
        ):
            raise CampaignProfileError(
                f"profil {profile.profile_id} : TP{profile.tp} incompatible avec "
                f"tensor_parallel_size={metadata.tensor_parallel_size} du manifeste"
            )
        metadata.tensor_parallel_size = profile.tp
    if profile.context_cap is not None:
        deployed_limit = metadata.max_model_len
        if deployed_limit is not None and profile.context_cap > deployed_limit:
            raise CampaignProfileError(
                f"profil {profile.profile_id} : contexte {profile.context_cap} "
                f"dépasse la limite déployée {deployed_limit}"
            )
        metadata.max_model_len = profile.context_cap
    if profile.max_sequences is not None:
        metadata.max_num_seqs = profile.max_sequences
    if profile.quantization:
        metadata.quantization = profile.quantization
    if profile.recorded_model_name:
        metadata.overwrite_served_model_name = profile.recorded_model_name
    metadata.extra_args = {
        **metadata.extra_args,
        "campaign_profile": profile.profile_id,
        "campaign_revision": profile.revision,
        "campaign_image": profile.image,
        "campaign_engine": profile.engine,
    }
    return metadata


@cache
def _pinned_workload_names() -> dict[str, str]:
    """Resolve renamed files by content, never by approximate shape."""
    return {
        item.file_dataset.expected_sha256.lower(): key
        for key, item in load_datasets_from_yml(DATASETS_SETTINGS_PATH).items()
        if item.file_dataset and item.file_dataset.expected_sha256.strip("0")
    }


def workload_issues(profile: CampaignProfile, name: str, dataset: Dataset) -> list[str]:
    """Filtre statique du registre, avant la tokenisation réelle du service."""
    issues = []
    config = dataset.dataset_config
    file = dataset.file_dataset
    overrides = dataset.guidellm_overrides
    cap = overrides.max_tokens if overrides else None
    if dataset.graded and file is None:
        return ["un workload noté exige un fichier"]
    if config is not None:
        prefix = max((b.prefix_tokens for b in config.prefix_buckets), default=0)
        prompt = config.prompt_tokens_max or config.prompt_tokens
        output = cap or config.output_tokens_max or config.output_tokens
        budget = prefix + config.turns * (prompt + output)
    elif file is not None:
        if file.expected_sha256 == "0" * 64:
            issues.append("empreinte du fichier absente")
        # Le corpus PERF v3 contient des préfixes et 19 tours de tailles
        # variables. Le résumé d'un seul tour ne suffit pas pour l'admettre.
        budget = file.prompt_tokens + (cap or file.output_tokens)
        # Aliases must not bypass the complete conversation budget.
        if not dataset.graded:
            budget = file.turns * (file.prompt_tokens + max(file.output_tokens, cap or 0))
        pinned_name = _pinned_workload_names().get(file.expected_sha256.lower(), name)
        shape = PERF_WORKLOAD_SHAPES.get(pinned_name)
        if shape is not None:
            # Le JSONL conserve tout l'historique et ses budgets de sortie par
            # tour. Un max_tokens global inférieur ne réduit pas ces budgets.
            prefix = shape.shared_prefix.prefix_tokens if shape.shared_prefix else 0
            prompt = max(file.prompt_tokens, shape.prompt_tokens)
            output = max(file.output_tokens, shape.output_tokens, cap or 0)
            budget = prefix + max(file.turns, shape.turns) * (prompt + output)
        elif pinned_name == "agentic-code-long-v3":
            budget = max(budget, V2_WORST_CASE_CONTEXT_TOKENS)
        if dataset.graded:
            floor = GRADED_WORKLOAD_MIN_MODEL_LEN.get(name)
            if floor is None:
                issues.append("seuil de contexte inconnu pour un workload noté")
            else:
                budget = max(budget, floor)
    else:
        return ["forme du workload absente"]
    if profile.context_cap and budget > profile.context_cap:
        issues.append(f"budget déclaré {budget} > contexte {profile.context_cap}")
    return issues


def check_campaign_workloads(profile: CampaignProfile, workloads: Mapping[str, Dataset]) -> None:
    if not profile.hardware:
        return
    problems = [
        f"{name} : {reason}"
        for name, dataset in workloads.items()
        for reason in workload_issues(profile, name, dataset)
    ]
    if problems:
        raise CampaignProfileError(f"{profile.profile_id} : " + " ; ".join(problems))


def campaign_file_for(source: str | None) -> Path:
    """Résout une source de campagne allowlistée ; jamais un chemin client."""
    selected = str(source or "campaign").strip().lower()
    path = CAMPAIGN_SOURCES.get(selected)
    if path is None:
        known = ", ".join(sorted(CAMPAIGN_SOURCES))
        raise CampaignProfileError(f"source de campagne inconnue : {selected} (attendu : {known})")
    return path


def campaign_snapshot(
    profile: CampaignProfile, manifest_sha256: str | None = None
) -> dict[str, Any]:
    """Identité validée par la carte, sans environnement ni arguments complets."""
    return {
        "id": profile.profile_id,
        "launch_sha256": profile.launch_digest,
        **({"manifest_sha256": manifest_sha256} if manifest_sha256 else {}),
        "scope": profile.scope,
        "engine": profile.engine,
        "engine_family": profile.engine_family,
        "revision": profile.revision,
        "image": profile.image,
        "tp": profile.tp,
        "context_cap": profile.context_cap,
        "max_sequences": profile.max_sequences,
        "quantization": profile.quantization,
        "recorded_model_name": profile.recorded_model_name,
        "status": profile.status,
    }


def resolve_campaign_recipe(
    metadata: SystemMetadata,
    profile_id: str,
    source: str | None = None,
) -> tuple[SystemMetadata, CampaignProfile]:
    """Charge, applique et revalide une recette avant tout appel.

    Cette fonction est partagée par le CLI, la création de carte et le
    préflight du runner : le refus d'un profil en attente intervient donc
    avant la publication et avant la moindre requête de banc.
    """
    profile = load_campaign_profile(profile_id, campaign_file_for(source))
    updated = apply_campaign_profile(metadata, profile)
    reasons = launch_standard_reasons(updated)
    if reasons:
        raise CampaignProfileError(
            f"profil {profile.profile_id} non publiable : " + " ; ".join(reasons)
        )
    return updated, profile


def campaign_summary(profiles: Iterable[CampaignProfile]) -> dict[str, Any]:
    """Compteurs et listes pour l'écran de sélection."""
    items = tuple(profiles)
    ready = [profile for profile in items if profile.ready]
    pending = [profile for profile in items if not profile.ready]
    return {
        "total": len(items),
        "ready": len(ready),
        "pending": len(pending),
        "families": sorted({profile.family for profile in items if profile.family}),
        "engines": sorted({profile.engine for profile in items if profile.engine}),
        "pending_reasons": [
            {"id": profile.profile_id, "reason": profile.pending_reason} for profile in pending
        ],
    }
