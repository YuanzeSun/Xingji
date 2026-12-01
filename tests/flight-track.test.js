import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { indexedDB } from 'fake-indexeddb';
import { createRecord, validateRecord } from '../src/model.js';
import { flightTrackDistanceKm, flightTrackRequest, readFlightTrack } from '../src/flight-track.js';
import { routeSolarEvents } from '../src/route-solar-events.js';
import { journeyNetwork, networkGeometry } from '../src/journey-map-model.js';
import { longitudeCenter } from '../src/geo.js';
import { prepareCloud } from './helpers/cloud.js';
import { readSyncState } from '../src/sync-state.js';
import { solarTerminator, subsolarPoint } from '../src/solar-terminator.js';
import { AIRPORT_POINTS } from '../src/data/airport-points.js';
import { mountFlightTrack } from '../src/flight-track-ui.js';

const flight = createRecord({
  id: 'test-flight', type: 'flight', template: 'air-boarding-pass', service: 'JL62',
  origin: 'NRT', destination: 'LAX', departureDate: '2026-11-23', passenger: 'TEST/PASSENGER', identity: 'P000001', seat: '12A', seatClass: 'Y',
  departureTime: '18:00', arrivalDayOffset: 0, arrivalTime: '11:00',
  actualDepartureDayOffset: 0, actualDepartureTime: '18:10', actualArrivalDayOffset: 0, actualArrivalTime: '11:20',
  flightDistance: '8800', airline: '日本航空', aircraft: '787-9', aircraftRegistration: 'JA123A',
  departureTerminal: 'T1', arrivalTerminal: 'TBIT', gate: '31', boardingTime: '17:20',
  flightStop: { fnum: 'JL62', date: '2026-11-23', dep: 'NRT', arr: 'LAX', airport: 'ANC' }
});
const flightStr = 'JL62_NRT_LAX_2026-11-23_0';
const coordinates = [
  [[140.39, 35.77], [154.5, 43.3], [177.4, 46.9], [-177.2, 47.1]],
  [[-151.3, 45.5], [-136.2, 40.1], [-118.41, 33.94]],
];
const payload = { kind: 'collection', items: [{ flightStr, trackLine: { type: 'MultiLineString', coordinates } }] };
const twoPointTrack = { flightStr, queriedAt: '2026-11-24T00:00:00Z', segments: [[coordinates[0][0], coordinates.at(-1).at(-1)]] };
const domesticFlightStr = 'MF8179_PKX_XNN_2026-08-11_0';
const domesticRow = { fnum: 'MF8179', dep: 'PKX', arr: 'XNN', date: '2026-08-11_0',
  coordinates: '39.499752,116.406731;38.549,110.092;36.527,102.044' };
const domesticTrack = { kind: 'collection', items: [domesticRow] };
const domesticCoordinates = [[[116.40673, 39.49975], [110.092, 38.549], [102.044, 36.527]]];

test('flight tracks are keyed to the dated airport pair and leave the default journey arcs unchanged', () => {
  assert.equal(flightTrackRequest(flight), flightStr);
  assert.throws(() => flightTrackRequest({ ...flight, destination: '', destinationCode: '' }), /到达机场/);
  assert.throws(() => flightTrackRequest({ ...flight, deleted: true }), /无法查询/);
  const track = readFlightTrack({ content: [{ type: 'text', text: JSON.stringify(payload) }] }, flightStr, '2026-11-24T00:00:00.000Z');
  assert.deepEqual(track.segments, coordinates);
  assert.equal(readFlightTrack({ structuredContent: { items: [] } }, flightStr), undefined);
  assert.throws(() => readFlightTrack({ structuredContent: { ...payload, items: [{ ...payload.items[0], flightStr: 'other-flight' }] } }, flightStr), /无法识别/);
  assert.throws(() => readFlightTrack({ structuredContent: { type: 'LineString', coordinates: [[180.01, 35], [181, 20]] } }, flightStr), /没有可绘制/);
  const saved = validateRecord({ ...flight, flightTrack: track });
  assert.deepEqual(saved.flightTrack, track);
  assert.equal(validateRecord({ ...saved, service: 'JL63' }).flightTrack, undefined);
  assert.equal(validateRecord({ ...saved, deleted: true }).flightTrack, undefined);
  const sparse = validateRecord({ ...saved, flightTrack: twoPointTrack, fieldSources: { flightTrack: 'variflight' } });
  assert.equal(sparse.flightTrack, undefined);
  assert.equal(sparse.fieldSources.flightTrack, undefined);
  const geometry = record => networkGeometry(journeyNetwork([record]));
  assert.equal(geometry(saved).routes[0].path, geometry(flight).routes[0].path);
  const routeWithStops = geometry(saved), direct = geometry({ ...saved, flightStop: undefined });
  assert.equal(routeWithStops.routes[0].path, direct.routes[0].path);
  assert.deepEqual(routeWithStops.nodes.map(node => node.code), ['NRT', 'LAX']);
  assert.deepEqual(readFlightTrack({ structuredContent: domesticTrack }, domesticFlightStr).segments, domesticCoordinates);
  assert.throws(() => readFlightTrack({ structuredContent: { items: [{ ...domesticRow, date: '2026-08-12_0' }] } }, domesticFlightStr), /无法识别/);
});

