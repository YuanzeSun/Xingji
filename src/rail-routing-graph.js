import { distanceKm } from './geo.js';
import { calendarDate } from './journey-date.js';
import { railStationKey } from './rail-route-snapshot.js';

const CELL = .008;
const cell = value => Math.floor(value / CELL);
const interpolate = (a, b, t) => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
export const isHighSpeedRailName = name => /高速|客专|客运专线|城际/.test(name);

function indexPoint(index, point, item) {
  const key = cell(point[0]) + ',' + cell(point[1]);
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(item);
}
function* around(index, point) {
  const x = cell(point[0]), y = cell(point[1]);
  for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 1; dy++) {
    yield* (index.get((x + dx) + ',' + (y + dy)) || []);
  }
}

function projectedOn(point, a, b) {
  const cos = Math.cos(point[1] * Math.PI / 180);
  const dx = (b[0] - a[0]) * cos, dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * cos * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  const position = interpolate(a, b, t);
  return { t, position, distance: distanceKm(point, position) };
}

export function railRoutingGraph(lines, junctions, vicinity) {
  const vertices = [], lineIndex = new Map(), endpoints = [], known = new Map();
  const add = point => { const vertex = { point, links: new Map() }; vertices.push(vertex); return vertex; };
  function link(a, b, name, high, transfer = false) {
    if (a === b) return;
    const edge = { name, high, length: distanceKm(a.point, b.point), transfer };
    a.links.set(b, edge); b.links.set(a, edge);
    return edge;
  }
  for (const { name, segments } of lines) for (const line of segments) {
    const high = isHighSpeedRailName(name);
    let previous;
    for (let i = 1; i < line.length; i++) {
      const from = line[i - 1], to = line[i];
      if (!vicinity(from) && !vicinity(to)) { previous = undefined; continue; }
      if (!previous) previous = add(from);
      if (i === 1) endpoints.push(previous);
      const subdivisions = Math.max(1, Math.ceil(distanceKm(from, to) / .2));
      for (let j = 1; j <= subdivisions; j++) {
        const next = add(j === subdivisions ? to : interpolate(from, to, j / subdivisions));
        const edge = { a: previous, b: next, name, high };
        link(previous, next, name, high);
        indexPoint(lineIndex, previous.point, edge);
        previous = next;
      }
      const key = to.join(',');
      if (!known.has(key)) known.set(key, []);
      known.get(key).push(previous);
      if (i === line.length - 1) endpoints.push(previous);
    }
  }
  // The catalog splits named rails where an endpoint shares a surveyed track vertex.
  for (const endpoint of endpoints) for (const other of known.get(endpoint.point.join(',')) || []) {
    if (endpoint !== other) link(endpoint, other, '', false, true);
  }
  function nearest(point, high) {
    let best;
    for (const edge of around(lineIndex, point)) {
      if (edge.high !== high) continue;
      const candidate = projectedOn(point, edge.a.point, edge.b.point);
      if (candidate.distance <= .026 && (!best || candidate.distance < best.distance)) best = { ...candidate, edge };
    }
    return best;
  }
  const aligned = new Map();
  // Connect two data sources only where consecutive OSM vertices follow the same track.
  for (const [, points, ways] of junctions) {
    const nodes = points.map(point => vicinity(point) ? add(point) : null);
    const matches = [new Map(), new Map()];
    const match = (vertex, high) => {
      const cache = matches[Number(high)];
      if (!cache.has(vertex)) cache.set(vertex, nearest(vertex.point, high));
      return cache.get(vertex);
    };
    for (const [name, highFlag, ...path] of ways) {
      const high = Boolean(highFlag);
      for (let i = 1; i < path.length; i++) {
        const a = nodes[path[i - 1]], b = nodes[path[i]];
        if (!a || !b) continue;
        const length = link(a, b, name, high)?.length;
        if (!length || length < .009) continue;
        const start = match(a, high), end = match(b, high);
        if (!start || !end || start.edge.name !== end.edge.name ||
            distanceKm(start.position, end.position) < .75 * length ||
            distanceKm(interpolate(a.point, b.point, .5), interpolate(start.position, end.position, .5)) > .034) continue;
        for (const [vertex, target] of [[a, start], [b, end]]) {
          if (!aligned.has(target.edge)) aligned.set(target.edge, new Map());
          aligned.get(target.edge).set(vertex, target);
        }
      }
    }
  }
  for (const [edge, joins] of aligned) {
    const { a, b, name, high } = edge;
    a.links.delete(b); b.links.delete(a);
    let previous = a;
    for (const [vertex, { position, t }] of [...joins].sort((left, right) => left[1].t - right[1].t)) {
      const current = t === 0 ? a : t === 1 ? b : add(position);
      link(previous, current, name, high);
      link(current, vertex, name, high, true);
      previous = current;
    }
    link(previous, b, name, high);
  }
  const index = new Map();
  for (const vertex of vertices) if (vertex.links.size) indexPoint(index, vertex.point, vertex);
  return index;
}

