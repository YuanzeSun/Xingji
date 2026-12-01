import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createRecord } from '../src/model.js';
import { savedRailwayNetwork, uniqueRailEdges, railwayGeometry, railwayTicketPicker } from '../src/railway-network.js';
import { railMapPoint } from '../src/rail-projection.js';
import { mountJourneyMap } from '../src/journey-map.js';
import { railRoutingGraph, routeTimetable } from '../src/rail-routing-graph.js';
import { inferRailRoute } from '../src/rail-route-inference.js';
import { journeyDate } from '../src/journey-date.js';
import { ticketDetailsMarkup } from '../src/ticket-details.js';
import { demoRecords } from '../src/demo.js';

const record = extra => createRecord({ type: 'rail', service: 'D3759', origin: '柳州', destination: '来宾北', departureDate: '2024-01-01', ...extra });
const route = (segments = [[[109, 24], [109.5, 24], [110, 24]]]) => ({ service: 'D3759', origin: '柳州', destination: '来宾北', segments, stops: [{ name: '柳州', coordinates: segments[0][0] }, { name: '来宾北', coordinates: segments.at(-1).at(-1) }] });
const saved = (extra, track) => record({ railRoute: { ...route(), queriedAt: '2026-11-25T00:00:00Z', ...track }, ...extra });

test('rail detail timelines place local midnight and daylight changes within the scheduled journey', () => {
  const example = demoRecords('2026-12-01').find(ticket => ticket.service === 'Z83');
  const details = ticket => JSDOM.fragment(ticketDetailsMarkup(ticket, {}, false));
  const plot = details(example).querySelector('[data-ticket-detail="journey"]');
  assert.deepEqual([...plot.querySelectorAll('time')].map(clock => clock.dateTime), ['2014-07-12T18:19', '2014-07-13T08:27']);
  const midnight = plot.querySelector('.journey-day-break');
  assert.equal(midnight.title, '2014-07-13 00:00');
  assert.equal(midnight.style.getPropertyValue('--at'), '40.212%');
  const markers = [...plot.querySelectorAll('.journey-solar-marker')];
  assert.deepEqual(markers.map(marker => marker.getAttribute('aria-label')), ['日落', '日出']);
  const [sunset, sunrise] = markers.map(marker => parseFloat(marker.style.getPropertyValue('--at')));
  assert.ok(sunset > 0 && sunset < 40 && sunrise > 40 && sunrise < 100);
  assert.equal(plot.querySelector('[data-detail-field="departureTime"], [data-detail-field="arrivalTime"]'), null);
  assert.equal(plot.querySelectorAll('.rail-timing-endpoint [data-source-kind="railgo"]').length, 2);

  const manual = record({ departureDate: '2024-12-31', departureTime: '22:00', arrivalDayOffset: 2, arrivalTime: '02:00' });
  const withoutRoute = details(manual);
  assert.deepEqual([...withoutRoute.querySelectorAll('.journey-day-break')].map(marker => marker.title), ['2025-01-01 00:00', '2025-01-02 00:00']);
  assert.equal(withoutRoute.querySelector('.journey-solar-marker'), null);
  const incomplete = details({ ...manual, arrivalDayOffset: '', arrivalTime: '', fieldSources: { departureTime: 'railgo' } });
  assert.equal(incomplete.querySelector('[data-rail-time-axis]'), null);
  assert.equal(incomplete.querySelector('[data-detail-field="departureTime"] dd').textContent, '22:00');
});

test('timetable routing prefers the right line class and refuses a missing through connection', () => {
  const south = [116, 39], north = [116, 39.2];
  const steps = [{ station: '甲', distanceKm: 0 }, { station: '乙', distanceKm: 23 }];
  const sites = new Map([['甲', [south]], ['乙', [north]]]);
  const regular = { name: '普速线', segments: [[south, [115.99, 39.1], north]] };
  const high = { name: '高速线', segments: [[south, [116.01, 39.1], north]] };
  const graph = railRoutingGraph([regular, high], [], () => true);
  for (const type of [true, false]) {
    const { legs, mileageComparisons } = routeTimetable(graph, steps, sites, type);
    assert.ok(legs[0].edges.every(edge => edge.high === type));
    assert.equal(mileageComparisons.length, 1);
    assert.deepEqual({ ...mileageComparisons[0], length: Math.round(mileageComparisons[0].length) },
      { from: '甲', to: '乙', length: 22, mileage: 23, mismatch: false });
  }
  const competing = routeTimetable(graph, steps, sites, false, { findAlternatives: true });
  assert.equal(competing.alternatives.length, 1);
  assert.ok(competing.alternatives[0].legs[0].edges.every(edge => edge.high));
  assert.equal(competing.alternatives[0].mileageComparisons[0].mileage, 23);
  const parallel = { ...regular, segments: [[south, [115.9901, 39.1], north]] };
  const nearby = routeTimetable(railRoutingGraph([regular, parallel], [], () => true), steps, sites, false, { findAlternatives: true });
  assert.equal(nearby.alternatives.length, 0);
  const longer = [steps[0], { ...steps[1], distanceKm: 36 }];
  const { legs, mileageComparisons } = routeTimetable(graph, longer, sites, false);
  assert.ok(legs[0].edges.every(edge => !edge.high));
  assert.deepEqual({ ...mileageComparisons[0], length: Math.round(mileageComparisons[0].length) },
    { from: '甲', to: '乙', length: 22, mileage: 36, mismatch: true });
  assert.equal(routeTimetable(graph, [steps[0], { station: '乙' }], sites, false).mileageComparisons[0].mileage, null);
  const disconnected = [regular, high].map((line, i) => ({ ...line, segments: [i ? [[116, 39.12], north] : [south, [116, 39.08]]] }));
  assert.deepEqual(routeTimetable(railRoutingGraph(disconnected, [], () => true), steps, sites, false).failed, ['甲', '乙']);
});

