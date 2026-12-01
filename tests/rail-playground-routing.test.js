import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { buildRailGraph, railRoutes } from '../src/rail-playground-routing.js';

async function routes(vertices, edges, from, to, options) {
  const found = [];
  for await (const route of railRoutes(buildRailGraph({ vertices, edges }), from, to, options)) found.push(route);
  return found;
}

test('lists railway alternatives up to twice the shortest distance in order without loops', async () => {
  const found = await routes(6, [[0, 1, 4], [1, 4, 6], [0, 2, 7], [2, 4, 7], [0, 3, 10], [3, 4, 10], [0, 5, 11], [5, 4, 10], [1, 2, 2]], [0], [4]);
  assert.deepEqual(found.map(route => route.meters), [10, 13, 14, 20]);
  for (const { steps } of found) {
    const vertices = [0, ...steps.map(step => step.to)];
    assert.equal(new Set(vertices).size, vertices.length);
  }
  assert.equal(new Set(found.map(route => route.steps.map(step => step.id).join())).size, found.length);
});

test('near-parallel tracks collapse while a sustained deviation remains a route', async () => {
  const edge = (a, b, length, shape) => [a, b, length, '', shape];
  const edges = [
    edge(0, 1, 10000, [120, 30, 120.1, 30]),
    edge(1, 4, 10000, [120.1, 30, 120.2, 30]),
    edge(0, 1, 10020, [120, 30, 120.05, 30.002, 120.1, 30]),
    edge(1, 4, 10030, [120.1, 30, 120.15, 29.999, 120.2, 30]),
    edge(0, 2, 13200, [120, 30, 120.1, 30.075]),
    edge(2, 4, 13200, [120.1, 30.075, 120.2, 30]),
    edge(0, 3, 22000, [120, 30, 120.1, 29.83]),
    edge(3, 4, 22000, [120.1, 29.83, 120.2, 30])
  ];
  const found = await routes(5, edges, [0], [4]);
  assert.deepEqual(found.map(route => route.meters), [20000, 26400]);
  const back = await routes(5, edges, [4], [0]);
  assert.deepEqual(back.map(route => route.steps.map(step => step.to)), [[1, 0], [2, 0]]);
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

test('the national railway search surfaces the Jingha main line ahead of local variations', async () => {
  const data = JSON.parse(gunzipSync(await readFile(new URL('../public/rail-playground/network.json.gz', import.meta.url))));
  const from = data.stations.find(([name]) => name === '齐齐哈尔')[3];
  const to = data.stations.find(([name]) => name === '北京')[3];
  const found = await routes(data.vertices, data.edges, from, to);
  assert.equal(found[0].names[0], '京通线');
  assert.ok(found.slice(1, 4).some(route => route.names[0] === '京哈线'));
  assert.ok(found.length <= 24);
  assert.ok(found.every(route => route.meters <= found[0].meters * 2));
});