class Queue {
  values = [];
  add(item) {
    const values = this.values;
    let i = values.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (values[parent][0] <= item[0]) break;
      values[i] = values[parent]; i = parent;
    }
    values[i] = item;
  }
  next() {
    const values = this.values, first = values[0], item = values.pop();
    if (values.length) {
      let i = 0;
      while (2 * i + 1 < values.length) {
        let child = 2 * i + 1;
        if (child + 1 < values.length && values[child + 1][0] < values[child][0]) child++;
        if (item[0] <= values[child][0]) break;
        values[i] = values[child]; i = child;
      }
      values[i] = item;
    }
    return first;
  }
}

function* pathsFrom(start, goals, high, limit, discouraged) {
  const queue = new Queue(), scores = new Map([[start, 0]]), previous = new Map();
  const pending = new Set(goals.keys());
  queue.add([0, start]);
  for (let item; pending.size && (item = queue.next());) {
    const [score, node] = item;
    if (score !== scores.get(node)) continue;
    if (pending.delete(node)) {
      const path = [];
      for (let at = node; at; at = previous.get(at)) path.push(at);
      yield [node, score, path.reverse()];
    }
    for (const [next, edge] of node.links) {
      const reusePenalty = discouraged?.has(edge) ? 2 : 0;
      const cost = score + edge.length * ((edge.high === high ? 1 : 2) + reusePenalty) + (edge.transfer ? .025 : 0);
      if (cost > limit || cost >= (scores.get(next) ?? Infinity)) continue;
      scores.set(next, cost);
      previous.set(next, node);
      queue.add([cost, next]);
    }
  }
}

function stationAnchors(graph, coordinates, high) {
  const nearby = new Map();
  for (const point of coordinates) for (const vertex of around(graph, point)) {
    const distance = distanceKm(point, vertex.point);
    if (distance <= .65 && distance < (nearby.get(vertex) ?? Infinity)) nearby.set(vertex, distance);
  }
  const ranked = [...nearby].map(([vertex, distance]) => ({
    vertex, distance, score: distance + ([...vertex.links.values()].some(edge => edge.high === high) ? 0 : .22)
  })).sort((a, b) => a.score - b.score);
  const buckets = new Map();
  const selected = new Map();
  for (const { vertex, distance } of ranked) {
    const key = vertex.point.map(value => Math.round(value / .0035)).join(',');
    if ((buckets.get(key) || 0) >= 2) continue;
    selected.set(vertex, distance);
    buckets.set(key, (buckets.get(key) || 0) + 1);
    if (selected.size === 8) break;
  }
  return selected;
}

const stopTime = (stop, time, date) => stop[time] && Date.parse(calendarDate(stop[date]) + 'T' + stop[time] + ':00Z');

