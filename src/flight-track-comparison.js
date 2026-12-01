import { bindDetailMapControls, detailMapControls } from './detail-map-controls.js';
import { escape as e } from './html.js';
import { journeyNetwork, mapPoint, networkGeometry } from './journey-map-model.js';
import { createMapBasemap } from './map-basemap.js';
import { WORLD_COPIES } from './geo.js';
import { AIRWAY_SOURCE, loadAirwayReference, nearbyAirwaySegments } from './flight-airway-reference.js';
import { LAND_PATH, COUNTRY_PATH, PROVINCE_PATH } from './data/map-reference.js';

const colors = ['#5bdfed', '#ffbb64', '#d1a6ff', '#78e8ad', '#ffa5a8', '#b9db6c', '#8dbdff', '#f7e07b'];
let sequence = 0;

export function mountFlightTrackComparison(dialog, records) {
  const panel = dialog.querySelector('[data-flight-track-comparison]');
  const network = journeyNetwork(records, { type: 'flight', flightTracks: true });
  const endpoints = ['origin', 'destination'].map(side => mapPoint(records[0], side)).filter(Boolean);
  const { routes, nodes, bounds, center } = networkGeometry(network.routes.length ? network : { routes: [], nodes: endpoints });
  const byTicket = new Map(routes.map(route => [route.records[0].id, route]));
  const tracks = records.filter(record => byTicket.has(record.id)).map((record, index) => ({
    record, path: byTicket.get(record.id).path, segments: byTicket.get(record.id).track, color: colors[index % colors.length]
  }));
  const prefix = `route-comparison-${++sequence}`;
  panel.innerHTML = `<header class="flight-comparison-heading"><h3>航路与航迹</h3>
    ${tracks.length ? '<button type="button" class="button secondary small" data-compare-track="" aria-pressed="true">全部航迹</button>' : ''}
  </header>
  <div class="rail-route-frame flight-comparison-frame"><canvas aria-hidden="true"></canvas>
    <svg tabindex="0" role="group" aria-label="参考航路和实际航迹，可拖动或缩放"></svg>${detailMapControls('航迹')}</div>
  <div class="flight-comparison-legend"><a href="${AIRWAY_SOURCE}" target="_blank" rel="noopener noreferrer" class="comparison-airway">中国 eAIP 参考航路</a>
    <span class="comparison-actual">${tracks.length ? '实际航迹' : '暂无实际航迹'}</span><span data-airway-status role="status">正在加载航路…</span></div>`;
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
    <g class="flight-reference-airways"></g><g class="flight-comparison-airports" aria-hidden="true"></g>`;
  const lineLayer = svg.querySelector('.flight-comparison-lines');
  const airwayLayer = svg.querySelector('.flight-reference-airways');
  const airwayStatus = panel.querySelector('[data-airway-status]');
  const airports = svg.querySelector('.flight-comparison-airports');
  const paths = [...lineLayer.children], buttons = [...dialog.querySelectorAll('[data-compare-track]')];
  const colorByTicket = new Map(tracks.map(({ record, color }) => [record.id, color]));
  for (const button of buttons) {
    const color = colorByTicket.get(button.dataset.compareTrack);
    if (color) button.style.setProperty('--track-color', color);
    button.disabled = false;
  }
  let reference, selected = '', disposed = false;
  const drawReference = () => {
    if (!reference) return;
    const active = selected ? tracks.filter(({ record }) => record.id === selected) : tracks;
    const lines = active.length ? active.flatMap(({ segments }) => segments) : [endpoints.map(point => point.coordinates)];
    const segments = nearbyAirwaySegments(reference, lines, center);
    airwayLayer.innerHTML = segments.flatMap(({ name, from, to }) => WORLD_COPIES.map(offset =>
      `<path transform="translate(${offset},0)" d="M${from}L${to}" vector-effect="non-scaling-stroke"><title>${e(name)}</title></path>`)).join('');
    airwayStatus.textContent = segments.length ? '' : '附近无已收录航路';
  };
  loadAirwayReference().then(value => {
    if (disposed) return;
    reference = value;
    drawReference();
  }).catch(() => { if (!disposed) airwayStatus.textContent = '参考航路未能加载'; });
  const select = event => {
    const button = event.target.closest('[data-compare-track]');
    if (!button || button.disabled) return;
    const id = selected = button.dataset.compareTrack;
    for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
    for (const path of paths) {
      const active = id === path.dataset.comparisonPath;
      path.classList.toggle('selected', active);
      path.classList.toggle('dimmed', Boolean(id) && !active);
      if (active) lineLayer.append(path);
    }
    drawReference();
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
  return () => { disposed = true; dialog.removeEventListener('click', select); unbind(); };
}
