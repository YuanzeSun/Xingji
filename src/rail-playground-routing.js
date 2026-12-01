const MIN_ROUTE_DIFFERENCE = .40;

class MinQueue {
  items = [];

  push(value, score) {
    const items = this.items;
    let index = items.length;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (items[parent].score <= score) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = { value, score };
  }

  pop() {
    const items = this.items, first = items[0], last = items.pop();
    if (!items.length) return first?.value;
    let index = 0;
    while (index * 2 + 1 < items.length) {
      let child = index * 2 + 1;
      if (items[child + 1]?.score < items[child].score) child++;
      if (last.score <= items[child].score) break;
      items[index] = items[child];
      index = child;
    }
    items[index] = last;
    return first.value;
  }
}

export function buildRailGraph({ vertices, edges }) {
  const graph = Array.from({ length: vertices }, () => []);
  edges.forEach(([a, b, meters], id) => {
    graph[a].push({ from: a, to: b, meters, id });
    graph[b].push({ from: b, to: a, meters, id });
  });
  const lineNames = edges.map(edge => (edge[3] || '').split(' → ').filter(Boolean));
  return { graph, edges, lineNames };
}

function shortestTree(graph, roots) {
  const distance = new Float64Array(graph.length).fill(Infinity), queue = new MinQueue();
  const previous = new Array(graph.length);
  for (const node of roots) {
    distance[node] = 0;
    queue.push({ node, meters: 0 }, 0);
  }
  for (let current; (current = queue.pop());) {
    if (distance[current.node] !== current.meters) continue;
    for (const edge of graph[current.node]) {
      const meters = current.meters + edge.meters;
      if (meters >= distance[edge.to]) continue;
      distance[edge.to] = meters;
      previous[edge.to] = edge;
      queue.push({ node: edge.to, meters }, meters);
    }
  }
  return { distance, previous };
}

function buildRoute(bridge, start, end, origins, destinations) {
  const steps = [];
  const seen = new Set([bridge.from]);
  for (let edge = start.previous[bridge.from]; edge; edge = start.previous[edge.from]) {
    if (destinations.has(edge.to)) return;
    steps.push(edge);
    seen.add(edge.from);
  }
  steps.reverse();
  let leg = bridge;
  while (leg) {
    if (seen.has(leg.to) || origins.has(leg.to)) return;
    seen.add(leg.to);
    steps.push(leg);
    const next = end.previous[leg.to];
    if (next && destinations.has(leg.to)) return;
    leg = next && { ...next, from: next.to, to: next.from };
  }
  return steps;
}

function routeProfile(steps, meters, lineNames) {
  const mileage = new Map();
  for (const edge of steps) {
    const names = lineNames[edge.id];
    for (const name of names) mileage.set(name, (mileage.get(name) || 0) + edge.meters / names.length);
  }
  const major = new Map([...mileage].filter(([, distance]) => distance >= Math.max(2000, meters * .07)));
  const namedMeters = [...major.values()].reduce((sum, distance) => sum + distance, 0);
  const rankedNames = [...(major.size ? major : mileage)].sort((a, b) => b[1] - a[1]);
  const longest = rankedNames[0]?.[1] || 0;
  const names = rankedNames.slice(0, major.size || 1).map(([name]) => name);
  return { steps, meters, major, namedMeters, longest, names, difference: 1 };
}

function lineDifference(a, b) {
  let shared = 0;
  for (const [name, meters] of a.major) shared += Math.min(meters, b.major.get(name) || 0);
  return (Math.min(a.namedMeters, b.namedMeters) - shared) / Math.min(a.meters, b.meters);
}

