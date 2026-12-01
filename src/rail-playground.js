import { gunzipSync, strFromU8 } from 'fflate';
import { bindSuggestionPicker } from './airport-picker.js';
import { bindDetailMapControls, detailMapControls } from './detail-map-controls.js';
import { LAND_PATH, COUNTRY_PATH, PROVINCE_PATH } from './data/map-reference.js';
import { STATIONS } from './data/location-reference.js';
import { projectPoint } from './geo.js';
import { escape as e } from './html.js';
import { createMapBasemap } from './map-basemap.js';
import { railMapPoint } from './rail-projection.js';
import { railRouteMatches, railStationKey, RAIL_NETWORK_SOURCE } from './rail-route-snapshot.js';
import { buildRailGraph, railRoutes } from './rail-playground-routing.js';

const countryBounds = [projectPoint([73, 54]), projectPoint([135, 18])];
const km = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const stationReference = new Map(STATIONS.map(([name, city, code, pinyin, initials]) => [name, { city, code, pinyin, initials }]));
let networkRequest;

function mapLine(points) {
  return `M${points.map(point => point.map(value => value.toFixed(4)).join(',')).join('L')}`;
}

function networkTiles(lines) {
  const tiles = new Map();
  for (const line of lines) {
    const key = line[0].map(value => Math.floor(value / 10)).join(',');
    if (!tiles.has(key)) tiles.set(key, { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, paths: [] });
    const tile = tiles.get(key);
    tile.paths.push(mapLine(line));
    for (const [x, y] of line) {
      tile.left = Math.min(tile.left, x); tile.top = Math.min(tile.top, y);
      tile.right = Math.max(tile.right, x); tile.bottom = Math.max(tile.bottom, y);
    }
  }
  return [...tiles.values()];
}

function loadNetwork(doc) {
  networkRequest ??= fetch(new URL('rail-playground/network.json.gz', doc.baseURI)).then(async response => {
    if (!response.ok) throw new Error('铁路底图加载失败');
    const data = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await response.arrayBuffer()))));
    const graph = buildRailGraph(data);
    const names = data.edges.map(edge => edge[3]);
    const lines = [...data.edges.map(edge => edge[4]), ...data.extra].map(coordinates => {
      const points = [];
      for (let i = 0; i < coordinates.length; i += 2) points.push(projectPoint(coordinates.slice(i, i + 2)));
      return points;
    });
    const counts = new Map();
    for (const [name] of data.stations) counts.set(name, (counts.get(name) || 0) + 1);
    const stations = data.stations.map(([name, lon, lat, anchors]) => {
      const reference = stationReference.get(name);
      const detail = counts.get(name) > 1 ? `${lon.toFixed(2)}°E · ${lat.toFixed(2)}°N` : reference?.city || '';
      return { name, detail, label: counts.get(name) > 1 ? `${name}（${detail}）` : name,
        aliases: [name, reference?.code, reference?.pinyin, reference?.initials].filter(Boolean).map(value => value.toLowerCase()),
        point: projectPoint([lon, lat]), anchors };
    });
    return { graph, names, lines, stations, tiles: networkTiles(lines) };
  }).catch(error => { networkRequest = undefined; throw error; });
  return networkRequest;
}

function stationMatches(stations, value) {
  const query = railStationKey(value.normalize('NFKC')).toLowerCase();
  if (!query) return [];
  return stations.map(station => ({ station, rank: station.aliases.includes(query) ? 0
    : station.aliases.some(alias => alias.startsWith(query)) ? 1 : station.name.includes(query) ? 2 : 3 }))
    .filter(({ rank }) => rank < 3).sort((a, b) => a.rank - b.rank).slice(0, 8).map(({ station }) => station);
}

function stationField(label, name) {
  return `<div class="field"><label for="playground-${name}">${label}</label><div class="airport-picker"><input id="playground-${name}" name="${name}" placeholder="输入车站名" disabled><div class="airport-suggestions" role="listbox" hidden></div></div></div>`;
}

