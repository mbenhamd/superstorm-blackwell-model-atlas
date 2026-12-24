"""Constantes partagées du moteur : chemins, défauts et règles de nommage."""

import json
from datetime import date
from pathlib import Path

from apps.engine.types_ import PerformanceModeRaw, WorkloadProfileRaw

PROJECT_ROOT = Path(__file__).parents[2]
GOODPUT_SIDECAR_FILENAME = "goodput.json"
SESSION_AFFINITY_HEADER = "X-Session-Id"

# Bornes du générateur de charge, indépendantes de la concurrence du serveur.
GUIDELLM_MAX_WORKER_PROCESSES = 4
WORKER_THREAD_CAP_ENV_VARIABLES = {
    "OMP_NUM_THREADS": "1",
    "OPENBLAS_NUM_THREADS": "1",
    "MKL_NUM_THREADS": "1",
    "NUMEXPR_NUM_THREADS": "1",
    "TOKENIZERS_PARALLELISM": "false",
}

NON_GENERATION_PAYLOAD_COLUMNS = ("embedding_metrics", "rerank_metrics", "decision_metrics")

# Flat generation fields that can be projected from historical typed columns.
GENERATION_METRIC_COLUMNS: tuple[str, ...] = (
    "ttft_ms",
    "itl_ms",
    "output_tokens_per_sec",
    "total_tokens_per_sec",
    "prompt_tokens_mean",
    "prefill_tok_s_p50",
    "prefill_tok_s_p95",
    "output_tok_s_p50",
    "output_tok_s_p95",
    "total_tok_s_p50",
    "total_tok_s_p95",
    "output_tok_s_per_user_p50",
    "output_tok_s_per_user_p95",
)
# JSONB-only fields are omitted when not measured. They have no typed-column analogue.
GENERATION_OPTIONAL_FIELDS = (
    "goodput",
    "tpot_ms",
    "output_tokens_per_iteration_mean",
    "spec_decode_mean_acceptance_length",
    "prefix_cache_hit_rate",
)
GENERATION_DISTRIBUTION_COLUMNS = ("ttft_ms", "itl_ms")
GENERATION_NUMERIC_METRIC_COLUMNS = tuple(
    column for column in GENERATION_METRIC_COLUMNS if column not in GENERATION_DISTRIBUTION_COLUMNS
)
GENERATION_METRICS_PRESENT_CONSTRAINT = "metrics_generation_metrics_present"
GENERATION_CAPABILITY = "generation"

# Historical import rules are independent of the active campaign roster.
GPU_TYPE_LEGACY_RENAMES = {"BLACKWELL": "B300"}
FOCUS_PROFILE = "in-avg-8000-out-500"
UNIQUE_PROMPTS = "unique-prompts"
BALANCED_PROFILE_DATASETS = (FOCUS_PROFILE, UNIQUE_PROMPTS)

V2_BACKFILL_MODEL_DATASETS: dict[str, tuple[str, ...]] = {
    "gemma-4-31b-it-nvfp4": (
        UNIQUE_PROMPTS,
        "chatbot-multiturn",
        "agentic-code",
        "agentic-code-long",
        "agentic-code-long-v3",
        "agentic-code-long-v3-eval-sm",
    ),
    "gemma-4-31b-it-dspark": (UNIQUE_PROMPTS, "chatbot-multiturn", "agentic-code"),
    "gemma-4-31b-it-fp8": (UNIQUE_PROMPTS, "chatbot-multiturn", "agentic-code"),
    "muse-glimmer-30b": (UNIQUE_PROMPTS, "chatbot-multiturn", "agentic-code"),
    "gemma-4-31b-it-b300": (UNIQUE_PROMPTS, "chatbot-multiturn"),
    "nemotron-3-ultra-550b-a55b-inst2-b300": (UNIQUE_PROMPTS,),
    "mistral-medium-3-5-0-inst2-b300": (UNIQUE_PROMPTS,),
    "mistral-medium-3-5-0": (UNIQUE_PROMPTS,),
    "gemma-4-31b-no-spec": (FOCUS_PROFILE, UNIQUE_PROMPTS, "chatbot-multiturn"),
    "glm-5-3-nvfp4": (
        UNIQUE_PROMPTS,
        "chatbot-multiturn",
        "agentic-code",
        "agentic-code-long",
        "agentic-code-long-v3",
        "agentic-code-long-v3-eval",
    ),
    "qwen3-8-27b-fp8": (FOCUS_PROFILE, UNIQUE_PROMPTS, "chatbot-multiturn", "agentic-code"),
    "kimi-k3": (FOCUS_PROFILE,),
    "glm-5-2": (FOCUS_PROFILE,),
    "glm-5-3": (FOCUS_PROFILE, UNIQUE_PROMPTS, "chatbot-multiturn"),
    "gpt-oss-120b": (FOCUS_PROFILE,),
    "mistral-small-2506": (FOCUS_PROFILE,),
    "deepseek-v4-flash-0731": (FOCUS_PROFILE,),
}

