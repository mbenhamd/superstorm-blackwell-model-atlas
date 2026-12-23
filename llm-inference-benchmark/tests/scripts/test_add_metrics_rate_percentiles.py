from __future__ import annotations

from scripts.db.add_metrics_rate_percentiles import BACKFILL_SQL, _backfill_statement


def test_total_percentile_prefers_tokens_per_second_like_writer() -> None:
    statement = _backfill_statement(
        "total_tok_s_p50", ("tokens_per_second", "total_tokens_per_second")
    )
    first = statement.index("tokens_per_second")
    fallback = statement.index("total_tokens_per_second")
    assert first < fallback


def test_total_percentile_keeps_per_percentile_fallback() -> None:
    # Le writer choisit la première série qui porte le centile demandé, pas la
    # première série qui existe : un objet primaire incomplet laisse passer le
    # repli. Le COALESCE reproduit ce comportement, centile par centile.
    statement = _backfill_statement(
        "total_tok_s_p50", ("tokens_per_second", "total_tokens_per_second")
    )
    assert "COALESCE(" in statement
    for path in (
        "metrics,tokens_per_second,successful,percentiles,p50",
        "metrics,tokens_per_second,percentiles,p50",
        "metrics,tokens_per_second,p50",
        "tokens_per_second,successful,percentiles,p50",
        "tokens_per_second,percentiles,p50",
        "tokens_per_second,p50",
        "metrics,total_tokens_per_second,successful,percentiles,p50",
        "total_tokens_per_second,p50",
    ):
        assert path in statement
    # La même série de replis sert à calculer la valeur et à vérifier qu'elle
    # n'est pas nulle : le prédicat ne doit pas écraser une valeur existante.
    assert statement.count("CASE WHEN") == 24
    assert "::double precision" in statement
    # La sous-expression JSON doit être parenthésée avant le cast, sinon
    # PostgreSQL applique ::double precision au chemin texte, pas à la valeur.
    assert "(raw_results #>>" in statement
    assert "THEN (raw_results #>>" in statement


def test_invalid_historical_text_cannot_abort_the_backfill() -> None:
    statement = _backfill_statement("output_tok_s_p50", ("output_tokens_per_second",))
    assert "CASE WHEN" in statement
    assert " ~ " in statement
    assert "NULLIF(" not in statement


def test_every_percentile_column_has_a_backfill_statement() -> None:
    assert len(BACKFILL_SQL) == 8
    assert all("UPDATE metrics" in statement for statement in BACKFILL_SQL)


def test_dry_run_and_apply_are_mutually_exclusive() -> None:
    import pytest

    from scripts.db.add_metrics_rate_percentiles import main

    with pytest.raises(SystemExit) as error:
        main(["--dry-run", "--apply"])
    assert error.value.code == 2
