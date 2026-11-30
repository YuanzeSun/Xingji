import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createRecord } from '../src/model.js';
import { mountJourneyMap } from '../src/journey-map.js';
import { bindTestDialogs } from './helpers/stat-date.js';

test('map playback reveals trips in departure order for one year or the whole archive', t => {
  const dom = new JSDOM('<div id="map"></div>');
  const { window } = dom, previous = globalThis.window;
  globalThis.window = window;
  const frames = new Map();
  let sequence = 0;
  window.requestAnimationFrame = callback => { frames.set(++sequence, callback); return sequence; };
  window.cancelAnimationFrame = id => frames.delete(id);
  const frame = timestamp => {
    const scheduled = [...frames.values()];
    frames.clear();
    for (const callback of scheduled) callback(timestamp);
  };

  const rail = (id, changes) => createRecord({ id, service: 'G1', origin: '北京南', destination: '天津',
    departureDate: '2025-01-03', ...changes });
  const flight = (id, changes) => createRecord({ id, type: 'flight', template: 'air-boarding-pass', service: 'CA181',
    origin: '北京首都', destination: '东京羽田', departureDate: '2025-01-03', ...changes });
  const records = [rail('rail-late', { departureTime: '10:00' }), flight('return', { origin: '东京羽田', destination: '北京首都', departureTime: '12:00' }),
    rail('other-year', { departureDate: '2026-01-03' }), rail('rail-early', { departureTime: '08:00' }), flight('outbound', { departureTime: '07:00' }),
    rail('unmatched-rail', { service: 'G5', destination: '济南西', departureDate: '2025-01-04' }),
    rail('same-city', { service: 'D8882', origin: '武威东', destination: '古浪北', departureDate: '2026-02-01' }),
    flight('unknown-date', { origin: 'JFK', destination: 'LHR', departureDate: '' }), flight('unknown-shared', { departureDate: '' }),
    rail('unknown-rail', { service: 'G10', origin: '哈尔滨', destination: '大连', departureDate: '' })];
  const from = [116.3794, 39.8641], middle = [117.016, 39.373], to = [117.21, 39.137];
  const route = { segments: [[from, middle], [middle, to]], stops: [{ name: '北京南', coordinates: from }, { name: '武清', coordinates: middle }, { name: '天津', coordinates: to }],
    lineLabels: [{ name: '京津城际线', coordinates: middle }, { name: '京津城际线', coordinates: [116.77, 39.62] }] };
  const harbin = [126.63, 45.76], dalian = [121.63, 38.92];
  const undatedRoute = { segments: [[harbin, dalian]], stops: [{ name: '哈尔滨', coordinates: harbin }, { name: '大连', coordinates: dalian }] };
  const container = window.document.querySelector('#map');
  const options = { layers: ['airway'] };
  const trips = records.map(record => {
    const track = { G1: route, G10: undatedRoute }[record.service];
    return track ? createRecord({ ...record, railRoute: {
      ...track, service: record.service, origin: record.origin, destination: record.destination, queriedAt: '2026-11-25T00:00:00Z'
    } }) : record;
  });
  const cleanup = mountJourneyMap(container, trips, { icon: () => '', options });
  t.after(() => { cleanup(); dom.window.close(); globalThis.window = previous; });
  const select = selector => container.querySelector(selector);
  const playback = () => select('[data-map-playback-button]');
  const current = () => select('.map-playback').lastElementChild;
  const currentPath = () => current().querySelector('path');
  const lines = () => container.querySelectorAll('[data-rail-line-name="京津城际线"]').length;
  const year = value => {
    const field = select('[data-map-year]');
    field.value = value;
    field.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  assert.equal(playback().textContent, '播放全部行程');
  assert.equal(playback().disabled, false);
  select('[data-map-layer="railway"]').click();
  year('2025');
  assert.equal(playback().disabled, false);
  playback().click();
  assert.equal(select('.map-route'), null);
  assert.equal(lines(), 0);
  assert.equal(current().dataset.mapPlaybackTrip, 'outbound');
  assert.equal(currentPath().hasAttribute('d'), false);
  assert.match(select('[data-map-playback-status]').textContent, /1 \/ 4.*CA181/);
  frame(0); frame(3000);
  const half = currentPath().getAttribute('d').slice(1).split('L');
  assert.ok(half.length > 2 && half.length < 33);
  frame(5999);
  assert.equal(current().dataset.mapPlaybackTrip, 'outbound');
  const outboundOverlay = current(), outboundClass = outboundOverlay.getAttribute('class');
  frame(6000);
  assert.equal(current().dataset.mapPlaybackTrip, 'rail-early');
  assert.equal(outboundOverlay.getAttribute('class'), outboundClass);
  const outbound = select('[data-map-playback-trip="outbound"] path').getAttribute('d').slice(1).split('L');
  assert.equal(outbound.length, 33);
  assert.deepEqual(half.slice(0, -1), outbound.slice(0, half.length - 1));
  assert.equal(current().querySelectorAll('path').length, 2);
  frame(7000);
  const earlyPartial = currentPath().getAttribute('d');
  assert.equal(current().querySelectorAll('path')[1].hasAttribute('d'), false);
  const stationReached = () => [...container.querySelectorAll('.map-nodes title')].some(title => title.textContent.includes('武清'));
  assert.equal(stationReached(), false);
  frame(8800);
  assert.equal(current().dataset.mapPlaybackTrip, 'rail-early');
  frame(9200);
  assert.equal(current().dataset.mapPlaybackTrip, 'rail-late');
  assert.equal(lines(), 1);
  assert.equal(stationReached(), true);
  frame(10200);
  assert.equal(currentPath().getAttribute('d'), earlyPartial);
  frame(12400);
  assert.equal(current().dataset.mapPlaybackTrip, 'return');
  assert.equal(select('[data-map-playback-trip="rail-late"]'), null);
  assert.equal(currentPath().hasAttribute('d'), false);
  frame(18399);
  assert.equal(currentPath().getAttribute('d').slice(1).split('L')[0], outbound.at(-1));
  frame(18400);
  assert.ok(select('[data-map-playing]'));
  assert.equal(select('[data-map-playback-trip="unmatched-rail"]'), null);
  frame(18850);
  assert.equal(current(), null);
  assert.equal(frames.size, 0);
  assert.equal(playback().textContent, '重播年度行程');
  assert.ok(select('.map-route'));
  assert.equal(lines(), 1);

  playback().click();
  playback().click();
  assert.equal(frames.size, 0);
  assert.equal(current(), null);
  playback().click();
  year('all');
  assert.equal(frames.size, 0);
  assert.equal(current(), null);
  assert.equal(playback().textContent, '播放全部行程');
  assert.equal(playback().disabled, false);
  const allRoutesView = select('.journey-map-canvas').getAttribute('viewBox');
  playback().click();
  assert.notEqual(select('.journey-map-canvas').getAttribute('viewBox'), allRoutesView);
  let timestamp = 24000;
  for (const [id, duration] of [['outbound', 6000], ['rail-early', 3200], ['rail-late', 3200], ['return', 6000], ['other-year', 3200]]) {
    frame(timestamp);
    assert.equal(current().dataset.mapPlaybackTrip, id);
    timestamp += duration;
  }
  frame(timestamp);
  assert.match(select('[data-map-playback-status]').textContent, /5 \/ 5 · 2026-01-03/);
  frame(timestamp + 450);
  assert.equal(current(), null);
  assert.equal(playback().textContent, '重播全部行程');
  assert.equal(select('[data-map-playback-status]').textContent, '已播放 5 程');
  assert.equal(select('.journey-map-canvas').getAttribute('viewBox'), allRoutesView);
  assert.equal(frames.size, 0);
  year('unknown');
  assert.equal(playback(), null);
});

test('the aviation switch groups three choices and replays saved track geometry', t => {
  const dom = new JSDOM('<div id="map"></div>');
  const { window } = dom, previous = globalThis.window;
  globalThis.window = window;
  bindTestDialogs(window);
  let request, nextId = 0;
  window.requestAnimationFrame = fn => { request = fn; return ++nextId; };
  window.cancelAnimationFrame = () => { request = undefined; };
  const frame = time => { const next = request; request = undefined; next(time); };
  const base = { type: 'flight', template: 'air-boarding-pass', service: 'JL62', origin: 'NRT', destination: 'LAX', departureDate: '2025-01-03' };
  const tracked = createRecord({ ...base, id: 'tracked', departureTime: '07:00', flightTrack: {
    flightStr: 'JL62_NRT_LAX_2025-01-03_0', queriedAt: '2026-11-25T00:00:00Z',
    segments: [[[-118.4, 34], [-150, 43]], [[-176, 47], [179, 46], [140.4, 36]]]
  } });
  const untracked = createRecord({ ...base, id: 'untracked', departureTime: '10:00' });
  const container = window.document.querySelector('#map');
  const cleanup = mountJourneyMap(container, [tracked, untracked], { icon: () => '', options: { layers: ['airway'] } });
  t.after(() => { cleanup(); dom.window.close(); globalThis.window = previous; });
  const select = selector => container.querySelector(selector);
  const layer = name => select(`[data-map-layer="${name}"]`);
  const total = () => select('.map-totals strong').textContent;
  const groups = [...container.querySelectorAll('.map-layer-actions .map-type-tabs')];
  assert.deepEqual(groups.map(group => [...group.children].map(button => button.textContent)),
    [['火车', '铁路线'], ['飞机', '航线', '航迹']]);
  assert.equal(select('.map-route.map-flight-track'), null);

  layer('flight-track').click();
  assert.equal(layer('airway').getAttribute('aria-pressed'), 'false');
  assert.equal(total(), '1');
  const shape = select('.map-route.map-flight-track'), ref = shape.getAttribute('href');
  const path = select(ref).getAttribute('d');
  const segments = path.slice(1).split('M');
  assert.deepEqual(segments.map(line => line.split('L').length), [3, 2]);
  const points = segments[0].split('L').map(point => Number(point.split(',')[0]));
  assert.ok(points[0] < points[1] && points[1] < points[2] && points[2] - points[1] < 20);
  shape.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(select('.related-tickets-dialog [data-action=view]').dataset.id, tracked.id);
  select('[data-close-related]').click();

  const playback = () => select('[data-map-playback-button]');
  const current = () => select('.map-playback').lastElementChild;
  playback().click();
  frame(0); frame(3000);
  assert.equal(current().dataset.mapPlaybackTrip, tracked.id);
  assert.match(select('[data-map-playback-status]').textContent, /^1 \/ 1/);
  frame(6000);
  assert.deepEqual([...select('[data-map-playback-trip="tracked"]').querySelectorAll('path')].map(line => line.getAttribute('d')),
    segments.map(line => 'M' + line));
  assert.equal(current().dataset.mapPlaybackTrip, tracked.id);
  frame(6450);
  assert.equal(select('[data-map-playback-status]').textContent, '已播放 1 程');

  layer('flight').click();
  assert.equal(layer('airway').getAttribute('aria-pressed'), 'false');
  assert.equal(layer('flight-track').getAttribute('aria-pressed'), 'false');
  assert.ok(select('.map-route.flight:not(.map-flight-track)'));
  assert.equal(select('.map-route.map-flight-track'), null);
  assert.equal(total(), '2');
  layer('airway').click();
  assert.equal(layer('flight').getAttribute('aria-pressed'), 'false');
  layer('flight-track').click();
  assert.equal(layer('airway').getAttribute('aria-pressed'), 'false');
  layer('flight-track').click();
  assert.match(select('.map-empty').textContent, /请选择/);
});
