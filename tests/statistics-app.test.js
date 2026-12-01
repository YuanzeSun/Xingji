import { applyStatisticsDate, bindTestDialogs } from './helpers/stat-date.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { indexedDB } from 'fake-indexeddb';
import { todayDate } from '../src/journey-date.js';
import { createRecord } from '../src/model.js';
import { prepareCloud } from './helpers/cloud.js';

test('statistics preserves its range and resumes the missing-data list after editing', async () => {
  const dom = new JSDOM('<div id="app"></div><div id="modal-root"></div><div id="toast-root"></div>', { url: 'http://localhost/#archive' }), { window } = dom;
  for (const key of ['window', 'document', 'location', 'history', 'sessionStorage', 'FormData', 'Image']) Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  Object.defineProperty(globalThis, 'indexedDB', { value: indexedDB, configurable: true }); window.scrollTo = () => {};
  bindTestDialogs(window);
  const train = { origin: '北京南', destination: '上海虹桥', service: 'G1', railTrainsets: 'CR400BF-B-5099',
    departureTime: '08:00', passenger: '测试旅客', carriage: '01', seat: '04A', seatClass: '二等座' };
  const rows = [
    createRecord({ ...train, departureDate: '2020-01-01' }),
    createRecord({ ...train, departureDate: '2021-01-01', service: 'G21', railMileage: '1318' }),
    createRecord({ type: 'flight', template: 'air-boarding-pass', service: 'CA181', origin: 'PEK', destination: 'HND', departureDate: '2024-01-01', aircraft: '实验机型 <X>' }),
    createRecord({ departureDate: '2200-01-01' })
  ];
  const server = await prepareCloud(rows);
  const wait = async fn => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise(resolve => setTimeout(resolve, 5)); } assert.fail('Statistics page did not settle'); };
  const click = page => document.querySelector(`[data-action="navigate"][data-page="${page}"]`).click();
  const counts = () => Array.from(document.querySelectorAll('.statistics-journey-card'), card =>
    Array.from(card.querySelectorAll('dl > div:nth-child(-n+2) strong'), value => value.textContent));
  try {
    await import('../src/app.js'); await wait(() => document.querySelector('[data-page="statistics"]'));
    click('statistics'); await wait(() => document.querySelector('.statistics-journey-metrics'));
    await wait(() => document.querySelector('.sync-button')?.textContent.includes('已同步'));
    assert.equal(location.hash, '#statistics'); assert.deepEqual(counts(), [['2 次', '2 个'], ['1 班', '2 个']]);
    const missingMileage = document.querySelector('[data-stat-missing="railMileage"]');
    assert.equal(missingMileage.textContent, '1 / 2');
    missingMileage.click();
    let missingDialog = document.querySelector('.related-tickets-dialog');
    assert.equal(missingDialog.querySelector('h2').textContent, '缺少铁路里程');
    assert.deepEqual([...missingDialog.querySelectorAll('[data-action="edit"]')].map(button => button.dataset.id), [rows[0].id]);
    missingDialog.querySelector('[data-action="edit"]').click();
    await wait(() => document.querySelector('#editor-form'));
    assert.equal(document.querySelector('#editor-form').elements.service.value, 'G1');
    assert.equal(document.activeElement.name, 'railMileage');
    assert.equal(document.querySelector('.related-tickets-dialog'), null);
    document.querySelector('.ticket-editor-modal [data-action="close-modal"]').click();
    await wait(() => document.querySelector('.related-tickets-dialog[open]'));
    assert.equal(document.activeElement.dataset.id, rows[0].id);
    document.querySelector('.related-tickets-dialog [data-close-related]').click();
    document.querySelector('[data-stat-missing="railLines"]').click();
    missingDialog = document.querySelector('.related-tickets-dialog[open]');
    assert.deepEqual([...missingDialog.querySelectorAll('[data-action="edit"]')].map(ticket => ticket.dataset.id), [rows[1].id, rows[0].id]);
    missingDialog.querySelector('[data-action="edit"]').click();
    assert.ok(document.activeElement.hasAttribute('data-rail-lookup'));
    document.querySelector('.ticket-editor-modal [data-action="close-modal"]').click();
    await wait(() => document.querySelector('.related-tickets-dialog[open]'));
    assert.equal(document.activeElement.dataset.id, rows[1].id);
    document.querySelector('.related-tickets-dialog [data-close-related]').click();
    const repeats = document.querySelector('[data-stat-repeated="rail"]');
    repeats.querySelector('summary').click();
    repeats.querySelector('[data-action="view"]').click();
    await wait(() => document.querySelector('.ticket-detail-modal'));
    assert.equal(document.querySelector('.ticket-detail-modal .heading-service').textContent, 'G21');
    document.querySelector('.ticket-detail-modal [data-action="close-modal"]').click();
    await wait(() => !document.querySelector('.ticket-detail-modal'));
    assert.equal(repeats.querySelector('details').open, true);
    const unidentified = document.querySelector('.statistics-unidentified');
    unidentified.querySelector('summary').click();
    const editFlight = unidentified.querySelector('[data-action="edit"]');
    assert.equal(editFlight.dataset.id, rows[2].id);
    assert.equal(editFlight.disabled, false);
    editFlight.focus();
    editFlight.click();
    await wait(() => document.querySelector('#editor-form'));
    assert.equal(document.querySelector('#editor-form').elements.service.value, 'CA181');
    assert.equal(document.querySelector('#editor-form').elements.aircraft.value, '实验机型 <X>');
    document.querySelector('.ticket-editor-modal [data-action="close-modal"]').click();
    await wait(() => !document.querySelector('#editor-form'));
    assert.equal(unidentified.open, true);
    assert.equal(document.activeElement, editFlight);
    const from = document.querySelector('[data-stat-from]');
    from.click();
    const dialog = document.querySelector('.statistics-date-dialog');
    const date = dialog.querySelector('input[type="date"]');
    assert.equal(date.value, '');
    assert.equal(date.max, todayDate());
    date.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(dialog.open, true);
    assert.equal(from.textContent, '不限');
    assert.deepEqual(counts(), [['2 次', '2 个'], ['1 班', '2 个']]);
    dialog.querySelector('[data-cancel-date]').click();
    assert.equal(from.textContent, '不限');
    const end = document.querySelector('[data-stat-to]');
    end.click();
    const endForm = document.querySelector('.statistics-date-dialog form');
    endForm.elements.date.value = '2200-01-01';
    assert.equal(endForm.checkValidity(), false);
    endForm.querySelector('[data-clear-date]').click();
    assert.equal(document.querySelector('[data-stat-to]').textContent, todayDate());
    applyStatisticsDate(document, '[data-stat-from]', '2024-01-01');
    assert.deepEqual(counts(), [['0 次', '0 个'], ['1 班', '2 个']]);
    assert.equal(document.querySelector('[data-stat-missing="railMileage"], [data-stat-missing="railTravelTime"]'), null);
    for (const metric of ['flightMileage', 'flightTravelTime', 'flightFare']) {
      const button = document.querySelector(`[data-stat-missing="${metric}"]`);
      button.click();
      missingDialog = document.querySelector('.related-tickets-dialog');
      assert.deepEqual([...missingDialog.querySelectorAll('[data-action="edit"]')].map(ticket => ticket.dataset.id), [rows[2].id]);
      missingDialog.querySelector('[data-close-related]').click();
      assert.equal(document.activeElement, button);
    }
    click('archive'); await wait(() => document.querySelector('.ticket-grid'));
    click('statistics'); await wait(() => document.querySelector('.statistics-journey-metrics'));
    assert.equal(document.querySelector('[data-stat-from]').textContent, '2024-01-01');
    assert.equal(server.calls.some(call => ['POST', 'PATCH', 'DELETE'].includes(call.method)), false);
    assert.equal(server.records().length, 4);

    document.querySelector('[data-stat-reset]').click();
    document.querySelector('[data-stat-missing="railFare"]').click();
    const queue = () => document.querySelector('.related-tickets-dialog[open]');
    const waiting = () => [...queue().querySelectorAll('[data-action="edit"]')];
    assert.deepEqual(waiting().map(button => button.dataset.id), [rows[1].id, rows[0].id]);
    for (const [id, price] of [[rows[1].id, '200'], [rows[0].id, '100']]) {
      waiting()[0].click();
      const form = document.querySelector('#editor-form');
      assert.equal(document.activeElement, form.elements.price);
      form.elements.price.value = price;
      form.elements.price.dispatchEvent(new window.Event('input', { bubbles: true }));
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      await wait(queue);
      assert.equal(server.records().find(record => record.id === id).price, price);
      assert.ok(waiting().every(button => button.dataset.id !== id));
    }
    assert.match(queue().textContent, /此项已补齐/);
    assert.equal(document.querySelector('[data-stat-missing="railFare"]'), null);
    assert.equal(document.querySelector('[data-stat-complete="railFare"]').textContent, '2 / 2');
  } finally { window.dispatchEvent(new window.Event('offline')); dom.window.close(); }
});
