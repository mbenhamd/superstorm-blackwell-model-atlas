"""Formes pures du catalogue de benchmarks partagées par le moteur et la console."""

from pydantic import BaseModel, ConfigDict, Field

_QUANTIZATION_SUFFIXES = ("fp8-dynamic", "fp8-block", "fp8_e4m3", "nvfp4", "fp8")


class LatencySummary(BaseModel):
    """Résumé de latence en millisecondes pour une métrique donnée."""

    model_config = ConfigDict(extra="forbid")

    p50: float | None = None
    p95: float | None = None
    p99: float | None = None


class MetricRow(BaseModel):
    """Une ligne de mesure pour un niveau de concurrence."""

    model_config = ConfigDict(extra="forbid")

    concurrency: int
    goodput: float | None = None
    prompt_tokens: int = 0
    ttft: LatencySummary
    itl: LatencySummary
    prefill_tokens_per_second: float
    output_tokens_per_second: float
    total_tokens_per_second: float
    success: bool = True
    success_rate: float | None = Field(default=None, ge=0, le=1, strict=True)


class ExperimentSummary(BaseModel):
    """Identité minimale d'une expérience pour les vues de synthèse."""

    model_config = ConfigDict(extra="forbid")

    model: str
    runtime_version: str
    gpu_type: str
    num_gpus: int
    max_system_replicas: int
    dataset: str = ""

    @property
    def base_model(self) -> str:
        """Nom de modèle sans suffixe de quantification terminal complet."""
        name = self.model
        stripped = True
        while stripped:
            stripped = False
            for suffix in _QUANTIZATION_SUFFIXES:
                if name.endswith(f"-{suffix}"):
                    name = name[: -(len(suffix) + 1)]
                    stripped = True
                    break
        return name

    @property
    def engine(self) -> str:
        """Famille de moteur, c'est-à-dire tout ce qui précède la version."""
        parts = self.runtime_version.split("-")
        for index, part in enumerate(parts):
            if part.startswith("v") and part[1:2].isdigit():
                return "-".join(parts[:index])
        return self.runtime_version

    @property
    def engine_version(self) -> str:
        """Version du moteur, ou chaîne vide si absente."""
        for part in self.runtime_version.split("-"):
            if part.startswith("v") and part[1:2].isdigit():
                return part
        return ""

    @property
    def runtime_flavor(self) -> str:
        """Saveur du runtime, ou chaîne vide si absente."""
        parts = self.runtime_version.split("-")
        if self.engine_version and self.engine_version in parts:
            index = parts.index(self.engine_version)
            return "-".join(parts[index + 1 :])
        return ""

    @property
    def hardware(self) -> str:
        """Empreinte matérielle lisible ``<n>x<gpu_type>``."""
        return f"{self.num_gpus}x{self.gpu_type}"

    @property
    def deployment_key(self) -> str:
        """Clé de déploiement stable pour les comparaisons."""
        return f"{self.model}_{self.max_system_replicas}x{self.hardware}_{self.runtime_version}"


class BenchmarkCatalog(BaseModel):
    """Catalogue d'expériences, strict sur les champs inconnus."""

    model_config = ConfigDict(extra="forbid")

    experiments: list[ExperimentSummary] = Field(default_factory=list)
