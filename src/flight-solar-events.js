import { distanceKm, pathDistanceKm } from './geo-distance.js';
import { flightTrackInDirection } from './flight-track.js';
import { unwrapLongitude } from './journey-map-model.js';
import { solarHorizon } from './solar-terminator.js';

const sampleInterval = 5 * 60_000;

export function flightSolarEvents(track, departure, arrival) {
  if (!track || !(arrival > departure)) return [];
  const segments = flightTrackInDirection(track);
  const distance = pathDistanceKm(segments);
  if (!(distance > 0)) return [];
  // Track lines only contain positions. Distribute actual elapsed time by distance,
  // and never test an invented edge between separate segments for a crossing.
  const msPerKm = (arrival - departure) / distance;
  const events = [];
  let traveled = 0;
  for (const line of segments) {
    let daylight = solarHorizon(line[0], departure + traveled * msPerKm) >= 0;
    for (let index = 1; index < line.length; index++) {
      const from = line[index - 1], to = line[index];
      const length = distanceKm(from, to);
      if (!length) continue;
      const start = departure + traveled * msPerKm, duration = length * msPerKm;
      const longitude = unwrapLongitude(to[0], from[0]);
      const isDaylight = fraction => solarHorizon([
        from[0] + (longitude - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction
      ], start + duration * fraction) >= 0;
      const samples = Math.max(1, Math.ceil(duration / sampleInterval));
      for (let sample = 1; sample <= samples; sample++) {
        const fraction = sample / samples;
        const next = isDaylight(fraction);
        if (next !== daylight) {
          let low = (sample - 1) / samples, high = fraction;
          while ((high - low) * duration > 1000) {
            const middle = (low + high) / 2;
            if (isDaylight(middle) === daylight) low = middle;
            else high = middle;
          }
          events.push({ instant: start + duration * (low + high) / 2, kind: next ? 'sunrise' : 'sunset' });
        }
        daylight = next;
      }
      traveled += length;
    }
  }
  return events;
}
