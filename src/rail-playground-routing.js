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
  return { graph, edges };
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

function routeShape(edges, shortest) {
  const first = edges[shortest[0].id][4];
  if (!first) return null;
  const latitude = first[1], xScale = 111.195 * Math.cos(latitude * Math.PI / 180);
  const radius = Math.max(.45, Math.min(2, shortest.reduce((sum, edge) => sum + edge.meters, 0) / 180000));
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
    return (candidate, minimum) => {
      if (candidate.reduce((sum, edge) => sum + (edgeIds.has(edge.id) ? 0 : edge.meters), 0) < minimum * 1000) return false;
      let run = 0;
      for (const edge of candidate) {
        if (edgeIds.has(edge.id)) { run = 0; continue; }
        if (!outside.has(edge.id)) outside.set(edge.id, samples(edge.id).map(point => near(point) ? 0 : point[2]));
        const distances = outside.get(edge.id);
        const reversed = edge.from !== edges[edge.id][0];
        for (let i = 0; i < distances.length; i++) {
          const distance = distances[reversed ? distances.length - i - 1 : i];
          run = distance ? run + distance : 0;
          if (run >= minimum) return true;
        }
      }
      return false;
    };
  };
}

// Join the shortest trees from both ends across each rail edge. This finds
// alternative corridors without enumerating combinations of nearby tracks.
export async function* railRoutes({ graph, edges }, from, to, { signal } = {}) {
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
  const seen = new Set(), corridors = [];
  const minimum = Math.max(.8, Math.min(12, shortest / 85000));
  let indexRoute, yieldAt = performance.now() + 12;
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
    if (!indexRoute) indexRoute = routeShape(edges, steps);
    if (indexRoute && corridors.some(distinct => !distinct(steps, minimum))) continue;
    if (indexRoute) corridors.push(indexRoute(steps));
    yield { meters, steps: reversed ? steps.toReversed().map(step => ({ ...step, from: step.to, to: step.from })) : steps };
  }
}
