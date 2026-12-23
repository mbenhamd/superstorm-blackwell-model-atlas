def test_dry_run_and_apply_are_mutually_exclusive() -> None:
    import pytest

    from scripts.db.add_metrics_prompt_tokens_mean import main

    with pytest.raises(SystemExit) as error:
        main(["--dry-run", "--apply"])
    assert error.value.code == 2
