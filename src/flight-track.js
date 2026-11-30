import { flightQuery } from './flight-query.js';
import { isFlightJourney } from './record-kind.js';
import { distanceKm, pathDistanceKm } from './geo.js';
import { AIRPORT_POINTS } from './data/airport-points.js';

export const FLIGHT_TRACK_SOURCE = 'https://cmcp.variflight.com/tools/#getFlightTrackLine';
const MAX_POINTS = 12000;

export function flightTrackRequest(record) {
  if (!isFlightJourney(record)) throw new Error('这张机票无法查询航迹');
  const { fnum, date, dep, arr } = flightQuery(record);
  if (!dep || !arr) throw new Error('请先补全出发和到达机场');
  return [fnum, dep, arr, date, '0'].join('_');
}

const coordinate = value => typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
function readPoint(point) {
  const longitude = coordinate(Array.isArray(point) ? point[0] : point?.longitude ?? point?.lng ?? point?.lon);
  const latitude = coordinate(Array.isArray(point) ? point[1] : point?.latitude ?? point?.lat);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return null;
  return [longitude, latitude].map(value => Math.round(value * 100000) / 100000 || 0);
}

function normalizeSegments(lines) {
  if (!Array.isArray(lines)) return null;
  let count = 0;
  const segments = [];
  for (const line of lines) {
    if (!Array.isArray(line) || (count += line.length) > MAX_POINTS) return null;
    const segment = [];
    for (const value of line) {
      const point = readPoint(value);
      if (!point) return null;
      const previous = segment.at(-1);
      if (!previous || point[0] !== previous[0] || point[1] !== previous[1]) segment.push(point);
    }
    if (segment.length >= 2) segments.push(segment);
  }
  return segments;
}

export function normalizeFlightTrack(record, value) {
  if (!value || typeof value.queriedAt !== 'string' || !Number.isFinite(Date.parse(value.queriedAt))) return undefined;
  try {
    if (value.flightStr !== flightTrackRequest(record)) return undefined;
  } catch { return undefined; }
  const segments = normalizeSegments(value.segments);
  if (!segments?.length || flightTrackHasOnlyEndpoints({ segments })) return;
  return { flightStr: value.flightStr, queriedAt: new Date(value.queriedAt).toISOString(), segments };
}

export function flightTrackDistanceKm(track) {
  return track ? pathDistanceKm(track.segments) : 0;
}

export function flightTrackHasOnlyEndpoints(track) {
  return track?.segments?.length === 1 && track.segments[0]?.length === 2;
}

export function flightTrackInDirection(track) {
  const { segments } = track;
  const [, origin, destination] = track.flightStr.split('_');
  const from = AIRPORT_POINTS[origin], to = AIRPORT_POINTS[destination];
  if (!from || !to || origin === destination || !segments.length) return segments;
  const first = segments[0][0], last = segments.at(-1).at(-1);
  return distanceKm(from, first) + distanceKm(to, last) <= distanceKm(from, last) + distanceKm(to, first)
    ? segments : segments.toReversed().map(line => line.toReversed());
}

function providerCoordinates(row, flightStr) {
  const [fnum, dep, arr, date, kind] = flightStr.split('_');
  if (row.fnum !== fnum || row.dep !== dep || row.arr !== arr || ![date, date + '_' + kind].includes(row.date)) return null;
  if (!row.coordinates.trim()) return [];
  const points = row.coordinates.trim().replace(/;$/, '').split(';');
  if (points.length > MAX_POINTS) return null;
  const line = [];
  for (const point of points) {
    const fields = point.split(',');
    if (fields.length !== 2) return null;
    line.push([fields[1], fields[0]]);
  }
  return [line];
}

function structuredTrack(value, flightStr, requireKey, depth = 0) {
  if (value == null || depth > 8) return null;
  const nested = (item, matched = false) => structuredTrack(item, flightStr, requireKey && !matched, depth + 1);
  if (typeof value === 'string') {
    try { return nested(JSON.parse(value)); } catch { return null; }
  }
  if (Array.isArray(value)) {
    if (!value.length) return [];
    if (value.some(item => readPoint(item))) return requireKey ? null : [value];
    const lines = value.map(item => nested(item)).filter(Boolean);
    return lines.length ? lines.flat() : null;
  }
  if (typeof value !== 'object' || (value.flightStr && value.flightStr !== flightStr)) return null;
  if (value.flightStr === flightStr) requireKey = false;
  if (typeof value.coordinates === 'string' && Object.hasOwn(value, 'fnum')) return providerCoordinates(value, flightStr);
  if (value.type === 'LineString') return requireKey ? null : [value.coordinates];
  if (value.type === 'MultiLineString') return requireKey ? null : value.coordinates;
  if (value.type === 'FeatureCollection') return nested(value.features);
  for (const field of [flightStr, 'geometry', 'segments', 'trackLine', 'trackLines', 'tracks', 'track', 'coordinates', 'points', 'items', 'data']) {
    if (Object.hasOwn(value, field)) return nested(value[field], field === flightStr);
  }
  return null;
}

export function readFlightTrack(result, flightStr, queriedAt = new Date().toISOString(), { requireKey = false } = {}) {
  const content = Array.isArray(result?.content) ? result.content.map(part => part?.type === 'text' ? part.text : part?.resource?.text).filter(Boolean) : null;
  const lines = structuredTrack(result?.structuredContent, flightStr, requireKey) ?? structuredTrack(content?.length ? content : null, flightStr, requireKey);
  if (!lines) throw new Error('飞常准返回了无法识别的航迹数据');
  const segments = normalizeSegments(lines);
  if (!segments) throw new Error('飞常准返回的航迹没有可绘制的坐标');
  if (!segments.length) return;
  return { flightStr, queriedAt, segments };
}

export function readStopoverFlightTrack(result, flightStr, legKeys) {
  const queriedAt = new Date().toISOString();
  const legs = legKeys.map(key => readFlightTrack(result, key, queriedAt, { requireKey: true }));
  if (legs.some(leg => !leg || flightTrackHasOnlyEndpoints(leg))) return;
  const segments = legs.flatMap(flightTrackInDirection);
  if (!segments.length || segments.reduce((count, line) => count + line.length, 0) > MAX_POINTS) return;
  return { flightStr, queriedAt, segments };
}
