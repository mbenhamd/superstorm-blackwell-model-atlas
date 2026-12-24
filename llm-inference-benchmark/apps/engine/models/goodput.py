"""Aggregate joint SLO attainment. No prompts, responses or request IDs."""

from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator


class PresetGoodput(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, allow_inf_nan=False)
    passing_requests: int = Field(ge=0)
    attainment_rate: float = Field(ge=0.0, le=1.0)
    goodput_rps: float = Field(ge=0.0)


class LevelGoodput(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    total_requests: int = Field(gt=0)
    evaluated_successful_requests: int = Field(ge=0)
    presets: dict[Literal["classic", "low_latency", "frontier"], PresetGoodput] = Field(
        min_length=1
    )

    @model_validator(mode="after")
    def consistent(self) -> Self:
        if self.evaluated_successful_requests > self.total_requests:
            raise ValueError("Too many evaluated requests")
        for value in self.presets.values():
            if value.passing_requests > self.evaluated_successful_requests:
                raise ValueError("Too many passing requests")
            if abs(value.attainment_rate - value.passing_requests / self.total_requests) > 1e-12:
                raise ValueError("Inconsistent attainment rate")
        return self


class GoodputSidecar(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    levels: dict[str, LevelGoodput]
