import { projectPoint } from './geo.js';
import { escape as e } from './html.js';
import { mapLabelPlacer, mapLabelText } from './map-labels.js';

export const FLIGHT_WAYPOINT_ZOOM = 24;
const CELL_SIZE = 10;
const WORLD_CELLS = 1000 / CELL_SIZE;
const cell = coordinate => Math.floor(coordinate / CELL_SIZE);

export function indexFlightWaypoints(points) {
  const cells = new Map();
  for (const [name, lon, lat] of points) {
    const point = projectPoint([lon, lat]);
    const id = cell(point[0]) + ':' + cell(point[1]);
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push({ name, point });
  }
  return cells;
}

let loading;
export function loadFlightWaypointIndex() {
  loading ??= fetch('./flight-waypoints/points.json').then(response => {
    if (!response.ok) throw new Error('未能读取航点');
    return response.json();
  }).then(indexFlightWaypoints).catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

function visibleSegments(routes, [left, top, right, bottom], margin) {
  const segments = [];
  for (const route of routes) {
    for (const line of route.projectedSegments ?? [route.points]) {
      for (let i = 1; i < line.length; i++) {
        const [x1, y1] = line[i - 1], [x2, y2] = line[i];
        const x = x1 + route.offset, endX = x2 + route.offset;
        if (Math.max(x, endX) < left - margin || Math.min(x, endX) > right + margin ||
            Math.max(y1, y2) < top - margin || Math.min(y1, y2) > bottom + margin) continue;
        const dx = x2 - x1, dy = y2 - y1;
        const length = dx * dx + dy * dy;
        if (length) segments.push({ x, y: y1, dx, dy, length });
      }
    }
  }
  return segments;
}

function segmentDistanceSquared(x, y, segment) {
  const dx = x - segment.x, dy = y - segment.y;
  const along = Math.max(0, Math.min(1, (dx * segment.dx + dy * segment.dy) / segment.length));
  return (dx - along * segment.dx) ** 2 + (dy - along * segment.dy) ** 2;
}

export function flightWaypointMarkup(cells, routes, viewport, width, height, occupied) {
  if (!cells || !routes.length || viewport.zoom < FLIGHT_WAYPOINT_ZOOM) return '';
  const unit = 1000 / viewport.zoom / width;
  const [left, top, right, bottom] = [
    viewport.x - width * unit / 2, viewport.y - height * unit / 2,
    viewport.x + width * unit / 2, viewport.y + height * unit / 2
  ];
  const margin = Math.min(1.5, 44 * unit);
  const segments = visibleSegments(routes, [left, top, right, bottom], margin);
  if (!segments.length) return '';

  const candidates = [];
  for (let column = cell(left); column <= cell(right); column++) {
    const world = Math.floor(column / WORLD_CELLS);
    for (let row = cell(top); row <= cell(bottom); row++) {
      for (const { name, point: [baseX, y] } of cells.get((column - world * WORLD_CELLS) + ':' + row) || []) {
        const x = baseX + world * 1000;
        if (x < left || x > right || y < top || y > bottom) continue;
        let distance = Infinity;
        for (const segment of segments) distance = Math.min(distance, segmentDistanceSquared(x, y, segment));
        if (distance <= margin ** 2) candidates.push({ name, point: [x, y], distance });
      }
    }
  }

  const place = mapLabelPlacer(viewport, width, height, occupied);
  const limit = Math.min(18, Math.max(4, Math.floor(width / 72)));
  const selected = [];
  for (const row of candidates.sort((a, b) => a.distance - b.distance)) {
    const [x, y] = row.point;
    if (selected.some(point => Math.hypot(x - point.point[0], y - point.point[1]) < 24 * unit)) continue;
    const label = place(row, 11);
    if (!label) continue;
    selected.push({ ...row, label });
    if (selected.length >= limit) break;
  }
  return selected.map(row =>
    `<g class="map-waypoint" transform="translate(${row.point})"><title>${e(row.name)}</title><path d="M0,${-3.6 * unit}L${3.4 * unit},${2.6 * unit}H${-3.4 * unit}Z"/>${mapLabelText(row, unit)}</g>`
  ).join('');
}
