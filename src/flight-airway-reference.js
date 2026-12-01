import { projectPoint, unwrapLongitude } from './geo.js';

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

function sampleTrackSegments(lines, center) {
  const segments = [];
  for (const line of lines) {
    const stride = Math.max(1, Math.ceil(line.length / 100));
    let longitude = center, previous;
    for (const [index, [lon, lat]] of line.entries()) {
      longitude = unwrapLongitude(lon, longitude);
      if (index % stride && index !== line.length - 1) continue;
      if (previous) {
        const [x, y] = previous;
        segments.push({ x, y, lon: longitude, lat,
          west: Math.min(x, longitude) - 1, east: Math.max(x, longitude) + 1,
          south: Math.min(y, lat) - 1, north: Math.max(y, lat) + 1 });
      }
      previous = [longitude, lat];
    }
  }
  return segments;
}

// Pick published segments near and aligned with the displayed trajectories.
// A segment remains a reference even if the trajectory follows it closely.
export function nearbyAirwaySegments(airways, lines, center) {
  const tracks = sampleTrackSegments(lines, center);
  const candidates = [];
  for (const [name, a, b] of airways) {
    const start = [unwrapLongitude(a[0], center), a[1]], end = [unwrapLongitude(b[0], start[0]), b[1]];
    const midLon = (start[0] + end[0]) / 2, midLat = (start[1] + end[1]) / 2;
    const cos = Math.cos(midLat * Math.PI / 180);
    const dx = end[0] * cos - start[0] * cos, dy = end[1] - start[1];
    const length = Math.hypot(dx, dy);
    let nearest = Infinity;
    for (const { x, y, lon, lat, west, east, south, north } of tracks) {
      if (midLat < south || midLat > north || midLon < west || midLon > east) continue;
      const tx = lon * cos - x * cos, ty = lat - y;
      if (Math.abs(dx * tx + dy * ty) < .55 * length * Math.hypot(tx, ty)) continue;
      const offsetX = midLon * cos - x * cos, offsetY = midLat - y;
      const t = Math.max(0, Math.min(1, (offsetX * tx + offsetY * ty) / (tx * tx + ty * ty || 1)));
      nearest = Math.min(nearest, Math.hypot(offsetX - t * tx, offsetY - t * ty));
    }
    if (nearest <= .32) candidates.push({ name, from: projectPoint(start, center), to: projectPoint(end, start[0]), nearest });
  }
  return candidates.sort((a, b) => a.nearest - b.nearest).slice(0, 90);
}
