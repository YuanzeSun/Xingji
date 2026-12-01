import { projectPoint, unwrapLongitude } from './geo.js';
import { escape as e } from './html.js';

export const AIRWAY_SOURCE = 'https://www.eaipchina.cn/e-AIP';
let loading;

export function loadAirwayReference() {
  loading ??= fetch('./flight-waypoints/airways.json').then(response => {
    if (!response.ok) throw new Error('未能加载参考航路');
    return response.json();
  }).catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

const corridor = .40;
const minimumPartialSpan = .14;

function trackProjection(line, center) {
  const stride = Math.max(1, Math.ceil(line.length / 320));
  const cosine = Math.cos(line[Math.floor(line.length / 2)][1] * Math.PI / 180);
  const points = [];
  let longitude = center;
  for (const [index, [lon, lat]] of line.entries()) {
    longitude = unwrapLongitude(lon, longitude);
    if (index % stride === 0 || index === line.length - 1) points.push([longitude * cosine, lat]);
  }
  const middle = (points[0][0] + points.at(-1)[0]) / (2 * cosine);
  const project = ([lon, lat]) => [unwrapLongitude(lon, middle) * cosine, lat];
  let progress = 0;
  const edges = [];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1], [endX, endY] = points[i];
    const dx = endX - x, dy = endY - y, length = Math.hypot(dx, dy);
    if (!length) continue;
    edges.push({ x, y, dx, dy, length, progress });
    progress += length;
  }
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
  const [west, east, south, north] = [Math.min(...xs) - corridor, Math.max(...xs) + corridor, Math.min(...ys) - corridor, Math.max(...ys) + corridor];
  function locate(x, y, unitX, unitY) {
    if (x < west || x > east || y < south || y > north) return;
    let best, nearest = corridor ** 2;
    for (const edge of edges) {
      const alignment = (unitX * edge.dx + unitY * edge.dy) / edge.length;
      if (alignment < .73) continue;
      const px = x - edge.x, py = y - edge.y;
      const along = (px * edge.dx + py * edge.dy) / edge.length;
      if (along < -.02 || along > edge.length + .02) continue;
      const t = Math.max(0, Math.min(1, along / edge.length));
      const distance = (px - t * edge.dx) ** 2 + (py - t * edge.dy) ** 2;
      if (distance >= nearest) continue;
      nearest = distance;
      best = { at: edge.progress + t * edge.length, alignment, distance: Math.sqrt(distance) };
    }
    return best;
  }
  return { project, locate };
}

function matchOverlap(locate, [x, y], [endX, endY]) {
  const dx = endX - x, dy = endY - y, length = Math.hypot(dx, dy);
  if (!length) return;
  const count = Math.max(5, Math.min(48, Math.ceil(length / .065)));
  const unitX = dx / length, unitY = dy / length;
  let run, best;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const match = locate(x + dx * t, y + dy * t, unitX, unitY);
    if (!match) { run = undefined; continue; }
    const { at, alignment, distance } = match;
    if (!run || at < run.end - .015 || at > run.end + length / count * 2.6 + .035) {
      run = { start: at, end: at, first: i, count: 0, alignment: 0, distance: 0 };
    }
    run.end = Math.max(run.end, at);
    run.count++;
    run.alignment += alignment;
    run.distance += distance;
    const overlap = (i - run.first) / count, span = run.end - run.start;
    if (!overlap || span > overlap * length * 1.65) continue;
    const average = run.alignment / run.count, deviation = run.distance / run.count;
    const full = overlap >= .55 && span >= .45 * length && average >= .82;
    // A long published leg may only be flown in part. Require a sustained, closer fit in that case.
    if (!full && (span < Math.max(minimumPartialSpan, overlap * length * .60) || average < .89 || deviation > .29)) continue;
    const score = span * (.27 + .43 * average + .30 * (1 - deviation / corridor)) * (full ? 1 : .92);
    if (!best || score > best.score) {
      best = { start: run.start, end: run.end, score, deviation, alignment: average,
        firstFraction: full ? 0 : run.first / count, lastFraction: full ? 1 : t };
    }
  }
  return best;
}

function airwayPoint(from, to, fraction) {
  if (fraction === 0) return from;
  if (fraction === 1) return to;
  return [from[0] + fraction * (unwrapLongitude(to[0], from[0]) - from[0]), from[1] + fraction * (to[1] - from[1])];
}

