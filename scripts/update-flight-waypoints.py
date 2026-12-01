"""Extract waypoint names, coordinates and airway segments from an eAIP ZIP."""

import argparse
import json
import re
from pathlib import Path
from zipfile import ZipFile


OUTPUT = Path(__file__).resolve().parents[1] / "public/flight-waypoints"
POSITION = re.compile(r"([NSEW])(\d{1,3})°\s*(\d{1,2}(?:\.\d+)?)′(?:\s*(\d{1,2}(?:\.\d+)?)″)?")


def degrees(text):
    direction, whole, minutes, seconds = POSITION.fullmatch(text.strip()).groups()
    value = int(whole) + float(minutes) / 60 + float(seconds or 0) / 3600
    return round(-value if direction in "SW" else value, 6)


def extract(archive):
    points = {}
    segments = set()
    for entry in archive.namelist():
        if entry.startswith("__MACOSX/") or not entry.endswith(".js"):
            continue
        section = Path(entry).name
        if not re.match(r"ENR (?:4\.4 |3\.)", section):
            continue
        # The eAIP files consist of a variable assignment containing JSON.
        rows = json.loads(archive.read(entry).decode("utf-8-sig").split("=", 1)[1].strip().removesuffix(";"))["list"]
        if section.startswith("ENR 4.4 "):
            for row in rows:
                points[row["designator"]] = (degrees(row["longitude"]), degrees(row["latitude"]))
            continue
        for airway in rows:
            legs = airway["routePointSegment"]["list"]
            for index, leg in enumerate(legs):
                if leg["type"] != "1":
                    continue
                start, end = legs[index - 1], legs[index + 1]
                assert start["type"] == end["type"] == "0"
                endpoints = []
                for point in (start, end):
                    lat, lon = (degrees(coord[0]) for coord in POSITION.finditer(point["coordinate"]))
                    endpoints.append((lon, lat))
                if endpoints[0] != endpoints[1]:
                    segments.add((airway["designator"], *sorted(endpoints)))
    if not points or not segments:
        raise ValueError("The archive must contain both ENR 4.4 and ENR 3 airway data")
    return [(name, *points[name]) for name in sorted(points)], sorted(segments)


def write_rows(filename, rows):
    lines = [json.dumps(row, separators=(",", ":")) for row in rows]
    (OUTPUT / filename).write_text("[\n" + ",\n".join(lines) + "\n]\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    with ZipFile(args.archive) as source:
        waypoints, airways = extract(source)
    write_rows("china.json", waypoints)
    write_rows("airways.json", airways)
    print(f"{len(waypoints)} waypoints, {len(airways)} airway segments")
