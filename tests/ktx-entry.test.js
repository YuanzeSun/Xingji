import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { indexedDB } from 'fake-indexeddb';
import { prepareCloud } from './helpers/cloud.js';
import { calendarDate } from '../src/journey-date.js';
import { scheduledJourneyTiming } from '../src/journey-duration.js';
import { projectPoint } from '../src/geo.js';
import { railwayGeometry, savedRailwayNetwork } from '../src/railway-network.js';
import { journeyStatistics } from '../src/statistics-model.js';
import { lookupKtxTimes } from '../src/ktx-lookup.js';

test('KTX paper tickets generate their ride segment only on save, even without departure time', async () => {
  const dom = new JSDOM('<div id="app"></div><div id="modal-root"></div><div id="toast-root"></div>',
    { url: 'http://localhost/#archive', pretendToBeVisual: true });
  const { window } = dom;
  for (const key of ['window', 'document', 'location', 'history', 'sessionStorage', 'FormData', 'Image', 'navigator']) {
    Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true });
  }
  Object.defineProperty(globalThis, 'indexedDB', { value: indexedDB, configurable: true });
  window.scrollTo = () => {};
  window.HTMLCanvasElement.prototype.getContext = () => null;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const server = await prepareCloud([], { profile: {
    chineseName: '示例旅客', documents: [{ id: 'id', type: 'national-id', number: '000000200001011234' }]
  } });
  const lookups = [];
  globalThis.fetch = (input, options) => {
    const url = new URL(input);
    if (url.hostname !== 'openapis.korail.com') return server.fetch(input, options);
    lookups.push(url);
    const row = { run_ymd: '20241228', trn_no: '00021' };
    return Promise.resolve(Response.json({ response: { body: { items: { item: [
      { ...row, stn_nm: '행신', trn_run_sn: '1', trn_dptre_dt: '2024-12-28 08:30:00.0' },
      { ...row, stn_nm: '서울', trn_run_sn: '2', trn_dptre_dt: '2024-12-28 08:59:00.0' },
      { ...row, stn_nm: '부산', trn_run_sn: '5', trn_arvl_dt: '2024-12-28 11:22:00.0' }
    ] } } } }));
  };
  const form = () => document.querySelector('#editor-form');
  const wait = async check => {
    for (let attempt = 0; attempt < 300; attempt++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail(form()?.querySelector('#editor-error')?.textContent || 'KTX editor did not settle');
  };
  const fill = (control, value) => {
    assert.ok(control);
    control.value = value;
    control.dispatchEvent(new window.InputEvent('input', { bubbles: true }));
  };
  const submit = () => form().dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  try {
    await import('../src/app.js');
    const entry = () => document.querySelector('[data-action="new"][data-type="rail"]:not(:disabled)');
    await wait(entry);
    entry().click();
    await wait(form);
    assert.equal(form().elements.passenger.value, '示例旅客');
    fill(form().elements.template, 'rail-ktx');
    fill(form().elements.template, 'rail-receipt');
    assert.equal(form().elements.passenger.value, '示例旅客');
    assert.equal(form().elements.identity.value, '000000200001011234');
    fill(form().elements.template, 'rail-ktx');
    assert.equal(form().querySelector('[data-rail-lookup], [data-code-editor], [data-rail-receipt], [data-rail-route-editor]'), null);
    assert.equal(form().elements.departureTime.required, false);
    assert.equal(form().elements.identity, undefined);
    assert.equal(form().elements.passenger, undefined);
    assert.deepEqual(Array.from(form().elements.seatClass.options, option => option.value), ['', '二等座', '一等座']);
    fill(form().elements.seatClass, '一等座');
    assert.match(form().querySelector('#editor-preview svg[data-ktx-paper]').textContent, /우등실/);
    form().querySelector('[data-ktx-lookup]').click();
    await wait(() => form().querySelector('[data-ktx-status]').textContent.includes('填写车次'));
    assert.equal(lookups.length, 0);
    for (const [name, value] of Object.entries({
      service: '21', origin: '서울', destination: 'Busan', departureDate: '2024-12-28', seat: '8a', seatClass: '二等座', price: '59800'
    })) fill(form().elements[name], value);
    const paper = form().querySelector('#editor-preview svg[data-ktx-paper]');
    assert.match(paper.textContent, /열 차 승 차 권.*서울.*부산.*21 열차/s);
    assert.match(paper.textContent, /59,800원/);
    assert.match(paper.textContent, /일반실/);
    assert.equal(server.records().length, 0);
    submit();
    await wait(() => !form() && server.records().length === 1);

    const [record] = server.records();
    assert.equal(record.service, 'KTX 21');
    assert.equal(calendarDate(record.departureDate), '2024-12-28');
    assert.equal(record.departureZone, 'Asia/Seoul');
    for (const field of ['passenger', 'identity']) {
      assert.equal(Object.hasOwn(record, field), false);
      assert.equal(Object.hasOwn(record.fieldSources, field), false);
    }
    assert.equal(record.seatClass, '二等座');
    assert.equal(record.seat, '8A');
    assert.equal(record.price, '59800');
    assert.equal(record.railMileage, '417.4');
    assert.equal(record.departureTime, '');
    assert.equal(lookups.length, 0);
    assert.deepEqual(record.railRoute.stops.map(stop => stop.name), ['首尔', '釜山']);
    assert.deepEqual(record.railRoute.segments[0][0], record.railRoute.stops[0].coordinates);
    assert.equal(record.railJourney, '');
    const map = railwayGeometry(savedRailwayNetwork([record]));
    assert.ok(map.trackPath.includes(projectPoint(record.railRoute.stops[0].coordinates)[0].toFixed(6)));
    const stats = journeyStatistics([record], { year: 'all' }, '2026-12-31');
    assert.equal(stats.fares.rail.cents, 0);
    assert.equal(stats.fares.railKrw.cents, 5_980_000);
    assert.equal(stats.countries[0].code, 'KR');

    document.querySelector('[data-action="view"][data-id="' + record.id + '"]').click();
    await wait(() => document.querySelector('dialog [data-action="edit"]'));
    await wait(() => document.querySelector('.rail-route-caption')?.textContent.includes('417.4 km'));
    assert.equal(document.querySelector('dialog [data-detail-field="passenger"]'), null);
    document.querySelector('dialog [data-action="edit"]').click();
    await wait(form);
    assert.equal(form().elements.seatClass.value, '二等座');
    fill(form().elements.departureTime, '08:58');
    form().querySelector('[data-ktx-lookup]').click();
    await wait(() => form().querySelector('[data-ktx-status]').textContent.includes('已补全到达日期、到达时间'));
    assert.equal(form().elements.departureTime.value, '08:58');
    assert.equal(form().elements.arrivalTime.value, '11:22');
    assert.equal(lookups.length, 1);
    assert.equal(lookups[0].searchParams.get('cond[trn_no::EQ]'), '00021');
    submit();
    await wait(() => !form() && server.records()[0].arrivalTime === '11:22');
    const updated = server.records()[0];
    assert.deepEqual(updated.railRoute, record.railRoute);
    assert.equal(updated.fieldSources.arrivalTime, 'korail');
    assert.equal(updated.fieldSources.departureTime, 'manual');
    const { departure, arrival } = scheduledJourneyTiming(updated);
    assert.equal((arrival - departure) / 60_000, 144);
    assert.equal(new Date(departure).toISOString(), '2024-12-27T23:58:00.000Z');
  } finally {
    window.dispatchEvent(new window.Event('offline'));
    dom.window.close();
  }
});

test('Korail planned times require the selected boarding and alighting stations', async () => {
  const record = { type: 'rail', service: 'KTX 21', departureDate: '2024-12-28', origin: '首尔', destination: '釜山' };
  const fetcher = async url => {
    const actual = url.pathname.endsWith('travelerTrainRunInfo');
    return Response.json({ response: { body: { items: { item: actual ? [] : [{
      run_ymd: '20241228', trn_no: '00021', dptre_stn_nm: '행신', arvl_stn_nm: '부산',
      trn_plan_dptre_dt: '2024-12-28 08:30:00.0', trn_plan_arvl_dt: '2024-12-28 11:16:00.0'
    }] } } } });
  };
  assert.equal(await lookupKtxTimes(record, { fetcher }), undefined);
  assert.deepEqual(await lookupKtxTimes({ ...record, origin: '幸信' }, { fetcher }), {
    kind: '计划时刻', day: '2024-12-28', departureTime: '08:30', arrivalTime: '11:16', arrivalDayOffset: 0
  });
});
