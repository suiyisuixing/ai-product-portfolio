-- One row per release-year cohort plus the catalog total.
-- Count every accepted review row, even when its score is blank.
WITH film_cohorts AS (
    SELECT
        film_id,
        CASE
            WHEN release_year IS NULL THEN 'Unknown'
            WHEN release_year < 1970 THEN 'Before 1970'
            WHEN release_year < 1990 THEN '1970-1989'
            WHEN release_year < 2000 THEN '1990-1999'
            WHEN release_year < 2010 THEN '2000-2009'
            ELSE '2010 onward'
        END AS cohort
    FROM films
), counts AS (
    SELECT
        CASE WHEN GROUPING(f.cohort) = 1 THEN 'All films' ELSE f.cohort END AS cohort,
        COUNT(DISTINCT f.film_id) AS film_count,
        COUNT(DISTINCT r.film_id) AS reviewed_film_count,
        COUNT(r.review_id) AS review_rows
    FROM film_cohorts AS f
    LEFT JOIN reviews AS r ON r.film_id = f.film_id
    GROUP BY GROUPING SETS ((), (f.cohort))
)
SELECT
    cohort, film_count, reviewed_film_count, review_rows,
    ROUND(reviewed_film_count::numeric / NULLIF(film_count, 0), 10) AS film_review_coverage,
    ROUND(review_rows::numeric / NULLIF(film_count, 0), 10) AS reviews_per_catalog_film,
    ROUND(review_rows::numeric / NULLIF(reviewed_film_count, 0), 10) AS reviews_per_reviewed_film
FROM counts
ORDER BY cohort;