V2_BACKFILL_MODEL_RUNTIMES: dict[str, tuple[str, ...]] = {
    "muse-glimmer-30b": ("vllm-openai-v0.29.0-ti-llt",),
}

V2_BACKFILL_NEW_RUNS_FROM_DATE = date(2026, 9, 29)

BENCHMARK_CONFIG_PATH = PROJECT_ROOT / "config"
DATASETS_SETTINGS_PATH = BENCHMARK_CONFIG_PATH / "datasets.yml"
TOKENIZERS_PATH = PROJECT_ROOT / "tokenizers"
AA_SCORES_DIR = PROJECT_ROOT / "data" / "aa_scores"
MODELS_PATH = PROJECT_ROOT / "data" / "models"
RUNS_PATH = PROJECT_ROOT / "runs"

# Reference parameters for saturation and reporting. The concurrency ladder
# uses its own explicit stop policy.
ITL_UX_ABSOLUTE_UPPER_BOUND = 35
SLO_PRESETS_PATH = BENCHMARK_CONFIG_PATH / "slo_presets.json"
_SLO = json.loads(SLO_PRESETS_PATH.read_text(encoding="utf-8"))
SLO_MAX_TTFT_MS = float(_SLO["max_ttft_ms"])
SLO_MIN_SUCCESS_RATE = float(_SLO["min_success_rate"])
SATURATION_BY_ERROR_RATE_THRESHOLD = 0.90
SATURATION_BY_TTFT_METRICS_UPPER_BOUND_FACTOR = 5
SATURATION_BY_ITL_METRICS_UPPER_BOUND_FACTOR = 10
PROCESSED_REQUESTS_SATURATION_RATE_THRESHOLD = 0.8
SATURATION_RATE_TO_SLO_SAFETY_MARGIN_FACTOR = 0.8
SUSTAINABLE_THROUGHPUT_SAFETY_MARGIN_FACTOR = float(_SLO["safety_margin"])
TOKEN_EFFICIENCY_BASELINE_K_TOKENS_PER_TASK = 12.58
EFFECTIVE_THROUGHPUT_RAW_WEIGHT = 0.5
SECONDS_PER_MINUTE = 60
MS_PER_SECOND = 1000
GPU_GRID_ROWS = 8
WORKLOAD_SEED_DEFAULT = 42

DEPLOY_PROBE_INTERVAL_SECONDS = 30
DEPLOY_READY_TIMEOUT_SECONDS = 7200
BENCH_WATCHDOG_HOURS = 12.0
CANCEL_POLL_INTERVAL_SECONDS = 5.0
PROBE_TIMEOUT_SECONDS = 10


def _load_slo_mode(name: str) -> PerformanceModeRaw:
    raw = _SLO["presets"][name]
    return {
        "name": name,
        "min_prefill": float(raw["min_prefill_speed_tok_s"]),
        "max_itl": float(raw["max_itl_ms"]),
        "description": str(raw["description"]),
    }


CLASSIC_SLO_RAW = _load_slo_mode("classic")
LOW_LATENCY_SLO_RAW = _load_slo_mode("low_latency")
FRONTIER_SLO_RAW = _load_slo_mode("frontier")