test('the terminator shades the pole opposite the sun and wraps off-center maps', () => {
  const june = Date.parse('2026-06-21T12:00:00Z'), december = Date.parse('2026-12-21T12:00:00Z');
  const summer = subsolarPoint(june), winter = subsolarPoint(december);
  assert.ok(Math.abs(summer.longitude) < 1 && Math.abs(winter.longitude) < 1);
  assert.ok(summer.declination * 180 / Math.PI > 23);
  assert.ok(winter.declination * 180 / Math.PI < -23);
  assert.match(solarTerminator(june, 0).night, /L1000,500H0Z$/);
  assert.match(solarTerminator(december, 180).night, /L1500,0H500Z$/);
  const { boundary } = solarTerminator(Date.parse('2026-03-20T12:00:00Z'), 180);
  assert.match(boundary, /^M500\.000,[\d.]+L/);
  assert.match(boundary, /L1500\.000,[\d.]+$/);
  assert.doesNotMatch(boundary, /NaN|Infinity/);
});

test('sunrise and sunset follow track bends and the date line without connecting gaps', () => {
  const time = clock => Date.parse(`2026-03-20T${clock}:00Z`);
  const events = (segments, start = '12:00', end = '14:00') =>
    routeSolarEvents(segments, time(start), time(end));

  const detour = events([[[0, 0], [115, 0], [0, 0]]]);
  assert.deepEqual(detour.map(event => event.kind), ['sunset', 'sunrise']);
  assert.ok(time('12:00') < detour[0].instant && detour[0].instant < detour[1].instant && detour[1].instant < time('14:00'));
  assert.deepEqual(events([[[176, 0], [-178, 0], [-176, 0]]], '05:00', '07:00').map(event => event.kind), ['sunset']);
  assert.deepEqual(events([[[0, 0], [2, 0]], [[120, 0], [123, 0]]]), []);
  assert.deepEqual(routeSolarEvents(coordinates, NaN, time('14:00')), []);
});

test('ticket details toggle other tracks and reference airways on the same map', async t => {
  const dom = new JSDOM('<section class="flight-track"></section>', { pretendToBeVisual: true });
  const container = dom.window.document.querySelector('section');
  const track = (id, service, lat) => ({ id, type: 'flight', service, departureDate: '2026-11-28', flightTrack: {
    flightStr: `${service}_PEK_SHA_2026-11-28_0`, queriedAt: '2026-11-28T00:00:00Z',
    segments: [[[118, lat], [118.5, lat], [119, lat]]]
  } });
  t.mock.method(globalThis, 'fetch', async () => Response.json([
    ['V12', [118.2, 30], [118.5, 30], 1], ['V12', [118.5, 30], [118.8, 30], 1]
  ]));
  const unmount = mountFlightTrack(container, track('current', 'CA123', 30), { matchingTracks: [track('other', 'CA456', 30.1)] });
  t.after(() => { unmount(); dom.window.close(); });
  const toggle = container.querySelector('[data-flight-track-compare]');
  const layer = container.querySelector('.flight-reference-airways');
  const other = container.querySelector('.flight-inline-other-tracks');
  assert.equal(toggle.checked, false);
  assert.equal(layer.style.display, 'none');
  const svg = container.querySelector('svg[tabindex]'), viewport = svg.getAttribute('viewBox');
  toggle.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(layer.children.length, 1);
  assert.equal(layer.querySelector('path').getAttribute('d').split('L').length, 3);
  assert.match(other.textContent, /CA456/);
  assert.equal(svg.getAttribute('viewBox'), viewport);
  assert.equal(container.querySelector('dialog'), null);
  toggle.click();
  assert.equal(layer.style.display, 'none');
  assert.equal(other.style.display, 'none');
});

