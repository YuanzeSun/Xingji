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
import { lookupKtxSchedule } from '../src/ktx-lookup.js';
import { validateRecord } from '../src/model.js';
import { fullBackup, readFullBackup } from '../src/archive-backup.js';

const train = { run_ymd: '20241228', trn_no: '00021' };
const plan = {
  ...train, dptre_stn_nm: '행신', arvl_stn_nm: '부산', dptre_stn_cd: '3900361', arvl_stn_cd: '3900114',
  trn_plan_dptre_dt: '2024-12-28 08:30:00.0', trn_plan_arvl_dt: '2024-12-28 11:16:00.0'
};
const stations = ['행신', '서울', '대전', '동대구', '부산'].map((stn_nm, i) => ({
  ...train, stn_nm, stn_cd: ['3900361', '3900023', '3900073', '3900096', '3900114'][i],
  trn_run_sn: String(i + 1), stop_se_cd: i === 0 ? '01' : i === 4 ? '05' : '11', mrnt_nm: '경부선',
  trn_dptre_dt: '2024-12-28 08:59:00.0', trn_arvl_dt: '2024-12-28 11:22:00.0'
})).reverse();
const response = item => Response.json({ response: { body: { items: { item } } } });
const isPlan = url => url.pathname.endsWith('travelerTrainRunPlan');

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
    return Promise.resolve(response(isPlan(url) ? plan : stations));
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
    for (const name of ['departureTime', 'arrivalDayOffset', 'arrivalTime']) assert.equal(form().elements[name], undefined);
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
    for (const name of ['departureTime', 'arrivalDayOffset', 'arrivalTime']) assert.equal(form().elements[name], undefined);
    form().querySelector('[data-ktx-lookup]').click();
    await wait(() => form().querySelector('.ktx-stops'));
    assert.match(form().querySelector('[data-ktx-schedule]').textContent, /京釜线.*幸信 · 08:30.*釜山 · 11:16/);
    assert.match(form().querySelector('#editor-preview svg').textContent, /11:16/);
    assert.doesNotMatch(form().querySelector('#editor-preview svg').textContent, /08:30|08:59|11:22/);
    form().querySelector('[data-ktx-lookup]').click();
    await wait(() => form().querySelector('[data-ktx-status]').textContent.includes('无变化'));
    assert.equal(lookups.length, 4);
    assert.equal(lookups[0].searchParams.get('cond[trn_no::EQ]'), '00021');
    submit();
    await wait(() => !form() && server.records()[0].arrivalTime === '11:16');
    const updated = server.records()[0];
    assert.deepEqual(updated.railRoute.segments, record.railRoute.segments);
    assert.deepEqual(updated.railRoute.stops.map(stop => stop.name), ['首尔', '大田', '东大邱', '釜山']);
    assert.deepEqual(updated.ktxSchedule, {
      service: 'KTX 21', day: '2024-12-28', start: '행신', end: '부산', intermediateStops: ['서울', '대전', '동대구'],
      line: '경부선', startTime: '08:30', endTime: '11:16', endDayOffset: 0
    });
    const backup = JSON.stringify(fullBackup([updated]));
    assert.doesNotMatch(backup, /2024-12-28 (08:59|11:22)|trn_run_sn|3900361|trn_arvl_dt|trn_dptre_dt|actualDepartureTime|actualArrivalTime/);
    assert.deepEqual(readFullBackup(JSON.parse(backup)).records[0].ktxSchedule, updated.ktxSchedule);
    assert.equal(updated.fieldSources.ktxSchedule, 'korail');
    assert.equal(updated.fieldSources.arrivalTime, 'korail');
    assert.equal(updated.departureTime, '');
    assert.equal(updated.fieldSources.departureTime, undefined);
    assert.equal(validateRecord({ ...updated, departureTime: '08:59' }).departureTime, '');
    const fullRide = validateRecord({ ...updated, origin: '幸信', originCode: '', railRoute: '' });
    const { departure, arrival } = scheduledJourneyTiming(fullRide);
    assert.equal((arrival - departure) / 60_000, 166);
    assert.equal(new Date(departure).toISOString(), '2024-12-27T23:30:00.000Z');
    assert.equal(validateRecord({ ...updated, service: 'KTX 23' }).ktxSchedule, undefined);
    document.querySelector('[data-action="view"][data-id="' + record.id + '"]').click();
    await wait(() => document.querySelector('dialog .ktx-stops'));
    assert.deepEqual(Array.from(document.querySelectorAll('dialog .ktx-stops li'), li => li.textContent),
      ['幸信', '首尔上车', '大田', '东大邱', '釜山下车']);
    document.querySelector('dialog [data-action="edit"]').click();
    await wait(form);
    assert.ok(form().querySelector('.ktx-stops'));
    fill(form().elements.destination, '大田');
    assert.equal(form().querySelector('.ktx-stops'), null);
    assert.doesNotMatch(form().querySelector('#editor-preview svg').textContent, /11:16/);
  } finally {
    window.dispatchEvent(new window.Event('offline'));
    dom.window.close();
  }
});

test('Korail keeps partial plans separate from confirmed stops and rejects conflicting segments', async () => {
  const record = { service: '21', departureDate: '2024-12-28', origin: '首尔', destination: '釜山' };
  const lookup = (data, rows, trip = record) => lookupKtxSchedule(trip, {
    fetcher: async url => response(isPlan(url) ? data : rows), now: Date.parse('2024-12-30')
  });
  const planOnly = await lookupKtxSchedule(record, {
    fetcher: async url => { assert.ok(isPlan(url)); return response(plan); }, now: Date.parse('2024-12-27T15:30Z')
  });
  assert.equal(planOnly.intermediateStops, undefined);
  assert.equal(planOnly.startTime, '08:30');
  const stopsOnly = await lookup([], stations);
  assert.deepEqual(stopsOnly.intermediateStops, ['서울', '대전', '동대구']);
  assert.equal(stopsOnly.startTime, undefined);
  assert.equal(stopsOnly.endTime, undefined);
  assert.equal(await lookup(plan, stations, { ...record, origin: '光明' }), undefined);
  assert.equal((await lookup(plan, stations.slice(1))).intermediateStops, undefined);
  const complete = await lookup(plan, stations);
  assert.deepEqual(await lookup(plan, [], { ...record, ktxSchedule: complete }), complete);
  assert.equal(await lookup({ ...plan, run_ymd: '20241229' }, []), undefined);
  await assert.rejects(lookup({ ...plan, arvl_stn_cd: '3900000' }, stations), /首末站不一致/);
});
