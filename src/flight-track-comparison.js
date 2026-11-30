import { bindDetailMapControls, detailMapControls } from './detail-map-controls.js';
import { escape as e } from './html.js';
import { journeyNetwork, networkGeometry } from './journey-map-model.js';
import { createMapBasemap } from './map-basemap.js';
import { WORLD_COPIES } from './geo.js';
import { LAND_PATH, COUNTRY_PATH, PROVINCE_PATH } from './data/map-reference.js';

const colors = ['#5bdfed', '#ffbb64', '#d1a6ff', '#78e8ad', '#ffa5a8', '#b9db6c', '#8dbdff', '#f7e07b'];
let sequence = 0;

export function mountFlightTrackComparison(dialog, records) {
  const panel = dialog.querySelector('[data-flight-track-comparison]');
  const { routes, nodes, bounds } = networkGeometry(journeyNetwork(records, { type: 'flight', flightTracks: true }));
  const byTicket = new Map(routes.map(route => [route.records[0].id, route]));
  const tracks = records.filter(record => byTicket.has(record.id)).map((record, index) => ({
    record, path: byTicket.get(record.id).path, color: colors[index % colors.length]
  }));
  const prefix = `route-comparison-${++sequence}`;
  panel.innerHTML = `<header class="flight-comparison-heading"><h3>真实航迹</h3>
    <button type="button" class="button secondary small" data-compare-track="" aria-pressed="true">全部航迹</button>
  </header>
  <div class="rail-route-frame flight-comparison-frame"><canvas aria-hidden="true"></canvas>
    <svg tabindex="0" role="group" aria-label="同航线的真实航迹，可拖动或缩放"></svg>${detailMapControls('航迹')}</div>`;
  const frame = panel.querySelector('.flight-comparison-frame'), svg = frame.querySelector('svg');
  const basemap = createMapBasemap(frame.querySelector('canvas'), dialog.ownerDocument.defaultView);
  const wrapped = id => WORLD_COPIES.map(offset => `<use href="#${id}" x="${offset}"/>`).join('');
  const background = basemap ? '' : `<g id="${prefix}-land" class="rail-base"><path class="rail-land" d="${LAND_PATH}"/>
    <path class="rail-countries" d="${COUNTRY_PATH}"/><path class="rail-provinces" d="${PROVINCE_PATH}"/></g>`;
  svg.innerHTML = `<defs>${background}${tracks.map(({ path }, index) =>
    `<path id="${prefix}-${index}" d="${path}" vector-effect="non-scaling-stroke"/>`).join('')}</defs>
    ${basemap ? '' : wrapped(prefix + '-land')}
    <g class="flight-comparison-lines" aria-hidden="true">${tracks.map(({ record, color }, index) =>
    `<g data-comparison-path="${e(record.id)}" style="--track-color:${color}">${wrapped(prefix + '-' + index)}</g>`).join('')}</g>
    <g class="flight-comparison-airports" aria-hidden="true"></g>`;
  const lineLayer = svg.querySelector('.flight-comparison-lines');
  const airports = svg.querySelector('.flight-comparison-airports');
  const paths = [...lineLayer.children], buttons = [...dialog.querySelectorAll('[data-compare-track]')];
  const colorByTicket = new Map(tracks.map(({ record, color }) => [record.id, color]));
  for (const button of buttons) {
    const color = colorByTicket.get(button.dataset.compareTrack);
    if (color) button.style.setProperty('--track-color', color);
    button.disabled = false;
  }
  const select = event => {
    const button = event.target.closest('[data-compare-track]');
    if (!button || button.disabled) return;
    const id = button.dataset.compareTrack;
    for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
    for (const path of paths) {
      const active = id === path.dataset.comparisonPath;
      path.classList.toggle('selected', active);
      path.classList.toggle('dimmed', Boolean(id) && !active);
      if (active) lineLayer.append(path);
    }
  };
  dialog.addEventListener('click', select);
  const unbind = bindDetailMapControls(frame, {
    fitViewport(width, height) {
      const [left, top, right, bottom] = bounds;
      const viewWidth = Math.max((right - left) / .8, (bottom - top) * width / height / .7, 1);
      return { x: (left + right) / 2, y: (top + bottom) / 2, zoom: 1000 / viewWidth };
    },
    draw(viewport, width, height, interactive) {
      const unit = 1000 / viewport.zoom / width;
      const { x, y } = viewport;
      svg.setAttribute('viewBox', `${x - width * unit / 2} ${y - height * unit / 2} ${width * unit} ${height * unit}`);
      basemap?.draw(viewport, width, height, interactive);
      airports.innerHTML = nodes.flatMap(({ point: [px, py], code }) => WORLD_COPIES.map(offset => {
        const cx = px + offset, anchor = cx <= x ? 'start' : 'end';
        return `<g><circle cx="${cx}" cy="${py}" r="${3 * unit}"/><text x="${cx}" y="${py - 8 * unit}"
          text-anchor="${anchor}" font-size="${12 * unit}" stroke-width="${3 * unit}">${e(code)}</text></g>`;
      })).join('');
    }
  });
  return () => { dialog.removeEventListener('click', select); unbind(); };
}
