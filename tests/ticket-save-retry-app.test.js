import test from 'node:test';
import assert from 'node:assert/strict';
import { browser, until } from './helpers/d1-app.js';
import { prepareCloud } from './helpers/cloud.js';
import { createRecord } from '../src/model.js';

test('an open ticket can retry saving after network failures without losing the draft', async () => {
  const window = browser();
  const record = createRecord({
    id: 'retry-ticket', service: 'G22', origin: '北京南', destination: '南京南',
    departureDate: '2026-11-18', departureTime: '08:00', passenger: '示例旅客',
    carriage: '05', seat: '08F', seatClass: '二等座'
  });
  const server = await prepareCloud([record]);
  const select = selector => document.querySelector(selector);
  try {
    await import('../src/app.js');
    await until(() => select('[data-page="archive"]'));
    select('[data-page="archive"]').click();
    await until(() => select('[data-action="view"][data-id="retry-ticket"]'));
    select('[data-action="view"][data-id="retry-ticket"]').click();
    await until(() => select('[data-action="edit"]')?.disabled === false);
    select('[data-action="edit"]').click();
    await until(() => select('#editor-form'));
    const form = select('#editor-form'), button = form.querySelector('[type="submit"]');
    const seat = form.elements.seat;
    seat.value = '09F';
    seat.dispatchEvent(new window.Event('input', { bubbles: true }));

    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    window.dispatchEvent(new window.Event('offline'));
    assert.equal(button.disabled, false);
    button.click();
    await until(() => !form.dataset.pending && select('#editor-error').textContent.includes('修改未提交'));
    assert.equal(seat.value, '09F');
    assert.equal(server.records()[0].seat, '08F');

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    server.available = false;
    const callsBeforeFailure = server.calls.length;
    button.click();
    await until(() => server.calls.length > callsBeforeFailure && !form.dataset.pending);
    assert.equal(select('#editor-form'), form);
    assert.equal(seat.value, '09F');
    assert.equal(button.disabled, false);
    assert.equal(select('[data-action="new"]').disabled, true);
    assert.equal(server.records()[0].seat, '08F');

    server.available = true;
    button.click();
    await until(() => !select('#editor-form'));
    assert.deepEqual(server.records().map(({ id, seat }) => [id, seat]), [['retry-ticket', '09F']]);
    assert.equal(server.calls.filter(({ method }) => method === 'PATCH').length, 1);
  } finally {
    window.close();
  }
});
