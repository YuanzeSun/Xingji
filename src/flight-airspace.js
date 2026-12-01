import { AIRWAY_SOURCE } from './flight-airway-reference.js';
import { projectPoint, WORLD_COPIES } from './geo.js';
import { escape as e } from './html.js';
import { mapLabelPlacer, mapLabelText } from './map-labels.js';

const types = ['sector', 'cta', 'fir'];
const sectorZoom = 18;
const sectorLabelZoom = 38;

export const flightAirspaceControls = `<details class="flight-airspace-control" data-flight-airspace-control>
  <summary>空域</summary><div class="flight-airspace-menu"><label><input type="checkbox" data-airspace="fir"/><span class="airspace-key fir"></span>飞行情报区</label>
  <label><input type="checkbox" data-airspace="cta"/><span class="airspace-key cta"></span>区域管制区</label>
  <a href="${AIRWAY_SOURCE}" target="_blank" rel="noopener noreferrer">中国 eAIP</a><small data-airspace-status role="status"></small></div></details>`;

function indexAirspace(data) {
  return Object.fromEntries(types.map(type => {
    const segments = new Map();
    const labels = data[type].map(([name, title, code, position, paths]) => {
      for (const line of paths) {
        const points = line.map(point => projectPoint(point)).map(point => point.map(value => value.toFixed(5)).join(','));
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1], b = points[i];
          if (a === b) continue;
          const key = a < b ? a + ' ' + b : b + ' ' + a;
          if (!segments.has(key)) segments.set(key, `M${a}L${b}`);
        }
      }
      return { name, title, code, point: projectPoint(position) };
    });
    return [type, { labels, path: [...segments.values()].join('') }];
  }));
}

let loading;
function loadAirspace() {
  loading ??= fetch('./flight-waypoints/airspace.json').then(response => {
    if (!response.ok) throw new Error('Airspace data is unavailable');
    return response.json();
  }).then(indexAirspace).catch(error => { loading = undefined; throw error; });
  return loading;
}

export function bindFlightAirspace(controls, before, selection = {}) {
  before.insertAdjacentHTML('beforebegin', '<g class="flight-airspace-layer"><g class="flight-airspace-outlines" aria-hidden="true"></g><g class="flight-airspace-labels"></g></g>');
  const layer = before.previousElementSibling;
  const [outlines, labels] = layer.children;
  const status = controls.querySelector('[data-airspace-status]');
  const inputs = controls.querySelectorAll('[data-airspace]');
  let data, request, lastView, drawn = '', disposed = false;
  const enabled = (type, zoom) => type === 'sector' ? selection.cta && zoom >= sectorZoom : selection[type];

  function paint(viewport, width, height, occupied) {
    if (!data) return;
    const visible = types.filter(type => enabled(type, viewport.zoom));
    const key = visible.join(' ');
    if (key !== drawn) {
      outlines.innerHTML = visible.map(type => WORLD_COPIES.map(offset => `<path class="${type}" d="${data[type].path}" transform="translate(${offset},0)"/>`).join('')).join('');
      drawn = key;
    }
    if (!key) { labels.replaceChildren(); return; }
    const unit = 1000 / viewport.zoom / width;
    const place = mapLabelPlacer(viewport, width, height, [...occupied]);
    const markup = [];
    for (const type of [...visible].reverse()) {
      if (type === 'sector' && viewport.zoom < sectorLabelZoom) continue;
      for (const { name, title, code, point: [x, y] } of data[type].labels) {
        const worldX = x + 1000 * Math.round((viewport.x - x) / 1000);
        if (Math.abs(worldX - viewport.x) > width * unit / 2 || Math.abs(y - viewport.y) > height * unit / 2) continue;
        const row = { name, point: [worldX, y] };
        const label = place(row, type === 'fir' ? 12 : 11, true);
        if (label) markup.push(`<g class="${type}" transform="translate(${row.point})"><title>${e(`${title}${code ? ' · ' + code : ''}`)}</title>${mapLabelText({ ...row, label }, unit)}</g>`);
      }
    }
    labels.innerHTML = markup.join('');
  }

  function update() {
    const active = Boolean(selection.fir || selection.cta);
    controls.toggleAttribute('data-active', active);
    layer.toggleAttribute('data-active', active);
    if (lastView && data) paint(...lastView);
    if (!active) { status.textContent = ''; return; }
    if (data || request) return;
    status.textContent = '正在加载空域…';
    request = loadAirspace().then(result => {
      if (disposed) return;
      data = result;
      status.textContent = '';
      if (lastView) paint(...lastView);
    }).catch(() => {
      request = undefined;
      if (!disposed && (selection.fir || selection.cta)) status.textContent = '空域加载失败，重新勾选可重试。';
    });
  }
  function change(event) {
    const type = event.target.dataset.airspace;
    if (!type) return;
    selection[type] = event.target.checked;
    update();
  }
  for (const input of inputs) input.checked = Boolean(selection[input.dataset.airspace]);
  controls.addEventListener('change', change);
  update();
  return {
    draw(viewport, width, height, occupied = []) {
      lastView = [{ ...viewport }, width, height, occupied];
      if (selection.fir || selection.cta) paint(...lastView);
    },
    dispose() { disposed = true; controls.removeEventListener('change', change); }
  };
}
