"""Public regression checks do not require private workbooks or a DAX engine."""

from pathlib import Path

import pytest

from verify_reconciliation import COUNT_FIELDS, calculate, rows, summarize


def test_distinct_film_count_and_empty_denominator():
    films = [{"film_id": "1", "release_year": "1984"}, {"film_id": "2", "release_year": "2011"}]
    reviews = [{"film_id": "1", "review_id": "10"}, {"film_id": "1", "review_id": "11"}]
    counts = calculate(films, reviews)
    assert counts["All films"] == summarize(2, 1, 2)
    assert counts["All films"]["film_review_coverage"] == "0.5000000000"
    assert counts["All films"]["reviews_per_catalog_film"] == "1.0000000000"
    assert counts["All films"]["reviews_per_reviewed_film"] == "2.0000000000"
    assert counts["2010 onward"]["reviews_per_catalog_film"] == "0.0000000000"
    assert counts["2010 onward"]["reviews_per_reviewed_film"] == ""
    assert calculate([], [])["All films"]["film_review_coverage"] == ""


def test_orphan_review_never_enters_denominator():
    with pytest.raises(ValueError, match="Orphan film key"):
        calculate([], [{"film_id": "3", "review_id": "12"}])


def test_published_aggregate_table_reconciles():
    table = rows(Path(__file__).with_name("reconciliation.csv"))
    complete, *cohorts = table
    assert complete["cohort"] == "All films"
    for name in COUNT_FIELDS:
        assert int(complete[name]) == sum(int(part[name]) for part in cohorts)
    for row in table:
        recomputed = summarize(*(int(row[name]) for name in COUNT_FIELDS))
        assert {name: str(value) for name, value in recomputed.items()} == {
            name: value for name, value in row.items() if name != "cohort"
        }