test('the bundled railway network can route G674 through Lanzhou West and Tongwei when the catalog is unavailable', async () => {
  const names = '西宁 兰州西 通渭 秦安 天水南 宝鸡南 西安北 渭南北 华山北 灵宝西 渑池南 巩义南 郑州东 新乡东 邯郸东 石家庄 定州东 保定东 北京西'.split(' ');
  const distances = [0, 188, 362, 418, 458, 591, 758, 822, 880, 968, 1075, 1190, 1284, 1351, 1521, 1697, 1777, 1840, 1979];
  const arrivals = '13:42 14:38 14:59 15:16 16:00 16:47 17:07 17:26 17:44 18:14 18:44 19:15 19:43 20:26 21:07 21:34 21:57 22:55'.split(' ');
  const departures = '12:47 13:48 14:40 15:02 15:19 16:02 16:51 17:09 17:28 17:46 18:17 18:46 19:23 19:45 20:28 21:11 21:39 22:15'.split(' ');
  const date = journeyDate('2026-08-19'), service = 'G674';
  const origin = names[0], destination = names.at(-1);
  const ticket = record({ service, origin, destination, departureDate: date, railJourney: {
    query: { trainNum: service, origin, destination, startDate: date, boardingDate: date },
    stops: names.map((station, i) => ({ station, distanceKm: distances[i],
      arrivalDate: i ? date : '', arrivalTime: arrivals[i - 1],
      departureDate: departures[i] ? date : '', departureTime: departures[i]
    })), queriedAt: '2026-12-01T00:00:00Z'
  } });
  const [candidate] = await inferRailRoute(ticket, { fetcher: async url => url === './rail-playground/network.json.gz'
    ? new Response(await readFile(new URL('../public/rail-playground/network.json.gz', import.meta.url)))
    : new Response(null, { status: 503 }) });
  assert.deepEqual(candidate.route.stops.map(stop => stop.name), names);
  assert.ok(candidate.route.lineLabels.some(line => line.name === '徐兰高速线'));
  assert.ok(candidate.route.lineLabels.some(line => line.name === '京广高速线'));
  assert.equal(candidate.mileageComparisons[1].mileage, 174);
  assert.ok(Math.abs(candidate.mileageComparisons[1].length - 174) < 3);
  assert.ok(candidate.totalDeviationKm < -50);
});

test('track union removes repeats, reversed geometry and differently sampled partial overlaps without merging separate tracks', () => {
  const routes = [{ route: route() }, { route: route([[[110, 24], [109, 24]]]) }, { route: route([[[109.25, 24], [110.5, 24]]]) }, { route: route([[[109, 24.001], [110, 24.001]]]) }, { route: route([[[109.5, 23], [109.5, 25]]]) }];
  const edges = uniqueRailEdges(routes);
  assert.equal(edges.length, 3);
  assert.ok(edges.some(edge => JSON.stringify(edge) === JSON.stringify([[109, 24], [110.5, 24]])));
  assert.equal(uniqueRailEdges([{ route: route([[[109, 24], [109, 24]]]) }]).length, 0);
});

test('a shared railway segment exposes all matching tickets and excludes nearby separate tracks', () => {
  const pick = railwayTicketPicker([
    { route: route(), records: [{ id: 'a' }, { id: 'b' }] },
    { route: route([[[110, 24], [109.5, 24]]]), records: [{ id: 'reverse' }] },
    { route: route([[[109, 24.01], [110, 24.01]]]), records: [{ id: 'parallel' }] },
  ]);
  const [x, y] = railMapPoint([109.8, 24]), unit = .002;
  assert.deepEqual(pick([x + 1000, y], unit).map(ticket => ticket.id), ['a', 'b', 'reverse']);
  assert.deepEqual(pick(railMapPoint([109.2, 24]), unit).map(ticket => ticket.id), ['a', 'b']);
  assert.deepEqual(pick(railMapPoint([109.8, 25]), unit), []);
});

