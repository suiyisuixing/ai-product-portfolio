"""Render the reconciled aggregate CSV as a single vector PDF with ReportLab."""

import argparse
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.pdfgen.canvas import Canvas

from verify_reconciliation import rows

PAGE = (920, 568)
MARGIN = 44
INK = "#17263D"
MUTED = "#4D6077"
LINE = "#DCE5F2"
BLUE = "#245EB4"
TINT = "#F1F6FD"
WHITE = "#FFFFFF"
COHORTS = ("Before 1970", "1970-1989", "1990-1999", "2000-2009", "2010 onward", "Unknown")


def draw_dashboard(source, output):
    data = {row["cohort"]: row for row in rows(source)}
    total = data["All films"]
    c = Canvas(str(output), pagesize=PAGE, pageCompression=1, invariant=1)
    c.setTitle("Film DB | Review Coverage and Denominators")
    c.setSubject("Review coverage and denominator governance")
    c.setAuthor("Film DB Portfolio")

    def label(x, y, value, size, color=INK, bold=False, right=False):
        c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
        c.setFillColor(HexColor(color))
        (c.drawRightString if right else c.drawString)(x, y, value)

    def box(x, y, width, height, color, radius=0):
        c.setFillColor(HexColor(color))
        c.roundRect(x, y, width, height, radius, stroke=0, fill=1)

    box(0, 0, *PAGE, WHITE)
    label(MARGIN, 523, "Film DB", 13, BLUE, True)
    label(MARGIN, 483, "Review coverage and denominators", 34, bold=True)
    label(MARGIN, 453, "Archived film catalog  |  Accepted review rows  |  Grouped by release year", 12, MUTED)

    cards = (
        ("Films with a review", f'{float(total["film_review_coverage"]):.1%}',
         f'{int(total["reviewed_film_count"]):,} reviewed films / {int(total["film_count"]):,} films'),
        ("Reviews per catalog film", f'{float(total["reviews_per_catalog_film"]):.2f}',
         f'{int(total["review_rows"]):,} review rows / {int(total["film_count"]):,} films'),
        ("Reviews per reviewed film", f'{float(total["reviews_per_reviewed_film"]):.2f}',
         f'{int(total["review_rows"]):,} review rows / {int(total["reviewed_film_count"]):,} reviewed films'),
    )
    for index, (name, metric, note) in enumerate(cards):
        x = MARGIN + 280 * index
        box(x, 340, 272, 91, TINT, 8)
        label(x + 15, 409, name, 11, MUTED, True)
        label(x + 15, 373, metric, 30, INK, True)
        label(x + 15, 352, note, 10, MUTED)

    label(MARGIN, 305, "Coverage by release cohort", 19, bold=True)
    label(MARGIN, 277, "Release cohort", 10, MUTED, True)
    label(197, 277, "Share of cohort with a review", 10, MUTED, True)
    label(665, 277, "Reviewed / films", 10, MUTED, True, True)
    label(783, 277, "Rows / all films", 10, MUTED, True, True)
    label(876, 277, "Rows / reviewed", 10, MUTED, True, True)
    box(MARGIN, 265, 832, 1, LINE)

    for index, name in enumerate(COHORTS):
        row = data[name]
        y = 245 - 27 * index
        coverage = float(row["film_review_coverage"])
        reviewed = int(row["reviewed_film_count"])
        film_count = int(row["film_count"])
        per_reviewed = row["reviews_per_reviewed_film"]
        label(MARGIN, y, name, 11, bold=True)
        box(197, y - 1, 320, 11, LINE, 4)
        if coverage:
            width = 320 * coverage
            box(197, y - 1, width, 11, BLUE, min(4, width / 2))
        label(576, y, f"{coverage:.1%}", 11, right=True)
        label(665, y, f"{reviewed:,} / {film_count:,}", 11, right=True)
        label(783, y, f'{float(row["reviews_per_catalog_film"]):.2f}', 11, right=True)
        label(876, y, f"{float(per_reviewed):.2f}" if per_reviewed else "Blank", 11, right=True)
        box(MARGIN, y - 9, 832, 0.5, LINE)

    label(MARGIN, 75, "Coverage counts unique films. Average review density counts review rows.",
          11, INK, True)
    label(MARGIN, 56, "An empty denominator returns BLANK. Unknown release year stays in the catalog total.",
          10, MUTED)
    label(MARGIN, 33, "Source  Film Database System  |  PostgreSQL 18.6 and Python reconciliation  |  2026-12-11",
          9, MUTED)
    c.showPage()
    c.save()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    arguments = parser.parse_args()
    draw_dashboard(arguments.source, arguments.output)
