const SVG_NS = 'http://www.w3.org/2000/svg';
const CHUNK_SIZE = 96;
export const routePathPoint = ([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`;

export function progressiveRoutePath(layer, segments, visitPoint) {
  let total = 0;
  const paths = [];
  for (const segment of segments) for (let start = 0; start < segment.length - 1; start += CHUNK_SIZE) {
    // Only the chunk containing the moving end needs to be updated on each frame.
    const points = segment.slice(start, start + CHUNK_SIZE + 1);
    const coordinates = points.map(routePathPoint), distances = [];
    for (const [index, [x, y]] of points.entries()) {
      if (index) total += Math.hypot(x - points[index - 1][0], y - points[index - 1][1]);
      distances.push(total);
      visitPoint(coordinates[index], total);
    }
    if (total === distances[0]) continue;
    const path = layer.ownerDocument.createElementNS(SVG_NS, 'path');
    layer.append(path);
    paths.push({ path, points, coordinates, distances, end: total });
  }

  let cursor = 0, paintedDistance = -1;
  function paint(distance) {
    if (distance === paintedDistance) return;
    if (distance < paintedDistance) {
      for (const { path } of paths.slice(0, cursor + 1)) path.removeAttribute('d');
      cursor = 0;
    }
    paintedDistance = distance;
    while (cursor < paths.length && distance >= paths[cursor].end) {
      const { path, coordinates } = paths[cursor++];
      path.setAttribute('d', 'M' + coordinates.join('L'));
    }
    const active = paths[cursor];
    if (!active || distance <= active.distances[0]) return;
    const { path, points, coordinates, distances } = active;
    const next = distances.findIndex(value => value > distance);
    const previous = next - 1, fraction = (distance - distances[previous]) / (distances[next] - distances[previous]);
    const head = points[previous].map((value, axis) => value + (points[next][axis] - value) * fraction);
    path.setAttribute('d', 'M' + coordinates.slice(0, next).join('L') + 'L' + routePathPoint(head));
  }
  return { total, paint };
}
