"""Recalculate the five DAX measures from clean SQL rows and compare the SQL oracle."""

import argparse
import csv
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

COUNT_FIELDS = ("film_count", "reviewed_film_count", "review_rows")
RATE_FIELDS = (
    "film_review_coverage", "reviews_per_catalog_film", "reviews_per_reviewed_film"
)
PRECISION = Decimal("0.0000000001")


def rows(path):
    with Path(path).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def cohort(year):
    if year is None:
        return "Unknown"
    if year < 1970:
        return "Before 1970"
    if year < 1990:
        return "1970-1989"
    if year < 2000:
        return "1990-1999"
    if year < 2010:
        return "2000-2009"
    return "2010 onward"


def ratio(numerator, denominator):
    """Match DIVIDE's blank result and the SQL oracle's decimal precision."""
    if not denominator:
        return ""
    return format((Decimal(numerator) / denominator).quantize(PRECISION, ROUND_HALF_UP), "f")


def summarize(film_count, reviewed_film_count, review_rows):
    return dict(zip(COUNT_FIELDS + RATE_FIELDS, (
        film_count, reviewed_film_count, review_rows,
        ratio(reviewed_film_count, film_count),
        ratio(review_rows, film_count),
        ratio(review_rows, reviewed_film_count),
    ), strict=True))


def calculate(films, reviews):
    film_ids = {int(row["film_id"]): cohort(int(row["release_year"]) if row["release_year"] else None)
                for row in films}
    if len(film_ids) != len(films):
        raise ValueError("Duplicate film keys")

    films_by_cohort = defaultdict(set)
    for film_id, label in film_ids.items():
        films_by_cohort[label].add(film_id)

    review_ids = set()
    reviewed_film_ids = set()
    reviewed_by_cohort = defaultdict(set)
    review_rows_by_cohort = defaultdict(int)
    for row in reviews:
        film_id, review_id = int(row["film_id"]), int(row["review_id"])
        if film_id not in film_ids:
            raise ValueError("Orphan film key in fact")
        if review_id in review_ids:
            raise ValueError("Duplicate review keys")
        review_ids.add(review_id)
        reviewed_film_ids.add(film_id)
        label = film_ids[film_id]
        reviewed_by_cohort[label].add(film_id)
        review_rows_by_cohort[label] += 1

    output = {"All films": summarize(len(film_ids), len(reviewed_film_ids), len(review_ids))}
    for label, members in films_by_cohort.items():
        output[label] = summarize(len(members), len(reviewed_by_cohort[label]),
                                  review_rows_by_cohort[label])
    return output


def verify(film_input, review_input, oracle, output_path):
    observed = calculate(rows(film_input), rows(review_input))
    expected = rows(oracle)
    if len(expected) != len(observed) or set(observed) != {row["cohort"] for row in expected}:
        raise ValueError("Python and PostgreSQL cohorts differ")

    for row in expected:
        label = row["cohort"]
        for field, python_value in observed[label].items():
            sql_value = row[field]
            if python_value == sql_value == "":
                continue
            if not sql_value or python_value == "" or Decimal(python_value) != Decimal(sql_value):
                raise ValueError(f"Python and PostgreSQL differ for {label} / {field}")

    with Path(output_path).open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, ("cohort", *COUNT_FIELDS, *RATE_FIELDS), lineterminator="\n")
        writer.writeheader()
        writer.writerows(dict(cohort=label, **observed[label])
                         for label in ("All films", *sorted(set(observed) - {"All films"})))
    return len(observed), len(observed) * (len(COUNT_FIELDS) + len(RATE_FIELDS))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dim_film_csv", help="Cleaned CSV with film_id and release_year")
    parser.add_argument("fact_review_csv", help="Cleaned CSV with review_id and film_id")
    parser.add_argument("sql_csv", help="CSV exported from reconcile.sql")
    parser.add_argument("output_csv", help="Path for the matched aggregate table")
    options = parser.parse_args()
    contexts, cells = verify(options.dim_film_csv, options.fact_review_csv,
                             options.sql_csv, options.output_csv)
    print(f"{contexts} contexts and {cells} values match PostgreSQL")
