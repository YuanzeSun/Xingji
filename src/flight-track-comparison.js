import { bindDetailMapControls, detailMapControls } from './detail-map-controls.js';
import { escape as e } from './html.js';
import { journeyNetwork, mapPoint, networkGeometry } from './journey-map-model.js';
import { createMapBasemap } from './map-basemap.js';
import { WORLD_COPIES } from './geo.js';
import { AIRWAY_SOURCE, airwayPathsMarkup, loadAirwayReference, matchingAirwayPaths } from './flight-airway-reference.js';
import { LAND_PATH, COUNTRY_PATH, PROVINCE_PATH } from './data/map-reference.js';
import { bindFlightAirspace, flightAirspaceControls } from './flight-airspace.js';

const colors = ['#5bdfed', '#ffbb64', '#d1a6ff', '#78e8ad', '#ffa5a8', '#b9db6c', '#8dbdff', '#f7e07b'];
let sequence = 0;

export function mountFlightTrackComparison(dialog, records) {
  const panel = dialog.querySelector('[data-flight-track-comparison]');
  const network = journeyNetwork(records, { type: 'flight', flightTracks: true });
  const endpoints = ['origin', 'destination'].map(side => mapPoint(records[0], side)).filter(Boolean);
  const { routes, nodes, bounds, center } = networkGeometry(network.routes.length ? network : { routes: [], nodes: endpoints });
  const routesByTicket = new Map(routes.map(route => [route.records[0].id, route]));
  const trackByTicket = new Map();
  for (const { id } of records) {
    const route = routesByTicket.get(id);
    if (route) trackByTicket.set(id, { id, path: route.path, segments: route.track, color: colors[trackByTicket.size % colors.length] });
  }
  const tracks = [...trackByTicket.values()];
  const allTracks = tracks.length ? tracks.flatMap(track => track.segments) : [endpoints.map(point => point.coordinates)];
  const prefix = `route-comparison-${++sequence}`;
  panel.innerHTML = `<header class="flight-comparison-heading"><h3>航路与航迹</h3>
    <div class="flight-comparison-layers" role="group" aria-label="显示图层">
      <label><input type="checkbox" data-show-tracks ${tracks.length ? 'checked' : 'disabled'} />航迹</label>
      <label><input type="checkbox" data-show-airways ${tracks.length ? '' : 'checked disabled'} />参考航路</label>
    </div>${flightAirspaceControls}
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
    <g class="flight-comparison-lines" aria-hidden="true">${tracks.map(({ id, color }, index) =>
    `<g data-comparison-path="${e(id)}" style="--track-color:${color}">${wrapped(prefix + '-' + index)}</g>`).join('')}</g>
    <g class="flight-reference-airways"></g><g class="flight-comparison-airports" aria-hidden="true"></g>`;
  const lineLayer = svg.querySelector('.flight-comparison-lines');
  const airspace = bindFlightAirspace(panel.querySelector('[data-flight-airspace-control]'), lineLayer);
  const airwayLayer = svg.querySelector('.flight-reference-airways');
  const layerControls = panel.querySelector('.flight-comparison-layers');
  const showTracks = layerControls.querySelector('[data-show-tracks]');
  const showAirways = layerControls.querySelector('[data-show-airways]');
  const trackLegend = panel.querySelector('.comparison-actual');
  const airwayLegend = panel.querySelector('.comparison-airway');
  const airwayStatus = panel.querySelector('[data-airway-status]');
  const airports = svg.querySelector('.flight-comparison-airports');
  const paths = [...lineLayer.children], buttons = [...dialog.querySelectorAll('[data-compare-track]')];
  for (const button of buttons) {
    const track = trackByTicket.get(button.dataset.compareTrack);
    if (!track) continue;
    button.style.setProperty('--track-color', track.color);
    button.disabled = false;
  }
  let reference, selected = '', disposed = false;
  const drawReference = () => {
    if (!showAirways.checked || !reference) return;
    const lines = trackByTicket.get(selected)?.segments ?? allTracks;
    const paths = matchingAirwayPaths(reference, lines, center);
    airwayLayer.innerHTML = airwayPathsMarkup(paths, WORLD_COPIES);
    airwayStatus.textContent = paths.length ? '' : '未匹配到参考航路';
  };
  const updateLayers = () => {
    lineLayer.style.display = showTracks.checked ? '' : 'none';
    airwayLayer.style.display = showAirways.checked ? '' : 'none';
    trackLegend.hidden = tracks.length > 0 && !showTracks.checked;
    airwayLegend.hidden = airwayStatus.hidden = !showAirways.checked;
    drawReference();
  };
  const changeLayers = event => {
    if (!showTracks.checked && !showAirways.checked) {
      const otherLayer = event.target === showTracks ? showAirways : showTracks;
      otherLayer.checked = true;
    }
    updateLayers();
  };
  layerControls.addEventListener('change', changeLayers);
  updateLayers();
  loadAirwayReference().then(value => {
    if (disposed) return;
    reference = value;
    drawReference();
  }).catch(() => { if (!disposed) airwayStatus.textContent = '参考航路未能加载'; });
  const select = event => {
    const button = event.target.closest('[data-compare-track]');
    if (!button || button.disabled) return;
    const id = selected = selected === button.dataset.compareTrack ? '' : button.dataset.compareTrack;
    for (const option of buttons) option.setAttribute('aria-pressed', String(option.dataset.compareTrack === id));
    for (const path of paths) {
      const active = id === path.dataset.comparisonPath;
      path.classList.toggle('selected', active);
      path.classList.toggle('dimmed', Boolean(id) && !active);
      if (active) lineLayer.append(path);
    }
    showTracks.checked = true;
    updateLayers();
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
      airspace.draw(viewport, width, height, [[width - 64, 8, width - 8, 144]]);
      airports.innerHTML = nodes.flatMap(({ point: [px, py], code }) => WORLD_COPIES.map(offset => {
        const cx = px + offset, anchor = cx <= x ? 'start' : 'end';
        return `<g><circle cx="${cx}" cy="${py}" r="${3 * unit}"/><text x="${cx}" y="${py - 8 * unit}"
          text-anchor="${anchor}" font-size="${12 * unit}" stroke-width="${3 * unit}">${e(code)}</text></g>`;
      })).join('');
    }
  });
  return () => {
    disposed = true;
    layerControls.removeEventListener('change', changeLayers);
    dialog.removeEventListener('click', select);
    airspace.dispose();
    unbind();
  };
}