test('flight track queries run in the editor and saved tracks replay in details', async () => {
  const dom = new JSDOM('<div id="app"></div><div id="modal-root"></div><div id="toast-root"></div>', {
    url: 'http://localhost/#archive', pretendToBeVisual: true,
  });
  const { window } = dom;
  Object.defineProperty(window.navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0) Chrome/142.0', configurable: true });
  for (const key of ['window', 'document', 'location', 'history', 'sessionStorage', 'FormData']) {
    Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true });
  }
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  Object.defineProperty(globalThis, 'indexedDB', { value: indexedDB, configurable: true });
  window.scrollTo = () => {};
  globalThis.confirm = () => true;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  let sequence = 0;
  const frames = new Map();
  window.requestAnimationFrame = callback => { frames.set(++sequence, callback); return sequence; };
  window.cancelAnimationFrame = id => frames.delete(id);
  const step = time => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach(callback => callback(time));
  };
  const server = await prepareCloud([{ ...flight, flightTrack: twoPointTrack, fieldSources: { ...flight.fieldSources, flightTrack: 'variflight' } }], { flightMcpKey: 'fixture-key' });
  const cached = await readSyncState();
  for (const [record] of [cached.records, cached.base]) {
    assert.equal(record.flightTrack, undefined);
    assert.equal(record.fieldSources.flightTrack, undefined);
  }
  const requests = [];
  let connections = 0, finishTrack;
  globalThis.fetch = async (url, options = {}) => {
    if (!String(url).startsWith('https://c-gw.variflight.com/')) return server.fetch(url, options);
    const message = JSON.parse(options.body);
    assert.equal(options.headers.Authorization, 'Bearer fixture-key');
    if (message.method === 'initialize') connections++;
    if (message.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (message.method === 'tools/call') requests.push(message.params);
    let result;
    if (message.method === 'initialize') result = { protocolVersion: '2025-03-26' };
    else if (message.params.name === 'getFlightStatus') result = { structuredContent: { kind: 'collection', items: [{
      FlightNo: 'MF8179', FlightDepcode: 'PKX', FlightArrcode: 'XNN', FlightDeptimePlanDate: '2026-08-11 18:05:00',
      FlightArrtimePlanDate: '2026-08-11 20:30:00', FlightCompany: '厦门航空',
    }] }};
    else if (message.params.name === 'getAircraftRotation') result = { structuredContent: { kind: 'item', item: {
      fnum: 'MF8179', date: '2026-08-11', aircraftNumber: 'B5846',
      currentFlight: { fnum: 'MF8179', departureCode: 'PKX', arrivalCode: 'XNN' }
    } }};
    else if (message.params.arguments.flightStr === domesticFlightStr) {
      await new Promise(resolve => { finishTrack = resolve; });
      result = { structuredContent: domesticTrack };
    } else result = { structuredContent: payload };
    return Response.json({ id: message.id, result }, { headers: { 'Mcp-Session-Id': 'fixture-session' } });
  };
  function element(selector) { return window.document.querySelector(selector); }
  async function waitFor(predicate) {
    for (let attempt = 0; attempt < 300; attempt++) {
      const result = predicate();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.fail('Flight track UI did not settle: ' + (element('#editor-error')?.textContent || element('[data-flight-status]')?.textContent || ''));
  }

  try {
    await import('../src/app.js');
    await waitFor(() => element('[data-action=new]:not(:disabled)'));
    element('[data-action=view]').click();
    await waitFor(() => element('.ticket-detail-modal'));
    assert.equal(element('[data-flight-track]'), null);
    assert.equal(element('[data-flight-lookup]'), null);
    element('[data-action=edit]').click();
    const query = await waitFor(() => element('[data-flight-lookup]:not(:disabled)'));
    assert.deepEqual([...element('.flight-lookup').querySelectorAll('button')].map(button => button.textContent), ['查询并补全']);
    assert.equal(element('[data-flight-track-editor]').hidden, true);
    assert.equal(requests.length, 0);
    query.click();
    query.click();
    await waitFor(() => element('[data-flight-status]')?.textContent.includes('已带入飞行航迹'));
    await waitFor(() => !query.disabled);
    query.click();
    await waitFor(() => element('[data-flight-status]')?.textContent.includes('已有信息均已填写'));
    assert.equal(server.records()[0].flightTrack, undefined);
    const preview = element('[data-preview-flight-track]');
    preview.click();
    await waitFor(() => element('#flight-track-preview [data-flight-stopover="ANC"]'));
    assert.equal(preview.getAttribute('aria-expanded'), 'true');
    assert.equal(requests.length, 1);
    preview.click();
    assert.equal(element('#flight-track-preview').hidden, true);
    element('#editor-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => !element('dialog'));
    element('[data-action=view]').click();
    const play = await waitFor(() => element('[data-flight-track-play]:not([hidden])'));
    assert.equal(element('[data-flight-lookup]'), null);
    assert.deepEqual(requests, [{ name: 'getFlightTrackLine', arguments: { flightStr } }]);
    assert.deepEqual(server.records()[0].flightTrack.segments, coordinates);
    assert.equal(server.records()[0].passenger, 'TEST/PASSENGER');
    const distanceLabel = flightTrackDistanceKm({ segments: coordinates }).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
    assert.ok(element('[data-flight-track-source]').textContent.includes(`航迹约 ${distanceLabel} km`));
    const svg = element('.flight-track-frame svg'), [first, second] = svg.querySelectorAll('.flight-track-highlight path');
    assert.ok(Number(svg.getAttribute('viewBox').split(' ')[2]) < 400, 'fits across the date line');
    const cityLabels = [...svg.querySelectorAll('.route-city text')].map(label => label.textContent);
    assert.ok(cityLabels.includes('东京') && cityLabels.includes('洛杉矶'));
    const marker = svg.querySelector('[data-flight-stopover="ANC"]');
    assert.match(marker?.querySelector('title').textContent ?? '', /经停.*ANC/);
    assert.match(marker?.querySelector('text').textContent ?? '', /经停/);
    assert.equal(svg.hasAttribute('data-flight-track-played'), false);
    const shades = [...svg.querySelectorAll('.route-daylight > g')];
    assert.deepEqual(shades.map(shade => shade.getAttribute('transform')), ['translate(0 0)', 'translate(-1000 0)', 'translate(1000 0)']);
    const boundary = element('[data-route-terminator]');
    const center = longitudeCenter([...coordinates.flat(), AIRPORT_POINTS.ANC].map(point => point[0]));
    assert.equal(boundary.hasAttribute('d'), false);
    play.click();
    assert.equal(boundary.getAttribute('d'), solarTerminator(Date.parse('2026-11-23T09:10:00Z'), center).boundary);
    step(0);
    step(1950);
    const daylight = solarTerminator(Date.parse('2026-11-23T12:28:15Z'), center);
    for (const shade of shades) {
      assert.equal(shade.querySelector('[data-route-night]').getAttribute('d'), daylight.night);
      assert.equal(shade.querySelector('[data-route-terminator]').getAttribute('d'), daylight.boundary);
    }
    assert.ok(Number(first.style.strokeDashoffset) < 1);
    assert.equal(second.style.strokeDashoffset, '1');
    assert.ok(svg.querySelector('[data-flight-track-aircraft]').hasAttribute('transform'));
    step(5999);
    assert.ok(svg.hasAttribute('data-flight-track-playing'));
    step(6000);
    assert.equal(second.style.strokeDashoffset, '0');
    assert.equal(svg.hasAttribute('data-flight-track-playing'), false);
    const initialView = svg.getAttribute('viewBox');
    element('.flight-track-frame [data-route-zoom="in"]').click();
    step(6020);
    assert.notEqual(svg.getAttribute('viewBox'), initialView);
    const zoomedView = svg.getAttribute('viewBox');
    svg.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    step(6040);
    assert.notEqual(svg.getAttribute('viewBox'), zoomedView);
    element('.flight-track-frame [data-route-zoom="fit"]').click();
    step(6060);
    assert.equal(svg.getAttribute('viewBox'), initialView);
    assert.ok(svg.querySelector('[data-flight-stopover="ANC"]'));
    play.click();
    assert.equal(first.style.strokeDashoffset, '1');
    element('[data-action=close-modal]').click();
    await waitFor(() => !element('dialog'));
    assert.equal(frames.size, 0);

    Object.defineProperty(window.navigator, 'userAgent', { value: 'iPhone', configurable: true });
    window.matchMedia = () => ({ matches: true });
    element('[data-action=view]').click();
    const savedPlay = await waitFor(() => element('[data-flight-track-play]:not([hidden])'));
    savedPlay.click();
    assert.equal(frames.size, 1);
    step(0);
    step(700);
    assert.ok(Number(element('.flight-track-highlight path').style.strokeDashoffset) > 0);
    step(6000);
    assert.equal(element('.flight-track-highlight path').style.strokeDashoffset, '0');
    assert.equal(requests.length, 1);

    element('[data-action=edit]').click();
    await waitFor(() => element('[data-remove-flight-track]:not(:disabled)'));
    element('[data-preview-flight-track]').click();
    await waitFor(() => element('#flight-track-preview svg'));
    element('[data-remove-flight-track]').click();
    assert.equal(element('[data-flight-track-editor]').hidden, true);
    assert.match(element('[data-flight-status]').textContent, /保存后生效/);
    assert.ok(server.records()[0].flightTrack);
    element('.ticket-editor-modal [data-action=close-modal]').click();
    await waitFor(() => !element('dialog'));
    assert.ok(server.records()[0].flightTrack);
    assert.equal(requests.length, 1);
    Object.defineProperty(window.navigator, 'userAgent', { value: 'Chrome/158' });
    element('[data-action=new]').click();
    await waitFor(() => element('#editor-form'));
    const fill = (name, value) => {
      const field = element('#editor-form').elements[name];
      field.value = value;
      field.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    fill('type', 'flight');
    await waitFor(() => element('[data-flight-lookup]'));
    fill('service', 'MF8179');
    fill('departureDate', '2026-08-11');
    fill('passenger', 'TEST/PASSENGER');
    fill('identity', 'P000001');
    fill('seat', '12A');
    fill('seatClass', 'Y');
    element('[data-flight-lookup]').click();
    await waitFor(() => finishTrack);
    const editor = element('#editor-form');
    assert.equal(editor.elements.originCode.value, 'PKX');
    assert.equal(editor.elements.destinationCode.value, 'XNN');
    assert.equal(element('[data-flight-track-play]'), null);
    editor.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(server.records().length, 1);
    finishTrack();
    const savedFlight = await waitFor(() => server.records().find(record => record.service === 'MF8179'));
    assert.equal(savedFlight.aircraftRegistration, 'B-5846');
    assert.deepEqual(savedFlight.flightTrack.segments, domesticCoordinates);
    assert.deepEqual(requests.slice(1), [
      { name: 'getFlightStatus', arguments: { fnum: 'MF8179', date: '2026-08-11' } },
      { name: 'getAircraftRotation', arguments: { fnum: 'MF8179', date: '2026-08-11', dep: 'PKX', arr: 'XNN' } },
      { name: 'getFlightTrackLine', arguments: { flightStr: domesticFlightStr } },
    ]);
    assert.equal(connections, 2);
    await waitFor(() => !element('dialog'));
    element(`[data-action="view"][data-id="${savedFlight.id}"]`).click();
    const labels = await waitFor(() => element('[data-flight-track-labels]'));
    assert.deepEqual([...labels.querySelectorAll('.route-city.along-route text')].map(label => label.textContent), ['北京', '西宁']);
    assert.ok([...labels.querySelectorAll('.route-province text')].some(label => label.textContent === '山西'));
    element('[data-flight-track-play]').click();
    const domesticCenter = longitudeCenter(domesticCoordinates.flat().map(point => point[0]));
    assert.equal(element('[data-route-terminator]').getAttribute('d'),
      solarTerminator(Date.parse('2026-08-11T10:05:00Z'), domesticCenter).boundary);
    element('[data-action=edit]').click();
    await waitFor(() => element('[data-remove-flight-track]:not(:disabled)'));
    element('[data-remove-flight-track]').click();
    element('#editor-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => !element('dialog'));
    const updated = server.records().find(record => record.id === savedFlight.id);
    assert.equal(updated.flightTrack, undefined);
    assert.equal(updated.aircraftRegistration, 'B-5846');
    assert.equal(requests.length, 4);
    element(`[data-action="view"][data-id="${updated.id}"]`).click();
    await waitFor(() => element('.ticket-detail-modal'));
    assert.equal(element('[data-flight-track]'), null);
  } finally {
    window.dispatchEvent(new window.Event('offline'));
    window.close();
  }
});
