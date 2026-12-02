import { escape as e } from './html.js';
import { projectPoint } from './geo.js';
import { collectPlaceFootprints, indexPlaceRegions, loadPlaceRegions } from './place-footprint-data.js';

export const placeFootprintOptions = `<div class="place-footprint-options" data-place-options hidden>
  <div class="rail-playground-modes" role="group" aria-label="行政区级别">
    <button type="button" data-place-level="province" aria-pressed="true">省份</button>
    <button type="button" data-place-level="city" aria-pressed="false">城市</button>
  </div>
  <label class="place-footprint-transit"><input type="checkbox" data-place-transit> 含途经</label>
  <div class="rail-playground-legend place-footprint-legend"><span>出发或到达</span><span data-passed-key hidden>仅途经</span></div>
</div>`;

function polygonPath(polygons) {
  return polygons.map(rings => rings.map(ring => 'M' + ring.map(point =>
    projectPoint(point).map(value => value.toFixed(4)).join(',')).join('L') + 'Z').join('')).join('');
}

export function bindPlaceFootprints(root, records, signal) {
  const options = root.querySelector('[data-place-options]'), transit = options.querySelector('[data-place-transit]');
  const passedKey = options.querySelector('[data-passed-key]');
  const layer = root.querySelector('[data-place-regions]'), status = root.querySelector('[data-place-status]');
  const credit = root.querySelector('[data-place-credit]');
  const levels = new Map(), listen = { signal };
  let active = false, level = 'province', data, current, renderedLevel, selection;

  function describe() {
    const { visited, passed } = current;
    const unit = level === 'province' ? '省级行政区' : '城市';
    const count = visited.size + passed.size;
    const summary = `点亮 ${count} / ${current.rows.length} 个${unit}` + (transit.checked ? ` · 仅途经 ${passed.size} 个` : '');
    const name = current.names.get(selection);
    const state = visited.has(selection) ? '出发或到达' : passed.has(selection) ? '仅途经' : '未点亮';
    status.textContent = name ? `${summary} · ${name}（${state}）` : summary;
  }

  function render() {
    passedKey.hidden = !transit.checked;
    if (!data) return;
    if (!levels.has(level)) {
      const rows = data[level];
      levels.set(level, { rows, index: indexPlaceRegions(rows, data.city), names: new Map(rows.map(([id, name]) => [id, name])), counts: new Map() });
    }
    const model = levels.get(level);
    const withTransit = transit.checked;
    if (!model.counts.has(withTransit)) model.counts.set(withTransit, collectPlaceFootprints(records, model.index, withTransit));
    current = { ...model, ...model.counts.get(withTransit) };
    if (renderedLevel !== level) {
      layer.innerHTML = current.rows.map(([id, name, polygons]) =>
        `<path data-place-id="${e(id)}" fill-rule="evenodd" d="${polygonPath(polygons)}"><title>${e(name)}</title></path>`).join('');
      renderedLevel = level;
    }
    for (const path of layer.children) {
      const id = path.dataset.placeId;
      path.dataset.visit = current.visited.has(id) ? 'visited' : current.passed.has(id) ? 'passed' : '';
    }
    describe();
  }

  async function load() {
    status.textContent = '正在加载行政区地图…';
    try {
      data = await loadPlaceRegions();
      if (active && !signal.aborted) render();
    } catch {
      if (!active || signal.aborted) return;
      status.innerHTML = '行政区地图加载失败。<button type="button">重新加载</button>';
      status.querySelector('button').addEventListener('click', load, { once: true, ...listen });
    }
  }

  options.addEventListener('click', event => {
    const button = event.target.closest('[data-place-level]');
    if (!button || button.dataset.placeLevel === level) return;
    level = button.dataset.placeLevel;
    selection = undefined;
    for (const item of options.querySelectorAll('[data-place-level]')) item.setAttribute('aria-pressed', String(item === button));
    render();
  }, listen);
  transit.addEventListener('change', render, listen);
  return {
    show(visible) {
      active = visible;
      options.hidden = status.hidden = credit.hidden = !visible;
      if (visible) data ? render() : void load();
    },
    select([x, y]) {
      if (!active || !current) return;
      selection = current.index.at([x / 1000 * 360 - 180, 90 - y / 1000 * 360]);
      describe();
    }
  };
}
