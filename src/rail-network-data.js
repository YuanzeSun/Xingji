import { gunzipSync, strFromU8 } from 'fflate';
import { isHighSpeedRailName } from './rail-details.js';

export async function loadRailNetwork({ fetcher = globalThis.fetch, signal } = {}) {
  const response = await fetcher.call(globalThis, './rail-playground/network.json.gz', { signal });
  if (!response.ok) throw new Error('铁路底图加载失败');
  return JSON.parse(strFromU8(gunzipSync(new Uint8Array(await response.arrayBuffer()))));
}

export function railNetworkJunctions({ edges }, vicinity) {
  const points = [], ways = [], junctions = new Map();
  const add = point => points.push(point) - 1;
  const junction = (id, point) => {
    if (!junctions.has(id)) junctions.set(id, add(point));
    return junctions.get(id);
  };
  for (const [from, to, , name, coordinates] of edges) {
    const line = [];
    for (let i = 0; i < coordinates.length; i += 2) line.push([coordinates[i], coordinates[i + 1]]);
    if (!line.some(vicinity)) continue;
    const path = line.map((point, i) => i === 0 ? junction(from, point) : i === line.length - 1 ? junction(to, point) : add(point));
    ways.push([name, Number(isHighSpeedRailName(name)), ...path]);
  }
  return [[], points, ways];
}