# Presets d'analyse du débit soutenable, indépendants du registre des datasets.
WORKLOAD_PROFILE_RAW: dict[str, WorkloadProfileRaw] = {
    "balanced": {
        "name": "balanced",
        "prompt_tokens": 8000,
        "output_tokens": 500,
        "description": "Charge équilibrée entre préremplissage et décodage.",
    },
    "prefill_intensive": {
        "name": "prefill_intensive",
        "prompt_tokens": 8000,
        "output_tokens": 100,
        "description": "Contexte long et sortie courte, dominée par le préremplissage.",
    },
    "decode_intensive": {
        "name": "decode_intensive",
        "prompt_tokens": 500,
        "output_tokens": 2500,
        "description": "Contexte court et sortie longue, dominée par le décodage.",
    },
}

# Jetons de quantification reconnus, du plus long au plus court afin qu'un
# préfixe plus court ne masque jamais une variante plus spécifique.
WEIGHTS_QUANTIZATION_TOKENS: tuple[str, ...] = (
    "fp8-dynamic",
    "fp8-block",
    "fp8_e4m3",
    "nvfp4",
    "fp8",
)

SERVED_MODEL_NAME_PATTERN = r"^[a-z0-9][a-z0-9.-]*[a-z0-9]$"

# Segments textuels retirés des noms de modèles servis.
KNOB_TEXT_TOKENS: tuple[str, ...] = (
    "kvfp8",
    "mtp3",
    "nopc",
    "lmonly",
    "eager",
    "vllm",
    "sgl",
)

# Motifs regex retirés des noms : tags de version et réglages d'exécution.
KNOB_PATTERN_TOKENS: tuple[str, ...] = (
    r"-v\d+",
    r"-(?:tp|pp|dp|ep)\d+",
    r"-max(?:len|seqs|batched|reqs)\d+",
    r"-gpu(?:mem)?[\d.]+",
    r"-kv[a-z0-9]+",
    r"-attn[a-z0-9]+",
    r"-spec[a-z0-9]*",
    r"-(?:chunked|prefix|async|eager)",
    r"-swap\d+",
    r"-bs\d+",
    r"-seed\d+",
    r"-dtype[a-z0-9]+",
    r"-quant[a-z0-9]+",
)

RECIPES_ENGINE_ARGS_ENV_NAME = "RECIPE_EXTRA_ARGS"
RECIPES_VERSION_ENV_NAME = "RECIPES_VERSION"
RECIPE_ARG_FIELD_NAMES = frozenset({"max_num_reqs"})

# Métadonnées système neutres. gpu_type et num_gpus n'ont pas de valeur
# exploitable : une exécution mesurée doit les fournir explicitement.
SYSTEM_METADATA_DEFAULT_VALUES: dict[str, str | int | None] = {
    "gpu_type": None,
    "num_gpus": None,
    "gpu_memory_gb": None,
    "cpu_type": None,
    "cpu_cores": None,
    "ram_gb": None,
    "os": None,
}

VLLM_ARG_FIELD_NAMES: tuple[str, ...] = (
    "tensor_parallel_size",
    "pipeline_parallel_size",
    "data_parallel_size",
    "enable_expert_parallel",
    "max_model_len",
    "max_num_seqs",
    "max_num_batched_tokens",
    "gpu_memory_utilization",
    "kv_cache_dtype",
    "enable_prefix_caching",
    "attention_backend",
    "speculative_method",
    "speculative_depth",
    "speculative_attention",
    "enforce_eager",
    "enable_chunked_prefill",
    "enable_async_output",
    "swap_space",
    "block_size",
    "seed",
    "trust_remote_code",
    "dtype",
    "quantization",
)

VLLM_OPTION_UNSPECIFIED_VALUE = "default"

# Motifs recherchés en majuscules dans le nom de produit GPU ; l'ordre est
# significatif et BLACKWELL reste en dernier recours.
GPU_PRODUCT_TYPE_PATTERNS: tuple[tuple[str, str], ...] = (
    ("MI325X", "MI325X"),
    ("MI300X", "MI300X"),
    ("MI355X", "MI355X"),
    ("H100", "H100"),
    ("H200", "H200"),
    ("B200", "B200"),
    ("B300", "B300"),
    ("BLACKWELL", "B300"),
)

# Valeur par défaut configurable pour un label d'affinité de nœud neutre.
NODE_POOL_AFFINITY_LABEL = "node-pool"