function alignedSegments(airways, line, center) {
  const { project, locate } = trackProjection(line, center);
  const fixes = new Map(), candidates = [];
  const fix = point => {
    const key = point.join(',');
    if (!fixes.has(key)) fixes.set(key, project(point));
    return fixes.get(key);
  };
  for (const [name, a, b, directions] of airways) {
    const first = fix(a), last = fix(b);
    const forward = directions & 1 ? matchOverlap(locate, first, last) : undefined;
    const backward = directions & 2 ? matchOverlap(locate, last, first) : undefined;
    const reverse = (backward?.score || 0) > (forward?.score || 0);
    const match = reverse ? backward : forward;
    if (!match) continue;
    const { firstFraction, lastFraction } = match;
    const fromFraction = reverse ? 1 - lastFraction : firstFraction;
    const toFraction = reverse ? 1 - firstFraction : lastFraction;
    const start = airwayPoint(a, b, fromFraction), end = airwayPoint(a, b, toFraction);
    candidates.push({ name, a, b, ...match, fromFraction, toFraction,
      from: (reverse ? end : start).join(','), to: (reverse ? start : end).join(',') });
  }
  return candidates.sort((a, b) => a.start - b.start);
}

function bestChain(candidates) {
  const ends = new Map();
  let best;
  for (const segment of candidates) {
    const arrival = ends.get(segment.from);
    const previous = arrival?.segment.end <= segment.start + .09 ? arrival : undefined;
    const score = (previous?.score || 0) + segment.score;
    if (score <= (ends.get(segment.to)?.score || 0)) continue;
    const choice = { previous, segment, score };
    ends.set(segment.to, choice);
    if (!best || score > best.score) best = choice;
  }
  const chain = [];
  for (let at = best; at; at = at.previous) chain.push(at.segment);
  return chain.reverse();
}

function connectedPaths(segments, center) {
  const fixes = new Map();
  const fix = point => {
    const key = point.join(',');
    if (!fixes.has(key)) fixes.set(key, { point, edges: [] });
    return fixes.get(key);
  };
  const edges = segments.map(({ a, b, names }) => {
    const from = fix(a), to = fix(b), edge = { from, to, names };
    from.edges.push(edge);
    to.edges.push(edge);
    return edge;
  });
  const remaining = new Set(edges), paths = [];
  function walk(start, edge) {
    const points = [projectPoint(start.point, center)], names = new Set();
    let at = start, longitude = unwrapLongitude(start.point[0], center);
    while (remaining.delete(edge)) {
      for (const name of edge.names) names.add(name);
      at = at === edge.from ? edge.to : edge.from;
      longitude = unwrapLongitude(at.point[0], longitude);
      points.push(projectPoint(at.point, longitude));
      if (at.edges.length !== 2) break;
      edge = at.edges.find(next => remaining.has(next));
    }
    paths.push({ names: [...names], points });
  }
  for (const fix of fixes.values()) if (fix.edges.length !== 2) {
    for (const edge of fix.edges) if (remaining.has(edge)) walk(fix, edge);
  }
  for (const edge of remaining) walk(edge.from, edge);
  return paths;
}

function mergeAirwayRanges(selected) {
  const ranges = [];
  for (const matches of selected.values()) {
    let range;
    for (const { a, b, name, fromFraction, toFraction } of matches.sort((left, right) => left.fromFraction - right.fromFraction)) {
      if (!range || fromFraction > range.toFraction) {
        range = { a, b, fromFraction, toFraction, names: new Set() };
        ranges.push(range);
      }
      range.toFraction = Math.max(range.toFraction, toFraction);
      range.names.add(name);
    }
  }
  return ranges.map(({ a, b, fromFraction, toFraction, names }) => ({
    a: airwayPoint(a, b, fromFraction), b: airwayPoint(a, b, toFraction), names
  }));
}

export function matchingAirwayPaths(airways, lines, center) {
  const selected = new Map();
  for (const line of lines) {
    if (line.length < 2) continue;
    let candidates = alignedSegments(airways, line, center);
    while (candidates.length) {
      const chain = bestChain(candidates);
      const first = chain[0], last = chain.at(-1);
      // Prefer a connected route, keeping isolated segments only when the fit is clear.
      if (chain.length === 1 && (first.deviation > .33 || first.alignment < .86)) {
        candidates = candidates.filter(segment => segment !== first);
        continue;
      }
      for (const segment of chain) {
        const { a, b } = segment;
        const key = a.join(',') + ':' + b.join(',');
        if (!selected.has(key)) selected.set(key, []);
        selected.get(key).push(segment);
      }
      candidates = candidates.filter(segment => segment.end <= first.start || segment.start >= last.end);
    }
  }
  return connectedPaths(mergeAirwayRanges(selected), center);
}

export function renderReferenceAirways(layer, status, reference, tracks, center, offsets = [0]) {
  const paths = matchingAirwayPaths(reference, tracks, center);
  layer.innerHTML = paths.flatMap(({ names, points }) => offsets.map(offset =>
    `<path transform="translate(${offset},0)" d="M${points.join('L')}" vector-effect="non-scaling-stroke"><title>${e(names.join(' / '))}</title></path>`)).join('');
  status.textContent = paths.length ? '' : '未匹配到参考航路';
}
