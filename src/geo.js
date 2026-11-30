const EARTH_MEAN_RADIUS_KM = 6371.0088;
const radians = Math.PI / 180;
const normalizeLongitude = lon => ((lon + 180) % 360 + 360) % 360 - 180;
export const WORLD_COPIES = [-1000, 0, 1000];

export function longitudeCenter(longitudes) {
  if (!longitudes.length) return 105;
  const values = longitudes.map(lon => ((lon % 360) + 360) % 360).sort((a, b) => a - b);
  let gap = -1, start = values[0];
  for (let index = 0; index < values.length; index++) {
    const next = values[(index + 1) % values.length] + (index === values.length - 1 ? 360 : 0);
    const candidate = next - values[index];
    if (candidate > gap) { gap = candidate; start = next; }
  }
  return normalizeLongitude(start + (360 - gap) / 2);
}

export function unwrapLongitude(lon, center) {
  return center + normalizeLongitude(lon - center);
}

export function projectPoint([lon, lat], center = 0) {
  return [(unwrapLongitude(lon, center) + 180) / 360 * 1000, (90 - lat) / 360 * 1000];
}

export function distanceKm([fromLon, fromLat], [toLon, toLat]) {
  const arc = Math.sin((toLat - fromLat) * radians / 2) ** 2
    + Math.cos(fromLat * radians) * Math.cos(toLat * radians) * Math.sin((toLon - fromLon) * radians / 2) ** 2;
  return 2 * EARTH_MEAN_RADIUS_KM * Math.asin(Math.sqrt(Math.min(arc, 1)));
}

export function pathDistanceKm(segments) {
  let distance = 0;
  for (const line of segments) {
    for (let index = 1; index < line.length; index++) distance += distanceKm(line[index - 1], line[index]);
  }
  return distance;
}
