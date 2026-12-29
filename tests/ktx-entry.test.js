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
    fill(form().elements.template, 'rail-ktx');
    assert.equal(form().querySelector('[data-rail-lookup], [data-code-editor], [data-rail-receipt], [data-rail-route-editor]'), null);
    assert.equal(form().elements.departureTime.required, false);
    assert.equal(form().elements.identity, undefined);
    for (const [name, value] of Object.entries({
      service: '21', origin: '서울', destination: 'Busan', departureDate: '2026-12-28', seat: '8a', price: '59800'
    })) fill(form().elements[name], value);
    const paper = form().querySelector('#editor-preview svg[data-ktx-paper]');
    assert.match(paper.textContent, /열차승차권.*서울.*부산.*21 열차/s);
    assert.match(paper.textContent, /59,800원/);
    assert.equal(server.records().length, 0);
    submit();
    await wait(() => !form() && server.records().length === 1);

    const [record] = server.records();
    assert.equal(record.service, 'KTX 21');
    assert.equal(calendarDate(record.departureDate), '2026-12-28');
    assert.equal(record.departureZone, 'Asia/Seoul');
    assert.equal(record.identity, '');
    assert.equal(record.seat, '8A');
    assert.equal(record.price, '59800');
    assert.equal(record.railMileage, '417.4');
    assert.equal(record.departureTime, '');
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
    document.querySelector('dialog [data-action="edit"]').click();
    await wait(form);
    for (const [name, value] of Object.entries({ departureTime: '08:58', arrivalDayOffset: '0', arrivalTime: '11:16' })) {
      fill(form().elements[name], value);
    }
    submit();
    await wait(() => !form() && server.records()[0].arrivalTime === '11:16');
    const updated = server.records()[0];
    assert.deepEqual(updated.railRoute, record.railRoute);
    const { departure, arrival } = scheduledJourneyTiming(updated);
    assert.equal((arrival - departure) / 60_000, 138);
    assert.equal(new Date(departure).toISOString(), '2026-12-27T23:58:00.000Z');
  } finally {
    window.dispatchEvent(new window.Event('offline'));
    dom.window.close();
  }
});
