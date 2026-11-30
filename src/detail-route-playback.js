import { solarTerminator } from './solar-terminator.js';

const duration = 6000;
const daylightSteps = duration / 50;

export const routeDaylightMarkup = `<g class="route-daylight" aria-hidden="true">
  ${[0, -1000, 1000].map(offset => `<g transform="translate(${offset} 0)"><path data-route-night/><path data-route-terminator/></g>`).join('')}
</g>`;

function routeDaylightPainter(svg, { start, end }, center) {
  const layers = svg.querySelector('.route-daylight').children;
  let previous;
  return progress => {
    const step = Math.floor(progress * daylightSteps);
    if (step === previous) return;
    previous = step;
    const { night, boundary } = solarTerminator(start + (end - start) * step / daylightSteps, center);
    for (const { children: [nightPath, terminatorPath] } of layers) {
      nightPath.setAttribute('d', night);
      terminatorPath.setAttribute('d', boundary);
    }
  };
}

export function detailRoutePlayback(svg, { paint, finish, period, center = 0 }) {
  const view = svg.ownerDocument.defaultView;
  const paintDaylight = period && routeDaylightPainter(svg, period, center);
  let frame = 0, started;

  function draw(progress) {
    paintDaylight?.(progress);
    paint(progress);
  }
  function complete() {
    frame = 0;
    svg.removeAttribute('data-route-daylight');
    finish();
  }
  function tick(timestamp) {
    started ??= timestamp;
    const progress = Math.min(1, (timestamp - started) / duration);
    draw(progress);
    if (progress < 1) frame = view.requestAnimationFrame(tick);
    else complete();
  }
  function dispose() {
    if (frame) view.cancelAnimationFrame(frame);
    frame = 0;
  }
  function play(animated) {
    dispose();
    if (!animated) {
      draw(1);
      complete();
      return;
    }
    started = undefined;
    svg.toggleAttribute('data-route-daylight', Boolean(paintDaylight));
    draw(0);
    frame = view.requestAnimationFrame(tick);
  }
  return { play, dispose };
}
