"""Rebuild the independently licensed aviation reference layer from FlightGear."""

import gzip
import json
import re
from pathlib import Path
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/flight-waypoints"
SOURCE = "https://gitlab.com/flightgear/fgdata/-/raw/e6c31a1942262085021e5952f7a48e1063c9419a/Navaids/awy.dat.gz"

with urlopen(SOURCE, timeout=30) as response:
    rows = gzip.decompress(response.read()).decode("latin-1").splitlines()

waypoints = set()
for row in rows[3:]:
    columns = row.split()
    if len(columns) != 10:
        continue
    for index in (0, 3):
        name, lat, lon = columns[index:index + 3]
        if re.fullmatch(r"(?=.*[A-Z])[A-Z0-9]{2,5}", name):
            waypoints.add((name, round(float(lon), 4), round(float(lat), 4)))

if len(waypoints) < 25_000 or "GNU General Public License" not in rows[1]:
    raise ValueError("Unexpected FlightGear source")

OUTPUT.mkdir(parents=True, exist_ok=True)
serialized = [json.dumps(point, separators=(",", ":")) for point in sorted(waypoints)]
points = ",\n".join(",".join(serialized[i:i + 32]) for i in range(0, len(serialized), 32))
(OUTPUT / "points.json").write_text("[\n" + points + "\n]\n", encoding="utf-8", newline="\n")
(OUTPUT / "NOTICE.txt").write_text(
    f"{rows[1]}\n\n"
    f"Source: {SOURCE}\n"
    "Modifications: extracted named airway endpoints, deduplicated, rounded coordinates, "
    "and converted to JSON. Rebuild with scripts/update-flight-waypoints.py.\n"
    "This dataset is distributed separately under GPL-2.0-or-later. See COPYING.txt.\n",
    encoding="utf-8", newline="\n",
)
print(f"{len(waypoints)} waypoints")