test('the saved railway network groups matching tickets and reports missing and invalid tracks', () => {
  const first = saved({ id: 'a' }), second = saved({ id: 'b', passenger: '另一位' });
  const missing = record({ id: 'missing' });
  const invalid = { ...first, id: 'broken', service: 'D3760',
    railRoute: { ...first.railRoute, service: 'D3760', segments: [] } };
  const data = savedRailwayNetwork([first, second, missing, invalid]);
  assert.deepEqual(data.unmatched, [missing]);
  assert.deepEqual(data.failed, [invalid]);
  assert.equal(data.routes.length, 1);
  assert.deepEqual(data.routes[0].records, [first, second]);
  const geometry = railwayGeometry(data);
  assert.equal(geometry.nodes.length, 2);
  assert.ok(geometry.bounds.every(Number.isFinite));
  assert.doesNotMatch(geometry.trackPath, /Q|NaN|Infinity/);
  assert.equal(geometry.nodes[0].trips.size, 2);
});

test('the railway layer renders saved tracks and labels for the selected year', () => {
  const dom = new JSDOM('<div id="map"></div>'), previous = globalThis.window;
  globalThis.window = dom.window;
  const root = dom.window.document.querySelector('#map'), options = { layers: ['railway'], year: '2024' };
  const rows = [record(), saved({ id: 'later', departureDate: '2025-01-01' }, { lineLabels: [{ name: '示例铁路', coordinates: [109.5, 24] }] })];
  const cleanup = mountJourneyMap(root, rows, { icon: () => '', options });
  try {
    assert.equal(root.querySelectorAll('.map-route').length, 0);
    assert.equal(root.querySelectorAll('.map-track').length, 0);
    assert.match(root.querySelector('.map-railway-status').textContent, /1未匹配/);
    const year = root.querySelector('[data-map-year]');
    year.value = '2025';
    year.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.ok(root.querySelector('.map-track'));
    assert.equal(root.querySelector('.map-railway-status'), null);
    assert.ok(root.querySelector('[data-rail-line-name="示例铁路"]'));
    assert.equal(root.querySelectorAll('.map-route').length, 0);
  } finally {
    cleanup();
    dom.window.close();
    globalThis.window = previous;
  }
});

test('map layers overlay railways with bidirectional air routes by default and enforce both exclusive pairs', () => {
  const dom=new JSDOM('<div id="map"></div>'),previous=globalThis.window;globalThis.window=dom.window;
  const root=dom.window.document.querySelector('#map'),options={};
  const air=extra=>createRecord({type:'flight',template:'air-boarding-pass',origin:'PEK',destination:'HND',service:'CA181',departureDate:'2024-01-01',...extra});
  const rows=[saved({id:'train'}),saved({id:'train-repeat'}),air({id:'air'}),air({id:'air-repeat'}),air({id:'return',origin:'HND',destination:'PEK'}),air({id:'next-year',departureDate:'2025-01-01'})];
  const before=JSON.stringify(rows),dispose=mountJourneyMap(root,rows,{icon:()=>'',options});
  const count=()=>new Set([...root.querySelectorAll('.map-route')].map(path=>path.dataset.mapRoute)).size;
  const selected=()=>[...root.querySelectorAll('[data-map-layer][aria-pressed="true"]')].map(button=>button.dataset.mapLayer).sort();
  const click=layer=>root.querySelector(`[data-map-layer="${layer}"]`).click();
  const airspace=()=>root.querySelector('[data-flight-airspace-control]');
  try{
    assert.ok(root.querySelector('.map-track'));
    assert.deepEqual(selected(),['airway','railway']);assert.equal(count(),1);assert.equal(airspace(),null);
    assert.equal(root.querySelector('.map-totals strong').textContent,'6');assert.equal(root.querySelectorAll('.map-legend span').length,2);
    click('flight-track');assert.ok(airspace());
    click('flight');assert.deepEqual(selected(),['flight','railway']);assert.equal(count(),4);assert.ok(root.querySelector('.map-track'));assert.equal(airspace(),null);
    assert.equal(new Set([...root.querySelectorAll('.map-route')].map(path=>path.getAttribute('d'))).size,4);
    click('rail');assert.deepEqual(selected(),['flight','rail']);assert.equal(count(),6);assert.equal(root.querySelector('.map-track'),null);
    click('airway');assert.deepEqual(selected(),['airway','rail']);assert.equal(count(),3);
    click('railway');assert.deepEqual(selected(),['airway','railway']);assert.ok(root.querySelector('.map-track'));
    const year=root.querySelector('[data-map-year]');year.value='2025';year.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    assert.equal(root.querySelector('.map-railway-status'), null);
    assert.equal(count(),1);assert.equal(root.querySelector('.map-totals strong').textContent,'1');assert.equal(root.querySelector('.map-track'),null);
    click('airway');click('railway');assert.deepEqual(selected(),[]);assert.equal(count(),0);assert.match(root.querySelector('.map-empty').textContent,/请选择/);
    assert.equal(root.querySelectorAll('.map-legend span').length,0);assert.equal(JSON.stringify(rows),before);
  }finally{dispose();dom.window.close();globalThis.window=previous;}
});
