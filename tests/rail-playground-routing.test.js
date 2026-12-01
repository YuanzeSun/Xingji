import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRailGraph, railRoutes } from '../src/rail-playground-routing.js';

async function routes(vertices, edges, from, to, options) {
  const found = [];
  for await (const route of railRoutes(buildRailGraph({ vertices, edges }), from, to, options)) found.push(route);
  return found;
}

test('lists each non-cyclic railway route up to twice the shortest distance in order', async () => {
  const found = await routes(6, [[0, 1, 4], [1, 4, 6], [0, 2, 7], [2, 4, 7], [0, 3, 10], [3, 4, 10], [0, 5, 11], [5, 4, 10], [1, 2, 2]], [0], [4]);
  assert.deepEqual(found.map(route => route.meters), [10, 13, 14, 15, 20]);
  for (const { steps } of found) {
    const vertices = [0, ...steps.map(step => step.to)];
    assert.equal(new Set(vertices).size, vertices.length);
  }
  assert.equal(new Set(found.map(route => route.steps.map(step => step.id).join())).size, found.length);
});

test('different tracks at the endpoint stations do not connect through a mid-route stop', async () => {
  const edges = [[0, 2, 10], [1, 3, 12], [3, 4, 4], [2, 5, 9]];
  assert.deepEqual((await routes(6, edges, [0, 1], [4, 5])).map(route => route.meters), [16, 19]);
  assert.deepEqual(await routes(6, edges, [0], [4]), []);
});

test('aborting an in-progress search stops enumeration', async () => {
  const controller = new AbortController();
  const graph = buildRailGraph({ vertices: 3, edges: [[0, 1, 5], [0, 2, 5], [1, 2, 5]] });
  const generator = railRoutes(graph, [0], [2], { signal: controller.signal });
  assert.equal((await generator.next()).value.meters, 5);
  controller.abort();
  assert.equal((await generator.next()).done, true);
});
