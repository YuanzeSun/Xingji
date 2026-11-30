import { ROUTE_PLAYBACK_MS } from './detail-map-controls.js';
import { solarTerminator } from './solar-terminator.js';

const steps = ROUTE_PLAYBACK_MS / 50;

export const routeDaylightMarkup = `<g class="route-daylight" aria-hidden="true">
  ${[0, -1000, 1000].map(offset => `<g transform="translate(${offset} 0)"><path data-route-night/><path data-route-terminator/></g>`).join('')}
</g>`;

export function routeDaylightPainter(svg, { start, end }, center = 0) {
  const layers = svg.querySelector('.route-daylight').children;
  let previous;
  return progress => {
    const step = Math.floor(progress * steps);
    if (step === previous) return;
    previous = step;
    const { night, boundary } = solarTerminator(start + (end - start) * step / steps, center);
    for (const { children: [nightPath, terminatorPath] } of layers) {
      nightPath.setAttribute('d', night);
      terminatorPath.setAttribute('d', boundary);
    }
  };
}
