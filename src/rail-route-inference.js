import { candidateRailLines, loadRailGeometries, railLineCatalog, railStationCatalog } from './rail-line-names.js';
import { railJourneyMatches, railJourneyRange } from './rail-journey.js';
import { railGcj02Point } from './rail-projection.js';
import { isRailCoordinate, normalizeRailRoute, railStationKey, RAIL_TIMETABLE_ROUTE } from './rail-route-snapshot.js';
import { railRoutingGraph, routeTimetable } from './rail-routing-graph.js';
import { isHighSpeedRailName, prefersHighSpeedTrack } from './rail-details.js';
import { loadRailNetwork, railNetworkJunctions } from './rail-network-data.js';

async function fetchJunctions(point, { fetcher, signal }) {
  const [lon, lat] = point;
  const url = new URL('https://api.openstreetmap.org/api/0.6/map');
  url.searchParams.set('bbox', [lon - .033, lat - .019, lon + .033, lat + .019].map(value => value.toFixed(4)).join(','));
  const timeout = AbortSignal.timeout(9000);
  const response = await fetcher.call(globalThis, url.href, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, credentials: 'omit', referrerPolicy: 'no-referrer'
  });
  if (!response.ok) return;
  const text = await response.text();
  if (text.length > 15000000) return;
  const xml = new DOMParser().parseFromString(text, 'text/xml');
  const tagsOf = element => Object.fromEntries([...element.children].filter(tag => tag.tagName === 'tag')
    .map(tag => [tag.getAttribute('k'), tag.getAttribute('v')]));
  const nodeById = new Map(), stations = [], points = [], routes = [];
  for (const node of xml.querySelectorAll('osm > node')) {
    const point = [+node.getAttribute('lon'), +node.getAttribute('lat')];
    if (!isRailCoordinate(point)) continue;
    nodeById.set(node.getAttribute('id'), points.length);
    points.push(point);
    if (!node.children.length) continue;
    const tags = tagsOf(node), name = railStationKey(tags['name:zh'] || tags.name);
    if (name && /^(station|halt)$/.test(tags.railway) && tags.station !== 'subway') stations.push([name, ...point]);
  }
  for (const way of xml.querySelectorAll('osm > way')) {
    const tags = tagsOf(way);
    if (tags.railway !== 'rail' || /^(spur|yard|siding)$/.test(tags.service) || /^(industrial|military|tourism|test)$/.test(tags.usage)) continue;
    const path = [...way.children].filter(child => child.tagName === 'nd').map(node => nodeById.get(node.getAttribute('ref')));
    if (path.length < 2 || path.some(index => index === undefined)) continue;
    const name = tags['name:zh'] || tags.name || '';
    const high = tags.highspeed === 'yes' || isHighSpeedRailName(name) || Number(tags.maxspeed) >= 200;
    routes.push([name, Number(high), ...path]);
  }
  return [stations, points, routes];
}

function calculateRoute(stops, high, signal, { stationCatalog, lines = [], junctions = [], network }) {
  const points = new Map(), requested = new Set(stops.map(stop => railStationKey(stop.station)));
  const add = (name, point) => {
    if (!requested.has(name) || !isRailCoordinate(point)) return;
    if (!points.has(name)) points.set(name, []);
    points.get(name).push(point);
  };
  for (const feature of stationCatalog?.features || []) add(railStationKey(feature.properties?.name), feature.geometry?.coordinates);
  for (const [stations] of junctions) for (const [name, lon, lat] of stations) add(name, [lon, lat]);
  for (const [name, lon, lat] of network?.stations || []) add(railStationKey(name), [lon, lat]);
  const anchors = [...points.values()].flat();
  if (!anchors.length) return { failed: [...requested], reason: '未定位车站', points };
  const [lon, lat] = [0, 1].map(axis => anchors.map(point => point[axis]));
  const [west, east, south, north] = [Math.min(...lon) - .85, Math.max(...lon) + .85, Math.min(...lat) - .85, Math.max(...lat) + .85];
  const vicinity = ([x, y]) => x >= west && x <= east && y >= south && y <= north;
  const graph = railRoutingGraph(lines, network ? [railNetworkJunctions(network, vicinity)] : junctions, vicinity);
  return { ...routeTimetable(graph, stops, points, high, { findAlternatives: true, signal }), points };
}

