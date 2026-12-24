"""Fabriques de fixtures partagées par les tests du moteur."""

from apps.engine.models.benchmark_catalog import LatencySummary, MetricRow


def metric_row(
    concurrency: int = 1,
    *,
    prompt_tokens: int = 128,
    ttft_p50: float = 10.0,
    ttft_p95: float = 20.0,
    itl_p50: float = 5.0,
    itl_p95: float = 10.0,
    prefill_tokens_per_second: float = 1000.0,
    output_tokens_per_second: float = 100.0,
    total_tokens_per_second: float = 1100.0,
    success: bool = True,
) -> MetricRow:
    """Construit une ligne de mesure avec des valeurs neutres surchargeables."""
    return MetricRow(
        success_rate=1.0,
        concurrency=concurrency,
        prompt_tokens=prompt_tokens,
        ttft=LatencySummary(p50=ttft_p50, p95=ttft_p95),
        itl=LatencySummary(p50=itl_p50, p95=itl_p95),
        prefill_tokens_per_second=prefill_tokens_per_second,
        output_tokens_per_second=output_tokens_per_second,
        total_tokens_per_second=total_tokens_per_second,
        success=success,
    )
