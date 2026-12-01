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

function distanceToSegment([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

// Pick published segments near and aligned with the displayed trajectories.
// A segment remains a reference even if the trajectory follows it closely.
export function nearbyAirwaySegments(airways, lines, center) {
  const tracks = lines.flatMap(line => {
    const stride = Math.max(1, Math.ceil(line.length / 100));
    const unwrapped = line.reduce((points, [lon, lat]) => {
      points.push([unwrapLongitude(lon, points.at(-1)?.[0] ?? center), lat]);
      return points;
    }, []);
    return unwrapped.filter((_, index) => index % stride === 0 || index === line.length - 1)
      .map((point, index, sampled) => index === 0 ? null : [sampled[index - 1], point]).filter(Boolean);
  });
  const candidates = [];
  for (const [name, a, b] of airways) {
    const start = [unwrapLongitude(a[0], center), a[1]], end = [unwrapLongitude(b[0], start[0]), b[1]];
    const centerPoint = start.map((value, index) => (value + end[index]) / 2);
    const cos = Math.cos(centerPoint[1] * Math.PI / 180);
    const scale = ([lon, lat]) => [lon * cos, lat];
    const [from, to, mid] = [start, end, centerPoint].map(scale);
    const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy);
    let nearest = Infinity;
    for (const [left, right] of tracks) {
      if (centerPoint[1] < Math.min(left[1], right[1]) - 1 || centerPoint[1] > Math.max(left[1], right[1]) + 1 ||
          centerPoint[0] < Math.min(left[0], right[0]) - 1 || centerPoint[0] > Math.max(left[0], right[0]) + 1) continue;
      const [s, t] = [left, right].map(scale);
      const tx = t[0] - s[0], ty = t[1] - s[1];
      if (Math.abs(dx * tx + dy * ty) < .55 * length * Math.hypot(tx, ty)) continue;
      nearest = Math.min(nearest, distanceToSegment(mid, s, t));
    }
    if (nearest <= .32) candidates.push({ name, from: projectPoint(start, center), to: projectPoint(end, start[0]), nearest });
  }
  return candidates.sort((a, b) => a.nearest - b.nearest).slice(0, 90);
}
