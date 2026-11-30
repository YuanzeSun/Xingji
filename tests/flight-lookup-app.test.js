import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { indexedDB } from 'fake-indexeddb';
import { prepareCloud } from './helpers/cloud.js';

test('the editor fills a flight through the provider, preserves private input and saves the selected schedule and attribution', async () => {
  const dom = new JSDOM('<div id="app"></div><div id="modal-root"></div><div id="toast-root"></div>', { url: 'http://localhost/#archive', pretendToBeVisual: true }), { window } = dom;
  Object.defineProperty(window.navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0) Chrome/142.0' });
  for (const key of ['window', 'document', 'location', 'history', 'sessionStorage', 'FormData', 'Image']) Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true }); Object.defineProperty(globalThis, 'indexedDB', { value: indexedDB, configurable: true });
  window.scrollTo = () => {}; window.HTMLDialogElement.prototype.showModal = function() { this.open = true; }; window.HTMLDialogElement.prototype.close = function() { this.open = false; }; globalThis.confirm = () => true;
  const server = await prepareCloud([], { flightMcpKey: 'fixture-key-only' }), providerCalls = [];
  const flightStr = 'CA181_PEK_HND_2026-07-31_0';
  const legKeys = 'CA181_PEK_KIX_2026-07-31_0;CA181_KIX_HND_2026-07-31_0';
  const trackRow = (dep, arr, coordinates) => ({ fnum: 'CA181', dep, arr, date: '2026-07-31_0', coordinates });
  globalThis.fetch = async (url, options = {}) => {
    if (!String(url).startsWith('https://c-gw.variflight.com/')) return server.fetch(url, options);
    const message = JSON.parse(options.body); providerCalls.push(message);
    if (message.method === 'notifications/initialized') return new Response(null, { status: 202 });
    const result = message.method === 'initialize' ? { protocolVersion: '2025-03-26' } :
      message.params.name === 'getFlightTrackLine' ? { structuredContent: { kind: 'collection',
        items: message.params.arguments.flightStr === legKeys ? [
          trackRow('KIX', 'HND', '35.55,139.78;35.1,137;34.43,135.24'),
          trackRow('PEK', 'KIX', '40.08,116.59;37.1,125;34.43,135.24'),
        ] : [trackRow('PEK', 'HND', '40.08,116.59;35.55,139.78')],
      }} : { structuredContent: { kind: 'collection', items: [{ FlightNo: 'CA181', FlightDepcode: 'PEK', FlightArrcode: 'HND', FlightDeptimePlanDate: '2026-07-31 23:45:00', FlightArrtimePlanDate: '2026-07-31T18:50:00Z', FlightDeptimeDate: '2026-07-31T16:15:00Z', FlightArrtimeDate: '2026-07-31T19:15:00Z', distance: 2100, LegFlag: '0', StopFlag: '1', StopAirportCode: 'KIX', FlightCompany: '中国国际航空', FlightDepTerminal: 'T3', FlightTerminal: 'T2', BoardGate: 'E12', scheduledBoardingTime: '2026-07-31 23:05:00', aircraftNumber: 'B306R', aircraftType: '空客', miniAirplaneModels: 'A330-343', generic: 'A333' }] } };
    return Response.json({ id: message.id, result }, { headers: { 'Mcp-Session-Id': 'fixture-session' } });
  };
  const wait = async fn => { for (let i = 0; i < 250; i++) { if (await fn()) return; await new Promise(resolve => setTimeout(resolve, 5)); } assert.fail('Flight lookup did not settle'); };
  const fill = (name, value) => { const input = document.querySelector(`#editor-form [name="${name}"]`); input.value = value; input.dispatchEvent(new window.Event('input', { bubbles: true })); };
  const submit = () => document.querySelector('#editor-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  try {
    const db = await import('../src/db.js'); await import('../src/app.js'); await wait(() => document.querySelector('[data-action=new]:not(:disabled)'));
    document.querySelector('[data-action=new]').click(); await wait(() => document.querySelector('#editor-form'));
    fill('type', 'flight'); assert.ok(document.querySelector('.flight-lookup'));
    assert.match(document.querySelector('.flight-lookup-note').textContent, /可能有误.*航旅纵横/);
    fill('service', 'CA181'); fill('departureDate', '2026-07-31'); fill('passenger', 'LI/MING'); fill('identity', 'P000001'); fill('seat', '24K'); fill('seatClass', 'Y'); fill('price', '580'); fill('pnr', 'ABC123'); fill('aircraftRegistration', 'B-0001');
    const flightDates = ['arrivalDayOffset', 'actualDepartureDayOffset', 'actualArrivalDayOffset'];
    const dateOffset = key => document.querySelector(`[name="${key}"]`).value;
    for (const key of flightDates) assert.equal(dateOffset(key), '');
    fill('actualDepartureTime', '00:15');
    assert.equal(providerCalls.length, 0);
    document.querySelector('[data-flight-lookup]').click(); await wait(() => document.querySelector('[data-flight-status]').textContent.includes('已带入飞行航迹'));
    const summary = document.querySelector('[data-flight-status]').textContent;
    assert.match(summary, /已补全.*出发机场.*到达机场.*计划起飞时间.*经停机场/);
    assert.doesNotMatch(summary, /飞机编号/);
    const apis = () => document.querySelector('[data-flight-apis]').textContent;
    await wait(() => apis().includes('getFlightTrackLine'));
    assert.equal(apis(), '本次调用接口：航班动态（getFlightStatus）、飞行航迹（getFlightTrackLine）');
    assert.equal(document.querySelector('[name=originCode]').value, 'PEK'); assert.equal(document.querySelector('[name=destinationCode]').value, 'HND');
    for (const key of flightDates) assert.equal(dateOffset(key), '1');
    assert.equal(document.querySelector('[name=departureTime]').value, '23:45'); assert.equal(document.querySelector('[name=arrivalTime]').value, '03:50');
    assert.equal(document.querySelector('[name=boardingTime]').value, '23:05');
    assert.equal(document.querySelector('[name=departureTerminal]').value, 'T3');
    assert.equal(document.querySelector('[name=arrivalTerminal]').value, 'T2');
    assert.equal(document.querySelector('[name=flightStopAirport]').value, '关西国际机场');
    assert.equal(document.querySelector('[data-flight-stop-source]').textContent, '飞常准');
    assert.equal(document.querySelector('[name=actualDepartureTime]').value,'00:15');assert.equal(document.querySelector('[name=actualArrivalTime]').value,'04:15');assert.equal(document.querySelector('[name=flightDistance]').value,'2100');
    assert.match(document.querySelector('[name=departureTime]').closest('.field').textContent,/计划起飞时间/);assert.equal(document.querySelector('[name=actualDepartureTime]').required,false);assert.equal(document.querySelector('[name=actualDepartureDayOffset]').tagName,'SELECT');
    for (const [key, side] of [['departureTime','出发地'],['boardingTime','出发地'],['arrivalTime','到达地'],
      ['actualDepartureTime','出发地'],['actualArrivalTime','到达地']]) {
      const input = document.querySelector(`[name="${key}"]`);
      const hint = document.getElementById(input.getAttribute('aria-describedby'));
      assert.equal(hint.textContent, side + '当地时间');
      assert.equal(hint.closest('.field'), input.closest('.field'));
    }
    assert.equal(document.querySelector('[name=aircraft]').value, 'A330-343'); assert.equal(document.querySelector('[name=gate]').value, 'E12');
    assert.equal(document.querySelector('[data-field-source="aircraft"]').textContent,'飞常准');assert.equal(document.querySelector('[data-field-source="passenger"]').textContent,'手动输入');
    assert.equal(document.querySelector('[name=passenger]').value, 'LI/MING'); assert.equal(document.querySelector('[name=price]').value, '580'); assert.equal(document.querySelector('[name=aircraftRegistration]').value, 'B-0001');
    assert.equal(document.querySelector('#city-reference'),null);
    assert.match(document.querySelector('#editor-preview').textContent, /A330-343/);
    document.querySelector('[data-flight-lookup]').click(); await wait(() => document.querySelector('[data-flight-status]').textContent.includes('均已填写'));
    assert.equal(apis(), '');
    assert.deepEqual(providerCalls.filter(call => call.method === 'tools/call').map(call => call.params), [
      { name: 'getFlightStatus', arguments: { fnum: 'CA181', date: '2026-07-31' } },
      { name: 'getFlightTrackLine', arguments: { flightStr } },
      { name: 'getFlightTrackLine', arguments: { flightStr: legKeys } },
    ]);
    submit(); await wait(() => !document.querySelector('dialog'));
    const saved = (await db.get('records', []))[0];
    assert.equal(Object.hasOwn(saved, 'orderNumber'), false);
    assert.equal(saved.departureZone,'Asia/Shanghai');assert.equal(saved.arrivalZone,'Asia/Tokyo');
    assert.equal(saved.departureTime, '23:45'); assert.equal(saved.arrivalTime, '03:50'); assert.equal(saved.seat, '24K'); assert.equal(saved.pnr, 'ABC123');
    assert.equal(saved.actualDepartureTime,'00:15');assert.equal(saved.actualArrivalTime,'04:15');assert.equal(saved.flightDistance,'2100');assert.equal(saved.fieldSources.actualDepartureTime,'manual');
    for (const key of flightDates) {
      assert.equal(saved[key], 1);
      assert.equal(saved.fieldSources[key], 'variflight');
    }
    assert.equal(saved.fieldSources.departureTime,'variflight');assert.equal(saved.fieldSources.passenger,'manual');
    assert.equal(saved.fieldSources.boardingTime,'variflight');
    assert.equal(saved.boardingDayOffset, 0);
    assert.equal(saved.lookupValues.boardingDayOffset, 0);
    assert.equal(saved.flightStop.airport, 'KIX');
    assert.equal(saved.fieldSources.flightStop, 'variflight');
    assert.equal(saved.flightTrack.flightStr, flightStr);
    assert.deepEqual(saved.flightTrack.segments, [
      [[116.59, 40.08], [125, 37.1], [135.24, 34.43]],
      [[135.24, 34.43], [137, 35.1], [139.78, 35.55]],
    ]);
    assert.ok(saved.sources.some(source => source.kind === 'flight-lookup')); assert.ok(saved.sources.some(source => source.kind === 'manual'));
    assert.equal(JSON.stringify(saved).includes('fixture-key-only'), false);
    document.querySelector('[data-action=\"navigate\"][data-page=\"archive\"]').click();await wait(()=>document.querySelector('[data-action=\"view\"]'));document.querySelector('[data-action=\"view\"]').click();await wait(()=>document.querySelector('[data-ticket-detail=journey] .detail-grid'));
    assert.match(document.querySelector('[data-detail-field=origin]').textContent, /北京首都国际机场.*PEK.*T3/);
    assert.match(document.querySelector('[data-detail-field=destination]').textContent, /东京羽田机场.*HND.*T2/);
    assert.equal(document.querySelector('[data-detail-field=originCity], [data-detail-field=destinationCity]'), null);
    const timeline = document.querySelector('[data-flight-time-comparison]');
    assert.match(timeline.querySelector('.planned').textContent, /23:45[\s\S]*03:50/);
    assert.match(timeline.querySelector('.actual').textContent, /00:15[\s\S]*04:15/);
    assert.equal(timeline.querySelector('.actual .flight-timing-boarding').textContent, '登机 23:05');
    assert.match(timeline.textContent, /起飞较计划晚 30 分钟[\s\S]*落地较计划晚 25 分钟[\s\S]*在途较计划少用 5 分钟/);
    assert.doesNotMatch(document.querySelector('.detail-preview').textContent,/00:15|04:15/);
    assert.equal(document.querySelector('[data-detail-field=flightStop] dd').textContent, '关西国际机场（KIX）');
    document.querySelector('[data-action="edit"]').click(); await wait(() => document.querySelector('#editor-form'));
    const airport = document.querySelector('[name=flightStopAirport]');
    assert.equal(airport.value, '关西国际机场');
    fill('flightStopAirport', 'PVG、KIX');
    submit();
    assert.equal(airport.getAttribute('aria-invalid'), 'true');
    assert.match(document.querySelector('#editor-error').textContent, /请选择一个经停机场/);
    fill('flightStopAirport', 'PEK');
    submit();
    assert.match(document.querySelector('#editor-error').textContent, /经停机场须与出发和到达机场不同/);
    fill('flightStopAirport', 'PVG');
    airport.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(airport.value, '上海浦东国际机场');
    airport.focus();
    fill('flightStopAirport', '上海');
    const suggestions = airport.closest('.airport-picker').querySelector('[role=listbox]');
    assert.equal(suggestions.hidden, false);
    const pudong = [...suggestions.querySelectorAll('[role=option]')].find(option => option.textContent.includes('PVG'));
    assert.ok(pudong);
    pudong.click();
    assert.equal(suggestions.hidden, true);
    assert.equal(airport.value, '上海浦东国际机场');
    assert.equal(document.querySelector('[data-flight-stop-source]').textContent, '手动输入');
    submit(); await wait(() => !document.querySelector('dialog'));
    const corrected = (await db.get('records', []))[0];
    assert.equal(corrected.flightStop.airport, 'PVG');
    assert.equal(corrected.fieldSources.flightStop, 'manual');
    document.querySelector('[data-action="view"]').click(); await wait(() => document.querySelector('[data-action="edit"]:not(:disabled)'));
    assert.match(document.querySelector('[data-detail-field=flightStop]').textContent, /手动输入.*PVG/);
    document.querySelector('[data-action="edit"]').click(); await wait(() => document.querySelector('#editor-form'));
    fill('flightStopAirport', '');
    assert.equal(document.querySelector('[data-flight-stop-source]').hidden, true);
    const boardingDay = document.querySelector('[name=boardingDayOffset]');
    assert.equal(boardingDay.value, '0');
    fill('boardingTime', '23:15');
    assert.equal(boardingDay.value, '');
    fill('boardingDayOffset', '-1');
    fill('boardingTime', '23:20');
    assert.equal(boardingDay.value, '-1');
    submit(); await wait(() => !document.querySelector('dialog'));
    const cleared = (await db.get('records', []))[0];
    assert.equal(cleared.flightStop, undefined);
    assert.equal(cleared.fieldSources.flightStop, undefined);
    assert.equal(cleared.boardingDayOffset, -1);
    assert.equal(cleared.fieldSources.boardingDayOffset, 'manual');
    document.querySelector('[data-action="view"]').click();
    await wait(() => document.querySelector('[data-action="edit"]:not(:disabled)'));
    assert.equal(document.querySelector('[data-detail-field=flightStop]'), null);
  } finally { window.dispatchEvent(new window.Event('offline')); dom.window.close(); }
});
