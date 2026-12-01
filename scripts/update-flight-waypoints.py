"""Extract reference waypoints from the AIP China ENR 4.4 PDF using pdfplumber."""

import argparse
import json
import re
from pathlib import Path

import pdfplumber


OUTPUT = Path(__file__).resolve().parents[1] / "public/flight-waypoints/china.json"
SECTION = re.compile(r"ENR\s*4\.4\s*-\s*(\d+)")
DESIGNATOR = re.compile(r"[A-Z][A-Z0-9]{4}")
POSITION = re.compile(r"([NS])(\d{2})°(\d{2})′(\d{2})″\s+([EW])(\d{3})°(\d{2})′(\d{2})″")


def degrees(direction, whole, minutes, seconds):
    value = int(whole) + int(minutes) / 60 + int(seconds) / 3600
    return round(-value if direction in "SW" else value, 6)


def extract(pdf, pages):
    selected = pdf.pages if pages is None else pdf.pages[pages[0] - 1:pages[1]]
    points = {}
    section_page = 0
    for page in selected:
        section = SECTION.search((page.extract_text() or "")[:130])
        if not section:
            page.close()
            if section_page:
                break
            continue
        section_page += 1
        if int(section[1]) != section_page:
            raise ValueError(f"Missing ENR 4.4 page {section_page}")
        for row in page.extract_table()[1:]:
            for name, coordinates in (row[:2], row[3:5]):
                if not name and not coordinates:
                    continue
                position = POSITION.fullmatch(coordinates or "")
                if not DESIGNATOR.fullmatch(name or "") or not position or name in points:
                    raise ValueError(f"Unexpected ENR 4.4 entry on page {section_page}: {name!r}")
                points[name] = (degrees(*position.groups()[4:]), degrees(*position.groups()[:4]))
        page.close()
    if not points:
        raise ValueError("No ENR 4.4 waypoints found")
    return points


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--pages", nargs=2, type=int, metavar=("FIRST", "LAST"))
    args = parser.parse_args()
    with pdfplumber.open(args.pdf) as source:
        points = extract(source, args.pages)
    rows = [json.dumps([name, *points[name]], separators=(",", ":")) for name in sorted(points)]
    OUTPUT.write_text("[\n" + ",\n".join(rows) + "\n]\n", encoding="utf-8", newline="\n")
    print(f"{len(points)} reference waypoints")
