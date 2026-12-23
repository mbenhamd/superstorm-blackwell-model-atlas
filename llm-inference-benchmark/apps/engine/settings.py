"""Settings explicites du projet, chargés depuis l'environnement ou un .env local."""

from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from apps.engine.constants import PROJECT_ROOT


class ProjectSettings(BaseSettings):
    """Configuration du projet ; les champs secrets restent vides par défaut."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    postgres_dsn: SecretStr = SecretStr("")
    postgres_schema: str = ""
    postgres_metrics_layout: Literal["typed", "v7"] = "v7"
    deployment_mode: str = "git"
    datasets_file: Path | None = None
    s3_endpoint: str = ""
    s3_bucket: str = ""
    s3_region: str = "us-east-1"
    s3_access_key: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices("MINIO_ACCESSKEY", "S3_ACCESS_KEY", "AWS_ACCESS_KEY_ID"),
    )
    s3_secret_key: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices("MINIO_SECRETKEY", "S3_SECRET_KEY", "AWS_SECRET_ACCESS_KEY"),
    )
    aws_ca_bundle: str | None = None

    snapshot_probe_binary: Path = PROJECT_ROOT / "bin" / "snapshot-probe"
    snapshot_subprocess_timeout_seconds: float = 45.0
    snapshot_sentinel_interval_seconds: float = 30.0
    snapshot_safety_ttl_seconds: float = 600.0
    catalog_failure_backoff_seconds: float = 10.0

    def resolved_aws_ca_bundle(self) -> str | None:
        """Renvoie le bundle CA configuré, développé, ou None s'il est absent."""
        if not self.aws_ca_bundle:
            return None
        return str(Path(self.aws_ca_bundle).expanduser())