function routeShape(edges, shortest) {
  const latitude = edges[shortest.steps[0].id][4][1];
  const xScale = 111.195 * Math.cos(latitude * Math.PI / 180);
  const radius = Math.max(.45, Math.min(12, shortest.meters / 110000));
  const interval = radius / 2;
  const edgeSamples = new Map();
  function samples(id) {
    if (edgeSamples.has(id)) return edgeSamples.get(id);
    const coordinates = edges[id][4], points = [];
    for (let i = 2; i < coordinates.length; i += 2) {
      const x = coordinates[i - 2] * xScale, y = coordinates[i - 1] * 111.195;
      const dx = coordinates[i] * xScale - x, dy = coordinates[i + 1] * 111.195 - y;
      const length = Math.hypot(dx, dy), pieces = Math.max(1, Math.ceil(length / interval));
      for (let j = 0; j < pieces; j++) {
        const t = (j + .5) / pieces;
        points.push([x + dx * t, y + dy * t, length / pieces]);
      }
    }
    edgeSamples.set(id, points);
    return points;
  }
  const cell = value => Math.floor(value / radius);
  return steps => {
    const grid = new Map(), edgeIds = new Set(steps.map(edge => edge.id));
    for (const id of edgeIds) for (const point of samples(id)) {
      const key = cell(point[0]) + ':' + cell(point[1]);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(point);
    }
    const near = ([x, y]) => {
      const col = cell(x), row = cell(y);
      for (let i = col - 1; i <= col + 1; i++) for (let j = row - 1; j <= row + 1; j++) {
        if (grid.get(i + ':' + j)?.some(([px, py]) => (x - px) ** 2 + (y - py) ** 2 <= radius ** 2)) return true;
      }
      return false;
    };
    const outside = new Map();
    return candidate => {
      let meters = 0;
      for (const edge of candidate.steps) {
        if (edgeIds.has(edge.id)) continue;
        if (!outside.has(edge.id)) {
          let outsideKm = 0, totalKm = 0;
          for (const point of samples(edge.id)) {
            totalKm += point[2];
            if (!near(point)) outsideKm += point[2];
          }
          outside.set(edge.id, totalKm ? edge.meters * outsideKm / totalKm : 0);
        }
        meters += outside.get(edge.id);
      }
      return meters / candidate.meters;
    };
  };
}

// Join the shortest trees from both ends across each rail edge. This finds
// alternative corridors without enumerating combinations of nearby tracks.
export async function* railRoutes({ graph, edges, lineNames }, from, to, { signal } = {}) {
  if (signal?.aborted) return;
  const reversed = Math.min(...from) > Math.min(...to);
  if (reversed) [from, to] = [to, from];
  const origins = new Set(from), destinations = new Set(to);
  const end = shortestTree(graph, destinations);
  const shortest = Math.min(...from.map(node => end.distance[node]));
  if (!Number.isFinite(shortest) || !shortest) return;
  const start = shortestTree(graph, origins);
  const candidates = [];
  for (const adjacency of graph) for (const edge of adjacency) {
    const meters = start.distance[edge.from] + edge.meters + end.distance[edge.to];
    if (meters <= shortest * 2) candidates.push({ edge, meters });
  }
  candidates.sort((a, b) => a.meters - b.meters);
  const seen = new Set(), alternatives = [];
  const shapeAvailable = Boolean(edges[0]?.[4]);
  const toResult = ({ steps, meters, names }) => ({ meters,
    steps: reversed ? steps.toReversed().map(step => ({ ...step, from: step.to, to: step.from })) : steps,
    names });
  let selected, yieldAt = performance.now() + 12;
  for (const { edge, meters } of candidates) {
    if (signal?.aborted) return;
    if (performance.now() >= yieldAt) {
      await new Promise(resolve => setTimeout(resolve, 0));
      yieldAt = performance.now() + 12;
      if (signal?.aborted) return;
    }
    const steps = buildRoute(edge, start, end, origins, destinations);
    if (!steps) continue;
    const key = steps.map(step => step.id).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    const route = routeProfile(steps, meters, lineNames);
    if (!selected || !shapeAvailable) {
      selected = route;
      yield toResult(route);
    } else alternatives.push(route);
  }
  if (!alternatives.length || signal?.aborted) return;

  const indexRoute = routeShape(edges, selected);
  // Each result needs a distinct trunk or substantial geographic separation
  // from every result already shown. Favor useful alternatives close in distance.
  while (!signal?.aborted) {
    const outside = indexRoute(selected.steps);
    let best, priority = 0;
    for (const candidate of alternatives) {
      if (candidate.difference < MIN_ROUTE_DIFFERENCE) continue;
      if (performance.now() >= yieldAt) {
        await new Promise(resolve => setTimeout(resolve, 0));
        yieldAt = performance.now() + 12;
        if (signal?.aborted) return;
      }
      const difference = Math.max(lineDifference(candidate, selected), .85 * outside(candidate));
      candidate.difference = Math.min(candidate.difference, difference);
      if (candidate.difference < MIN_ROUTE_DIFFERENCE) continue;
      const score = candidate.difference * (shortest / candidate.meters) ** 4 * (1 + .45 * candidate.longest / candidate.meters);
      if (score > priority) { best = candidate; priority = score; }
    }
    if (!best) return;
    selected = best;
    yield toResult(best);
  }
}
