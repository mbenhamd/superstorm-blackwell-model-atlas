"""Domaine des benchmarks : datasets, configurations et vérifications.

Le paquet expose les rapports de construction et les helpers publics des
datasets v3. Les modules internes restent importables directement.
"""

from apps.engine.domains.benchmarks.dataset import (
    EVAL_SMOKE_WORKLOAD_NAME,
    EVAL_WORKLOAD_NAME,
    GRADED_WORKLOADS,
    BuiltFileDataset,
    DatasetDriftError,
    SourceObjectSpec,
    build_declared_file_dataset,
    derive_dataset_seed,
    load_datasets_from_yml,
    select_datasets,
)
from apps.engine.domains.benchmarks.datasets_v3 import (
    EvalBuildReport,
    PerfBuildParams,
    PerfBuildReport,
    VerificationReport,
    build_eval_dataset,
    build_perf_dataset,
    verify_eval_dataset,
    verify_perf_dataset,
)

__all__ = [
    "EVAL_SMOKE_WORKLOAD_NAME",
    "EVAL_WORKLOAD_NAME",
    "GRADED_WORKLOADS",
    "BuiltFileDataset",
    "DatasetDriftError",
    "EvalBuildReport",
    "PerfBuildParams",
    "PerfBuildReport",
    "SourceObjectSpec",
    "VerificationReport",
    "build_declared_file_dataset",
    "build_eval_dataset",
    "build_perf_dataset",
    "derive_dataset_seed",
    "load_datasets_from_yml",
    "select_datasets",
    "verify_eval_dataset",
    "verify_perf_dataset",
]