export function mountRailPlayground(root, records) {
  root.innerHTML = `<section class="rail-playground-panel" aria-label="铁路游乐场">
    <div class="rail-playground-toolbar"><div class="rail-playground-modes" role="group" aria-label="铁路地图模式">
    <button type="button" data-mode="footprint" aria-pressed="true">铁路足迹</button><button type="button" data-mode="explore" aria-pressed="false">线路探索</button></div>
    <div class="rail-playground-legend"><span>铁路</span><span data-footprint-key>已乘坐</span><span data-explore-key hidden>候选线路</span></div></div>
    <form class="rail-playground-form" hidden>${stationField('出发站', 'origin')}${stationField('到达站', 'destination')}<button type="submit" class="button primary" disabled>查找线路</button></form>
    <div class="rail-route-frame rail-playground-map"><canvas aria-hidden="true"></canvas><canvas data-network-canvas aria-hidden="true"></canvas>
    <svg tabindex="0" role="img" aria-label="铁路路网地图"><path class="rail-playground-network"/><path class="rail-playground-footprint"/><path class="rail-playground-choice"/><g data-stations></g></svg>${detailMapControls('铁路地图')}</div>
    <footer class="rail-playground-credit"><span data-network-status role="status">正在加载铁路底图…</span><a href="${RAIL_NETWORK_SOURCE}" target="_blank" rel="noopener">© OpenStreetMap contributors</a></footer>
  </section><section class="panel rail-playground-results" aria-label="候选线路" hidden><h2>候选线路</h2><p data-results-status role="status"></p><div data-results-list></div><button type="button" class="button secondary" data-more-results hidden>查看更多线路</button></section>`;
  const frame = root.querySelector('.rail-playground-map'), svg = frame.querySelector('svg');
  const view = root.ownerDocument.defaultView, events = new AbortController(), listen = { signal: events.signal };
  const basemap = createMapBasemap(frame.querySelector('canvas'), view);
  const railCanvas = frame.querySelector('[data-network-canvas]');
  const canvasContext = typeof view.Path2D === 'function' ? railCanvas.getContext('2d') : null;
  const networkPath = svg.querySelector('.rail-playground-network');
  if (!basemap) svg.insertAdjacentHTML('afterbegin', `<g class="rail-base"><path class="rail-land" d="${LAND_PATH}"/><path class="rail-countries" d="${COUNTRY_PATH}"/><path class="rail-provinces" d="${PROVINCE_PATH}"/></g>`);
  const form = root.querySelector('form'), submit = form.querySelector('button');
  const inputs = [...form.querySelectorAll('input')], chosen = new Map();
  const status = root.querySelector('[data-network-status]'), results = root.querySelector('.rail-playground-results');
  const resultStatus = results.querySelector('[data-results-status]'), list = results.querySelector('[data-results-list]'), more = results.querySelector('[data-more-results]');
  const routeGroups = new Map();
  const footprint = svg.querySelector('.rail-playground-footprint'), choice = svg.querySelector('.rail-playground-choice');
  const markers = svg.querySelector('[data-stations]'), fit = frame.querySelector('[data-route-zoom="fit"]');
  const rides = records.filter(record => record.type === 'rail' && record.template !== 'rail-refund-receipt');
  const saved = rides.filter(record => railRouteMatches(record));
  footprint.setAttribute('d', saved.flatMap(record => record.railRoute.segments.map(line => mapLine(line.map(railMapPoint)))).join(''));
  let network, drawing, mode = 'footprint', endpoints = [], routePoints, search, iterator, options = [];
  const footprintStatus = rides.length ? `${saved.length} / ${rides.length} 程已收录铁路线` : '';
  function updateStatus() {
    status.textContent = !network ? '正在加载铁路底图…' : mode === 'footprint' ? footprintStatus : '按路网连通推算，最长为最短线路的 2 倍';
  }
  function viewportFor(width, height) {
    let [[left, top], [right, bottom]] = countryBounds;
    if (mode === 'explore' && routePoints?.length) {
      [[left, top], [right, bottom]] = [routePoints[0].slice(), routePoints[0].slice()];
      for (const [x, y] of routePoints) {
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x); bottom = Math.max(bottom, y);
      }
    }
    return { x: (left + right) / 2, y: (top + bottom) / 2,
      zoom: Math.min(1000 / Math.max(.1, right - left) * .91, 1000 * height / width / Math.max(.1, bottom - top) * .84) };
  }
  const unbind = bindDetailMapControls(frame, { fitViewport: viewportFor, draw(viewport, width, height, interactive) {
    const viewWidth = 1000 / viewport.zoom, viewHeight = viewWidth * height / width, unit = viewWidth / width;
    const x = viewport.x - viewWidth / 2, y = viewport.y - viewHeight / 2;
    svg.setAttribute('viewBox', `${x} ${y} ${viewWidth} ${viewHeight}`);
    basemap?.draw(viewport, width, height, interactive);
    if (drawing) {
      const ratio = Math.min(2, view.devicePixelRatio || 1), scale = ratio / unit;
      const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
      if (railCanvas.width !== pixelWidth) railCanvas.width = pixelWidth;
      if (railCanvas.height !== pixelHeight) railCanvas.height = pixelHeight;
      canvasContext.setTransform(1, 0, 0, 1, 0, 0);
      canvasContext.clearRect(0, 0, pixelWidth, pixelHeight);
      canvasContext.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
      canvasContext.strokeStyle = '#899aa6';
      canvasContext.lineWidth = unit * .75;
      for (const { path, left, top, right, bottom } of drawing) {
        if (right >= x && left <= x + viewWidth && bottom >= y && top <= y + viewHeight) canvasContext.stroke(path);
      }
    }
    markers.innerHTML = mode === 'explore' ? endpoints.map(({ name, point }) => `<g transform="translate(${point}) scale(${unit})"><circle r="4.5"/><text x="8" y="-8">${e(name)}</text></g>`).join('') : '';
  } });

  for (const button of root.querySelectorAll('[data-mode]')) button.addEventListener('click', () => {
    if (button.dataset.mode === mode) return;
    mode = button.dataset.mode;
    const explore = mode === 'explore';
    for (const control of root.querySelectorAll('[data-mode]')) control.setAttribute('aria-pressed', String(control === button));
    form.hidden = !explore;
    results.hidden = !explore || !search;
    root.querySelector('[data-footprint-key]').hidden = explore;
    root.querySelector('[data-explore-key]').hidden = !explore;
    frame.classList.toggle('exploring', explore);
    if (network) updateStatus();
    fit.click();
  }, listen);

  for (const input of inputs) {
    input.addEventListener('input', () => chosen.delete(input), listen);
    bindSuggestionPicker(input, station => { chosen.set(input, station); input.value = station.label; }, {
      search: value => stationMatches(network.stations, value), label: '匹配火车站', empty: '铁路底图中未找到这个车站',
      renderOption: station => `<span class="airport-option-name"><strong>${e(station.name)}</strong><small>${e(station.detail)}</small></span>`
    });
  }

  function showRoute(index) {
    const lines = options[index].steps.map(edge => network.lines[edge.id]);
    routePoints = [...endpoints.map(station => station.point), ...lines.flat()];
    choice.setAttribute('d', lines.map(mapLine).join(''));
    for (const button of list.querySelectorAll('button')) button.setAttribute('aria-pressed', String(Number(button.dataset.index) === index));
    fit.click();
  }

  function addRoute(route) {
    const index = options.push(route) - 1;
    const names = [...new Set(route.steps.flatMap(edge => network.names[edge.id].split(' → ')).filter(Boolean))];
    const distance = km.format(route.meters / 1000);
    const key = names.length ? `${names.join('\0')}\0${distance}` : index;
    let group = routeGroups.get(key);
    if (group) {
      const details = group.querySelector('details');
      const variants = details.querySelector('div');
      variants.insertAdjacentHTML('beforeend', `<button type="button" data-index="${index}" aria-pressed="false">走法 ${variants.childElementCount + 2}</button>`);
      details.querySelector('summary').textContent = `另有 ${variants.childElementCount} 种相近走法`;
      details.hidden = false;
      return false;
    }
    list.insertAdjacentHTML('beforeend', `<div class="rail-playground-result"><button type="button" data-index="${index}" aria-pressed="false"><strong>${index === 0 ? '最短线路' : `线路 ${routeGroups.size + 1}`}</strong><span>${distance} km</span>${names.length ? `<small>${e(names.join(' · '))}</small>` : ''}</button><details hidden><summary></summary><div></div></details></div>`);
    routeGroups.set(key, list.lastElementChild);
    if (index === 0) showRoute(0);
    return true;
  }

  async function appendRoutes(current) {
    more.disabled = true;
    resultStatus.textContent = options.length ? `已列出 ${options.length} 条，正在继续查找…` : '正在查找线路…';
    let done = false;
    for (let i = 0, newGroups = 0; i < 64 && newGroups < 8; i++) {
      const entry = await iterator.next();
      if (current.signal.aborted) return;
      if (entry.done) { done = true; break; }
      if (addRoute(entry.value)) newGroups++;
    }
    const shortest = options[0]?.meters;
    resultStatus.textContent = !shortest ? '铁路底图中这两个车站暂无连通线路。'
      : `${done ? '共' : '已列出'} ${options.length} 条 · 里程上限 ${km.format(shortest * 2 / 1000)} km`;
    more.disabled = done;
    more.hidden = done;
  }

  function reportError(error, current) {
    if (current.signal.aborted) return;
    more.hidden = true;
    resultStatus.textContent = `线路搜索失败。${error.message || ''}`;
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!network) return;
    const stations = inputs.map(input => chosen.get(input) || network.stations.find(station => station.label === input.value.trim()) ||
      network.stations.find(station => station.label === railStationKey(input.value)));
    search?.abort();
    const current = search = new AbortController();
    results.hidden = false;
    list.replaceChildren();
    routeGroups.clear();
    more.hidden = true;
    options = [];
    endpoints = [];
    routePoints = undefined;
    choice.removeAttribute('d');
    fit.click();
    if (stations.some(station => !station) || stations[0] === stations[1]) {
      resultStatus.textContent = '请选择两个不同的车站。';
      return;
    }
    endpoints = stations;
    iterator = railRoutes(network.graph, stations[0].anchors, stations[1].anchors, { signal: current.signal });
    void appendRoutes(current).catch(error => reportError(error, current));
  }, listen);
  more.addEventListener('click', () => { const current = search; void appendRoutes(current).catch(error => reportError(error, current)); }, listen);
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-index]');
    if (!button) return;
    showRoute(Number(button.dataset.index));
    if (frame.getBoundingClientRect().bottom < 140) frame.scrollIntoView({ block: 'start' });
  }, listen);

  function load() {
    updateStatus();
    loadNetwork(root.ownerDocument).then(data => {
      if (events.signal.aborted) return;
      network = data;
      if (canvasContext) drawing = data.tiles.map(({ paths, ...tile }) => ({ ...tile, path: new view.Path2D(paths.join('')) }));
      else networkPath.setAttribute('d', data.tiles.flatMap(tile => tile.paths).join(''));
      for (const input of [...inputs, submit]) input.disabled = false;
      fit.click();
      updateStatus();
    }).catch(() => {
      if (events.signal.aborted) return;
      const retry = root.ownerDocument.createElement('button');
      retry.type = 'button'; retry.textContent = '重新加载';
      retry.addEventListener('click', load, { once: true, ...listen });
      status.replaceChildren('铁路底图加载失败。', retry);
    });
  }
  load();
  return () => { search?.abort(); events.abort(); unbind(); };
}
