"""Build the playground database from a Geofabrik OSM extract or a railway-only OSM XML extract.

Usage: python scripts/prepare-rail-playground.py china.osm.pbf
Requires osmium, scipy and shapely. See public/rail-playground/NOTICE.txt for sources.
"""

import gzip
import heapq
import json
import math
from collections import defaultdict
from pathlib import Path
import sys

import osmium
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point
from shapely.ops import substring
from shapely.prepared import prep


def station_name(tags):
    name = tags.get('name:zh-Hans') or tags.get('name:zh') or tags.get('name', '')
    return ''.join(name.split()).removesuffix('火车站').removesuffix('站')


def rail_way(way):
    return (way.tags.get('railway') in ('rail', 'narrow_gauge')
            and way.tags.get('service') not in ('yard', 'siding', 'spur')
            and way.tags.get('usage') not in ('military', 'industrial', 'test'))


def station(tags):
    return (tags.get('railway') in ('station', 'halt')
            and tags.get('station') not in ('subway', 'light_rail', 'monorail', 'tram', 'yard', 'freight', 'disused')
            and tags.get('disused') != 'yes' and tags.get('train') != 'no')


class RailwayWays(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.ways = []
        self.stations = []
        self.required_nodes = set()

    def way(self, way):
        if rail_way(way):
            nodes = tuple(node.ref for node in way.nodes)
            self.ways.append((nodes, way.tags.get('name:zh') or way.tags.get('name', ''), way.tags.get('service') == 'crossover'))
            self.required_nodes.update(nodes)
        elif station(way.tags) and (name := station_name(way.tags)):
            nodes = tuple(node.ref for node in way.nodes)
            self.stations.append((name, nodes))
            self.required_nodes.update(nodes)


def meters(a, b):
    return math.hypot((a[0] - b[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), a[1] - b[1]) * 111195


def spatial(point):
    lon, lat = map(math.radians, point)
    return (6371000 * math.cos(lat) * math.cos(lon), 6371000 * math.cos(lat) * math.sin(lon), 6371000 * math.sin(lat))


def flat(points):
    return [round(value, 5) for point in points for value in point]


def track_graph(ways, points):
    aliases = {}

    def representative(node):
        while node in aliases:
            node = aliases[node]
        return node

    for path, _, crossover in ways:
        if crossover and len(path) > 1 and all(node in points for node in path):
            length = sum(meters(points[a], points[b]) for a, b in zip(path, path[1:]))
            if length <= 180:
                for node in path[1:]:
                    head, other = representative(path[0]), representative(node)
                    if head != other:
                        aliases[other] = head

    def adjacency_for_ways():
        adjacency = defaultdict(dict)
        for path, name, _ in ways:
            for a, b in zip(path, path[1:]):
                if a not in points or b not in points:
                    continue
                a, b = representative(a), representative(b)
                if a != b:
                    adjacency[a][b] = adjacency[b][a] = name or adjacency[a].get(b, '')
        return adjacency

    adjacency = adjacency_for_ways()
    # A station throat has numerous closely spaced junction points. Merge the
    # connected junctions inside each pocket before checking parallel tracks.
    junctions = {node for node, neighbors in adjacency.items() if len(neighbors) > 2}
    for start in sorted(junctions):
        if start in aliases:
            continue
        pending = [(start, 0)]
        reached = {start}
        while pending:
            node, distance = pending.pop()
            for neighbor in adjacency[node]:
                next_distance = distance + meters(points[node], points[neighbor])
                if neighbor in reached or neighbor in aliases or next_distance > 180:
                    continue
                pending.append((neighbor, next_distance))
                reached.add(neighbor)
                if neighbor in junctions:
                    aliases[neighbor] = start
    return adjacency_for_ways()


def corridors(adjacency, points):
    vertices = {node for node, neighbors in adjacency.items() if len(neighbors) != 2}
    ids = {node: i for i, node in enumerate(sorted(vertices))}
    edges = []
    extra = []
    processed = set()
    nearby = defaultdict(list)
    for start in [*sorted(vertices), *sorted(adjacency.keys() - vertices)]:
        for neighbor in adjacency[start]:
            pair = (min(start, neighbor), max(start, neighbor))
            if pair in processed:
                continue
            path = [start, neighbor]
            processed.add(pair)
            while path[-1] not in vertices and path[-1] != start:
                a, b = path[-2:]
                following = next(node for node in adjacency[b] if node != a)
                processed.add((min(b, following), max(b, following)))
                path.append(following)
            shape = [points[node] for node in path]
            length = max(1, round(sum(meters(a, b) for a, b in zip(shape, shape[1:]))))
            if start == path[-1] or start not in ids:
                extra.append(flat(LineString(shape).simplify(.0004).coords))
                continue
            a, b = sorted((ids[start], ids[path[-1]]))
            names = list(dict.fromkeys(adjacency[u][v] for u, v in zip(path, path[1:]) if adjacency[u][v]))
            curve = LineString(shape)
            edge = [ids[start], ids[path[-1]], length, ' → '.join(names), shape, curve]
            nearby[a, b].append(edge)
    for alternatives in nearby.values():
        kept = []
        for edge in sorted(alternatives, key=lambda edge: edge[2]):
            if any(abs(edge[2] - other[2]) <= max(180, edge[2] * .025) and
                   edge[5].hausdorff_distance(other[5]) < .0016 for other in kept):
                continue
            kept.append(edge)
        edges.extend(kept)
    return len(ids), edges, extra


def remove_parallel_detours(edges):
    graph = defaultdict(list)
    for i, (a, b, _, _, _, _) in enumerate(edges):
        graph[a].append((b, i))
        graph[b].append((a, i))
    removed = set()
    # Keep distinct alignments; collapse redundant ways through the same
    # stretch of track when the existing connections imply a comparably short path.
    for i in sorted(range(len(edges)), key=lambda i: edges[i][2], reverse=True):
        start, end, limit, _, _, line = edges[i]
        if len(graph[start]) < 2 or len(graph[end]) < 2:
            continue
        corridor = prep(line.simplify(.0002).buffer(.0018))
        limit += max(50, round(limit * .003))
        queue, best = [(0, start)], {start: 0}
        while queue:
            length, node = heapq.heappop(queue)
            if node == end:
                removed.add(i)
                break
            if length != best[node]:
                continue
            for neighbor, edge in graph[node]:
                if edge == i or edge in removed:
                    continue
                distance = length + edges[edge][2]
                if distance > limit or distance >= best.get(neighbor, math.inf):
                    continue
                if corridor.covers(edges[edge][5]):
                    best[neighbor] = distance
                    heapq.heappush(queue, (distance, neighbor))
    return [edge for i, edge in enumerate(edges) if i not in removed]


def split_at_stations(known_stations, vertices, corridors):
    samples, owners = [], []
    for index, (_, _, _, _, shape, _) in enumerate(corridors):
        for a, b in zip(shape, shape[1:]):
            pieces = max(1, math.ceil(meters(a, b) / 160))
            for i in range(pieces):
                x, y = (u + (v - u) * i / pieces for u, v in zip(a, b))
                samples.append(spatial((x, y)))
                owners.append(index)
        samples.append(spatial(shape[-1]))
        owners.append(index)
    tree = cKDTree(samples)
    stations_by_name = defaultdict(list)
    cuts = defaultdict(set)
    for name, point in sorted(known_stations):
        _, near = tree.query(spatial(point), k=24, distance_upper_bound=750)
        candidates = []
        origin = Point(point)
        for index in sorted({owners[i] for i in near if i < len(owners)}):
            line = corridors[index][5]
            position = line.project(origin)
            projected = line.interpolate(position)
            distance = meters(point, projected.coords[0])
            if distance <= 650:
                candidates.append((distance, index, min(line.length, round(position, 5))))
        if not candidates:
            continue
        candidates.sort()
        nearest = candidates[0][0]
        anchors = set()
        for distance, index, position in candidates[:4]:
            if distance > nearest + 50:
                break
            cuts[index].add(position)
            anchors.add((index, position))
        previous = next((row for row in stations_by_name[name] if meters(point, row[0]) < 1000), None)
        if previous is not None:
            previous[1].update(anchors)
        else:
            stations_by_name[name].append((point, anchors))

    output, anchors = [], {}
    for index, (a, b, _, name, _, curve) in enumerate(corridors):
        stops = [0, *sorted(cuts[index] - {0, curve.length}), curve.length]
        anchors[index, 0] = a
        for left, right in zip(stops, stops[1:]):
            tail = b if right == curve.length else vertices
            vertices += tail != b
            segment = substring(curve, left, right)
            shape = list(segment.coords)
            length = max(1, round(sum(meters(p, q) for p, q in zip(shape, shape[1:]))))
            output.append([anchors[index, left], tail, length, name, flat(segment.simplify(.0004).coords)])
            anchors[index, right] = tail
    stations = [[name, *flat([point]), sorted({anchors[anchor] for anchor in linked})]
                for name, rows in stations_by_name.items() for point, linked in rows]
    return vertices, output, stations


def main():
    source = Path(sys.argv[1])
    ways = RailwayWays()
    ways.apply_file(source, filters=[osmium.filter.KeyFilter('railway')])
    needed = osmium.IdTracker()
    for node in ways.required_nodes:
        needed.add_node(node)
    points = {node.id: (node.location.lon, node.location.lat)
              for node in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(needed.id_filter())}
    known_stations = [(name, (node.location.lon, node.location.lat))
                      for node in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(osmium.filter.TagFilter(('railway', 'station'), ('railway', 'halt')))
                      if station(node.tags) and (name := station_name(node.tags))]
    for name, path in ways.stations:
        outline = [points[node] for node in set(path) if node in points]
        if outline:
            known_stations.append((name, tuple(sum(values) / len(values) for values in zip(*outline))))
    vertices, edges, extra = corridors(track_graph(ways.ways, points), points)
    vertices, edges, stations = split_at_stations(known_stations, vertices, remove_parallel_detours(edges))
    data = {'vertices': vertices, 'stations': stations, 'edges': edges, 'extra': extra}
    default_output = Path(__file__).resolve().parents[1] / 'public' / 'rail-playground' / 'network.json.gz'
    target = Path(sys.argv[2]) if len(sys.argv) > 2 else default_output
    target.parent.mkdir(exist_ok=True)
    target.write_bytes(gzip.compress(json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode(), mtime=0))
    print(f'{len(data["stations"])} stations, {len(data["edges"])} edges, {target.stat().st_size:,} bytes')


if __name__ == '__main__':
    main()
