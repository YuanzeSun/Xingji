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
    graph[a].push({ to: b, meters, id });
    graph[b].push({ to: a, meters, id });
  });
  return graph;
}

function railDistances(graph, target) {
  const distance = new Float64Array(graph.length).fill(Infinity), queue = new MinQueue();
  distance[target] = 0;
  queue.push({ node: target, meters: 0 }, 0);
  for (let current; (current = queue.pop());) {
    if (distance[current.node] !== current.meters) continue;
    for (const edge of graph[current.node]) {
      const meters = current.meters + edge.meters;
      if (meters >= distance[edge.to]) continue;
      distance[edge.to] = meters;
      queue.push({ node: edge.to, meters }, meters);
    }
  }
  return distance;
}

function shortestRoute(graph, from, to, remaining, limit, excludedNodes, excludedEdges) {
  if (!Number.isFinite(remaining[from]) || remaining[from] > limit) return null;
  const visited = new Map([[from, { node: from, meters: 0 }]]), queue = new MinQueue();
  queue.push(visited.get(from), remaining[from]);
  for (let current; (current = queue.pop());) {
    if (visited.get(current.node) !== current) continue;
    if (current.node === to) {
      const route = { meters: current.meters, steps: [] };
      for (let step = current; step.previous; step = step.previous) route.steps.push(step.edge);
      route.steps.reverse();
      return route;
    }
    for (const edge of graph[current.node]) {
      if (excludedNodes.has(edge.to) || (current.node === from && excludedEdges.has(edge.id))) continue;
      const meters = current.meters + edge.meters, score = meters + remaining[edge.to];
      if (!Number.isFinite(score) || score > limit || meters >= (visited.get(edge.to)?.meters ?? Infinity)) continue;
      const next = { node: edge.to, meters, edge, previous: current };
      visited.set(edge.to, next);
      queue.push(next, score);
    }
  }
  return null;
}

// Yen's algorithm over the railway graph. A trie records previously used
// continuations, so each spur search excludes only the matching prefix.
export async function* railRoutes(network, from, to, { signal } = {}) {
  if (signal?.aborted) return;
  const source = network.length, target = source + 1, graph = [...network, [], []];
  let virtualId = -1;
  for (const [end, stations] of [[source, from], [target, to]]) {
    for (const station of new Set(stations)) {
      const id = virtualId--;
      graph[end].push({ to: station, meters: 0, id });
      graph[station] = [...graph[station], { to: end, meters: 0, id }];
    }
  }
  const remaining = railDistances(graph, target);
  if (!Number.isFinite(remaining[source])) return;
  const limit = 2 * remaining[source];
  const candidates = new MinQueue(), seen = new Set(), prefixes = new Map();
  let route = shortestRoute(graph, source, target, remaining, limit, new Set(), new Set());
  seen.add(route.steps.map(edge => edge.id).join(','));
  let yieldAt = performance.now() + 12;
  while (route && !signal?.aborted) {
    const nodes = [source, ...route.steps.map(edge => edge.to)];
    if (route.meters) yield { meters: route.meters, steps: route.steps.slice(1, -1) };
    let prefix = prefixes;
    const excluded = new Set();
    let meters = 0;
    for (const [i, step] of route.steps.entries()) {
      if (signal?.aborted) return;
      if (performance.now() >= yieldAt) {
        await new Promise(resolve => setTimeout(resolve, 0));
        yieldAt = performance.now() + 12;
        if (signal?.aborted) return;
      }
      if (!prefix.has(step.id)) prefix.set(step.id, new Map());
      const spur = shortestRoute(graph, nodes[i], target, remaining, limit - meters, excluded, prefix);
      if (spur) {
        const steps = [...route.steps.slice(0, i), ...spur.steps];
        const key = steps.map(edge => edge.id).join(',');
        if (!seen.has(key)) {
          seen.add(key);
          candidates.push({ meters: meters + spur.meters, steps }, meters + spur.meters);
        }
      }
      prefix = prefix.get(step.id);
      excluded.add(nodes[i]);
      meters += step.meters;
    }
    route = candidates.pop();
  }
}
