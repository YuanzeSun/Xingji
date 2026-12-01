"""Compact OSM way and station extracts for railway-routing junctions."""

import argparse
import json
from pathlib import Path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extracts", nargs="+", type=Path, help="OSM JSON extracts with way geometry")
    args = parser.parse_args()
    nodes, tracks, stations = {}, {}, set()
    for extract in args.extracts:
        for row in json.loads(extract.read_text(encoding="utf-8"))["elements"]:
            tags = row.get("tags", {})
            name = tags.get("name:zh") or tags.get("name", "")
            if row["type"] == "node" and name and tags.get("railway") in {"station", "halt"} and tags.get("station") != "subway":
                stations.add((name.removesuffix("站"), row["lon"], row["lat"]))
            if row["type"] != "way" or tags.get("railway") != "rail" or tags.get("service") in {"spur", "yard", "siding"}:
                continue
            if tags.get("usage") in {"industrial", "military", "tourism", "test"}:
                continue
            speed = tags.get("maxspeed", "")
            high = tags.get("highspeed") == "yes" or any(word in name for word in ("高速", "客专", "客运专线", "城际")) or speed.isdecimal() and int(speed) >= 200
            for node, point in zip(row["nodes"], row["geometry"], strict=True):
                nodes[node] = (point["lon"], point["lat"])
            tracks[row["id"]] = [name, int(high), row["nodes"]]
    sorted_nodes = sorted(nodes)
    index = {node: i for i, node in enumerate(sorted_nodes)}
    ways = [[name, high, *[index[node] for node in path]] for name, high, path in tracks.values()]
    output = Path(__file__).resolve().parents[1] / "public/rail-routing/junctions.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    layers = [sorted(stations), [nodes[node] for node in sorted_nodes], ways]
    output.write_text("[\n" + ",\n".join(json.dumps(layer, ensure_ascii=False, separators=(",", ":")) for layer in layers) + "\n]\n", encoding="utf-8", newline="\n")
    print(f"{len(stations)} station points, {len(nodes)} vertices, {len(ways)} ways")
