"""Extract FIR, CTA and sector boundaries from the ENR 2.1.1 and 2.1.3 eAIP JS exports."""

import argparse
import json
import math
import re
from pathlib import Path

POSITION = r"([NS]\d{6})\s+([EW]\d{7})"
ARC = re.compile(r"an? (anti)?clockwised arc with radius of (\d+(?:\.\d+)?)km centered at " + POSITION)
BOUNDARY_REFERENCES = {"National Boundaries", "Hong Kong Boundaries"}
OUTPUT = Path(__file__).resolve().parents[1] / "public/flight-waypoints/airspace.json"


def point(latitude, longitude):
    def degrees(text):
        value = int(text[1:-4]) + int(text[-4:-2]) / 60 + int(text[-2:]) / 3600
        return round(-value if text[0] in "SW" else value, 6)
    return degrees(longitude), degrees(latitude)


def bearing(center, end):
    lon, lat = map(math.radians, center)
    end_lon, end_lat = map(math.radians, end)
    delta = end_lon - lon
    return math.degrees(math.atan2(math.sin(delta) * math.cos(end_lat),
                                   math.cos(lat) * math.sin(end_lat) - math.sin(lat) * math.cos(end_lat) * math.cos(delta)))


def arc_points(start, end, center, radius_km, anticlockwise):
    first, last = bearing(center, start), bearing(center, end)
    sweep = -((first - last) % 360) if anticlockwise else (last - first) % 360
    lon, lat = map(math.radians, center)
    radius = radius_km / 6371.0088
    steps = max(1, math.ceil(abs(sweep) / 5))
    for index in range(1, steps):
        angle = math.radians(first + index / steps * sweep)
        y = math.asin(math.sin(lat) * math.cos(radius) + math.cos(lat) * math.sin(radius) * math.cos(angle))
        x = lon + math.atan2(math.sin(angle) * math.sin(radius) * math.cos(lat), math.cos(radius) - math.sin(lat) * math.sin(y))
        yield round(math.degrees(x), 6), round(math.degrees(y), 6)


def outlines(values):
    segments, current = [], []
    for index, value in enumerate(values):
        if match := re.fullmatch(POSITION, value):
            current.append(point(*match.groups()))
        elif value in BOUNDARY_REFERENCES:
            # The table references the boundary but supplies no vertices for it.
            if len(current) > 1:
                segments.append(current)
            current = []
        elif match := ARC.fullmatch(value):
            anticlockwise, radius, *center = match.groups()
            endpoint = re.fullmatch(POSITION, values[index + 1])
            current.extend(arc_points(current[-1], point(*endpoint.groups()), point(*center), float(radius), anticlockwise))
        else:
            raise ValueError(f"Unrecognized lateral limit: {value}")
    if len(current) > 1:
        segments.append(current)
    return segments


def label_anchor(paths):
    vertices = [coord for path in paths for coord in path]
    if vertices[0] != vertices[-1]:
        vertices.append(vertices[0])
    pairs = [(a, b, a[0] * b[1] - a[1] * b[0]) for a, b in zip(vertices, vertices[1:])]
    area = sum(weight for _, _, weight in pairs)
    if abs(area) < 1e-7:
        return vertices[0]
    return [round(sum((a[i] + b[i]) * weight for a, b, weight in pairs) / (3 * area), 6) for i in (0, 1)]


def record(row, parent=""):
    paths = outlines([entry["value"].strip() for entry in children(row, "lateralLimit")])
    if not paths:
        return None
    code, name, kind = row["locationIndicator"], row["nameCn"], row["type"]
    title = f"{name}情报区" if kind == "FIR" else f"{name}管制区" if kind == "CTA" else f"{parent} · {name}"
    return [name if kind == "SECTOR" else title, title, code, label_anchor(paths), paths]


def children(row, key):
    return (row.get(key) or {}).get("list", [])


def read_table(path):
    return json.loads(path.read_text(encoding="utf-8-sig").split("=", 1)[1].strip().removesuffix(";"))["list"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fir", type=Path)
    parser.add_argument("cta", type=Path)
    args = parser.parse_args()
    regions = read_table(args.fir)
    control_areas = [area for region in read_table(args.cta) for area in children(region, "airspace")]
    data = {
        "fir": [item for row in regions if (item := record(row))],
        "cta": [item for row in control_areas if (item := record(row))],
        "sector": [item for area in control_areas for row in children(area, "airspace") if (item := record(row, area["nameCn"]))],
    }
    if any(not rows for rows in data.values()):
        raise ValueError("The export must contain FIR, CTA and sector boundary coordinates")
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(", ".join(f"{len(rows)} {kind}" for kind, rows in data.items()))