function inferredGeometry(legs, stops) {
  const lineLabels = [];
  const segments = legs.map(({ points, edges }) => {
    let from = 0;
    while (from < edges.length && lineLabels.length < 400) {
      const name = edges[from].name;
      let end = from + 1, length = edges[from].length;
      while (end < edges.length && edges[end].name === name) length += edges[end++].length;
      if (name && length >= 3) lineLabels.push({ name, coordinates: railGcj02Point(points[Math.floor((from + end) / 2)]), distanceKm: length });
      from = end;
    }
    return points.map(railGcj02Point).filter(([lon, lat], i, all) =>
      !i || lon !== all[i - 1][0] || lat !== all[i - 1][1]);
  });
  return {
    segments, lineLabels, stops: stops.map(({ station }, i) => ({
      name: station, coordinates: i ? segments[i - 1].at(-1) : segments[0][0]
    }))
  };
}

async function inferFromCatalog(stops, high, options) {
  const { fetcher, signal } = options;
  const [catalog, stationCatalog, local] = await Promise.all([
    railLineCatalog(options), railStationCatalog(options),
    fetcher.call(globalThis, './rail-routing/junctions.json', { signal }).then(response => {
      if (!response.ok) throw new Error('铁路网资料未能加载');
      return response.json();
    })
  ]);
  const candidates = candidateRailLines({ stops: stops.map(stop => ({ name: stop.station })) }, catalog, 25);
  const lines = await loadRailGeometries(candidates, options);
  if (!lines.length) throw new Error('未取得铁路线坐标');
  const junctions = [local];
  const graphData = { stationCatalog, lines, junctions };
  const result = calculateRoute(stops, high, signal, graphData);
  if (!result.legs && typeof DOMParser === 'function') {
    // Fetch small areas around the missing transfer instead of downloading a national rail graph.
    const positions = result.failed.flatMap(name => (result.points.get(name) || []).slice(-1));
    const tiles = (await Promise.all(positions.map(point => fetchJunctions(point, options).catch(() => null)))).filter(Boolean);
    if (tiles.length) {
      junctions.push(...tiles);
      return calculateRoute(stops, high, signal, graphData);
    }
  }
  return result;
}

export async function inferRailRoute(record, { fetcher = globalThis.fetch, signal } = {}) {
  if (!railJourneyMatches(record) || record.railRoute) throw new Error('需要时刻表且当前没有线路图');
  const { stops } = railJourneyRange(record.railJourney);
  if (stops.length < 2) throw new Error('时刻表缺少乘坐区间');
  const options = { fetcher, signal };
  const high = prefersHighSpeedTrack(record.service, record.railModel);
  let result = await inferFromCatalog(stops, high, options).catch(error => ({ error }));
  signal?.throwIfAborted();
  if (!result.legs) {
    const network = await loadRailNetwork(options).catch(() => null);
    signal?.throwIfAborted();
    if (network) {
      const fallback = calculateRoute(stops, high, signal, { network });
      if (fallback.legs || result.error) result = fallback;
    }
  }
  signal?.throwIfAborted();
  if (result.error) throw result.error;
  if (!result.legs) throw new Error(`${result.failed.join(' → ')} · ${result.reason}`);
  const { origin, destination } = record.railJourney.query;
  const queriedAt = new Date().toISOString();
  const timetableKm = (stops.at(-1).distanceKm ?? NaN) - (stops[0].distanceKm ?? NaN);
  return [result, ...result.alternatives].map(({ legs, mileageComparisons, lengthKm }) => ({
    route: normalizeRailRoute({ service: record.service, origin, destination, ...inferredGeometry(legs, stops), source: RAIL_TIMETABLE_ROUTE, queriedAt }),
    mileageComparisons, lengthKm, totalDeviationKm: timetableKm > 0 ? lengthKm - timetableKm : null
  }));
}