function findTimetableRoute(stops, anchors, high, allowMileageMismatch, discouraged) {
  let states = new Map([...anchors[0]].map(([node, offset]) => [node, { score: offset * 4 }]));
  for (let i = 1; i < stops.length; i++) {
    const before = stops[i - 1], after = stops[i], next = new Map();
    const mileage = (after.distanceKm ?? NaN) - (before.distanceKm ?? NaN);
    const straight = mileage > 0 ? 0 : Math.min(...[...states.keys()].flatMap(from =>
      [...anchors[i].keys()].map(to => distanceKm(from.point, to.point))));
    const minutes = (stopTime(after, 'arrivalTime', 'arrivalDate') - stopTime(before, 'departureTime', 'departureDate')) / 60000;
    const limit = ((mileage > 0 ? mileage : straight * 1.8) * 2.5 + 35) * (discouraged ? 3 : 1);
    let rejectedByMileage = false;
    for (const [start, previous] of states) for (const [node, cost, path] of pathsFrom(start, anchors[i], high, limit, discouraged)) {
      if (path.length < 2) continue;
      const edges = path.slice(1).map((vertex, j) => path[j].links.get(vertex));
      const length = edges.reduce((total, edge) => total + edge.length, 0);
      const mileageError = mileage > 0 ? Math.abs(length - mileage) : 0;
      const mismatch = mileageError > Math.max(7, mileage * .15);
      if (minutes > 0 && length / minutes * 60 > (high ? 400 : 210) + 2) continue;
      if (mismatch && !allowMileageMismatch) { rejectedByMileage = true; continue; }
      const score = previous.score + cost + 4 * anchors[i].get(node) + .4 * mileageError;
      if (score < (next.get(node)?.score ?? Infinity)) {
        const mileageWarning = mismatch ? { from: before.station, to: after.station, length, mileage } : null;
        next.set(node, { score, previous, path, edges, mileageWarning });
      }
    }
    if (!next.size) return { failed: [before.station, after.station].map(railStationKey), reason: '铁路网无法连通区间', rejectedByMileage };
    states = next;
  }
  let best = [...states.values()].sort((a, b) => a.score - b.score)[0];
  const legs = [], mileageWarnings = [];
  for (; best?.path; best = best.previous) {
    legs.unshift({ points: best.path.map(vertex => vertex.point), edges: best.edges });
    if (best.mileageWarning) mileageWarnings.unshift(best.mileageWarning);
  }
  return { legs, mileageWarnings, lengthKm: routeLength(legs) };
}

const routeLength = legs => legs.reduce((total, leg) => total + leg.edges.reduce((sum, edge) => sum + edge.length, 0), 0);

function routeCorridor(legs) {
  const index = new Map();
  for (const { points, edges } of legs) for (let i = 0; i < edges.length; i++) {
    if (!edges[i].transfer) indexPoint(index, points[i], [points[i], points[i + 1]]);
  }
  return index;
}

function hasDifferentCorridor(legs, corridor, minimumDistance) {
  let separateDistance = 0;
  for (const { points, edges } of legs) for (let i = 0; i < edges.length; i++) {
    if (edges[i].transfer) continue;
    const midpoint = interpolate(points[i], points[i + 1], .5);
    const nearby = [...around(corridor, midpoint)].some(([from, to]) => projectedOn(midpoint, from, to).distance <= .3);
    if (!nearby) separateDistance += edges[i].length;
    if (separateDistance >= minimumDistance) return true;
  }
  return false;
}

export function routeTimetable(graph, stops, stationPoints, high, { findAlternatives = false, signal } = {}) {
  const positions = stops.map(stop => stationPoints.get(railStationKey(stop.station)) || []);
  const anchors = positions.map(points => stationAnchors(graph, points, high));
  const missing = anchors.findIndex(candidates => !candidates.size);
  if (missing !== -1) return { failed: [railStationKey(stops[missing].station)], reason: '未定位车站' };
  const strict = findTimetableRoute(stops, anchors, high, false);
  const allowMismatch = Boolean(strict.rejectedByMileage);
  const result = allowMismatch ? findTimetableRoute(stops, anchors, high, true) : strict;
  if (!findAlternatives || !result.legs) return result;
  const length = result.lengthKm, alternatives = [], corridors = [routeCorridor(result.legs)];
  const discouraged = new Set(result.legs.flatMap(leg => leg.edges));
  const alternateAnchors = positions.map((points, index) => new Map([...anchors[index], ...stationAnchors(graph, points, !high)]));
  // Reweight reused track to find other corridors while keeping scheduled stops and limits.
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted();
    const candidate = findTimetableRoute(stops, alternateAnchors, high, allowMismatch, discouraged);
    if (!candidate.legs) break;
    const before = discouraged.size;
    for (const { edges } of candidate.legs) for (const edge of edges) discouraged.add(edge);
    if (discouraged.size === before) break;
    if (Math.abs(candidate.lengthKm - length) > Math.max(10, length * .3) ||
        !corridors.every(corridor => hasDifferentCorridor(candidate.legs, corridor, Math.min(4, length * .15)))) continue;
    alternatives.push(candidate);
    corridors.push(routeCorridor(candidate.legs));
  }
  return { ...result, alternatives };
}
