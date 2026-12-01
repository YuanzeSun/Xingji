import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { indexedDB } from 'fake-indexeddb';
import { createRecord } from '../src/model.js';
import { mountJourneyMap } from '../src/journey-map.js';
import { prepareCloud } from './helpers/cloud.js';
import { bindTestDialogs } from './helpers/stat-date.js';

test('the timeline and related map tickets omit names, and map tickets open the existing details', async () => {
  const dom = new JSDOM('<div id="app"></div><div id="modal-root"></div><div id="toast-root"></div>', { url: 'http://localhost/' });
  const { window } = dom;
  for (const key of ['window', 'document', 'location', 'history', 'sessionStorage', 'FormData']) Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  Object.defineProperty(globalThis, 'indexedDB', { value: indexedDB, configurable: true });
  window.scrollTo = () => {};
  bindTestDialogs(window);
  const wait = async fn => { for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 10)); } assert.fail('Journey UI did not settle'); };
  const click = selector => { const target = document.querySelector(selector); assert.ok(target, selector); target.click(); };
  const records = [
    createRecord({ id: 'a', origin: '清河', destination: '上海虹桥', service: 'G103', departureDate: '2025-08-16', passenger: '隐私中文旅客' }),
    createRecord({ id: 'b', type: 'flight', template: 'air-boarding-pass', origin: '首都国际', destination: '东京羽田', departureDate: '2026-01-01', service: 'CA181', passenger: 'PRIVATE ENGLISH NAME',
      flightTrack: { flightStr: 'CA181_PEK_HND_2026-01-01_0', queriedAt: '2026-01-01T12:00:00Z', segments: [[[116.59, 40.08], [126, 37.8], [139.78, 35.55]]] } })
  ];
  await prepareCloud(records);
  const db = await import('../src/db.js');
  await import('../src/app.js'); await wait(() => document.querySelector('[data-action="new"]')?.disabled === false);
  click('[data-ticket-view="list"]'); await wait(() => document.querySelector('.timeline'));
  assert.doesNotMatch(document.querySelector('.timeline').textContent, /隐私中文旅客|PRIVATE ENGLISH NAME/);
  click('[data-action="navigate"][data-page="map"]'); await wait(() => document.querySelector('.journey-map-canvas'));
  const routeCount = () => new Set([...document.querySelectorAll('.map-route')].map(route => route.dataset.mapRoute)).size;
  assert.equal(routeCount(), 1);
  assert.equal(document.querySelector('.map-route-panel'), null);
  assert.equal(document.querySelector('.map-unresolved'), null);
  const related = () => document.querySelector('.related-tickets-dialog[open]');
  const openDirectly = async (selector, service, keyboard = false) => {
    const route = document.querySelector(selector);
    assert.ok(route, selector);
    route.dispatchEvent(keyboard ? new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) : new window.MouseEvent('click', { bubbles: true }));
    assert.equal(related(), null);
    assert.equal(document.querySelector('.ticket-detail-modal .heading-service').textContent, service);
    click('.ticket-detail-modal [data-action=close-modal]');
    await wait(() => !document.querySelector('.ticket-detail-modal'));
    assert.equal(document.activeElement, route);
  };
  click('[data-map-layer="rail"]'); assert.equal(routeCount(), 2);
  await openDirectly('.map-route.rail', 'G103');
  click('[data-map-layer="flight"]'); assert.equal(routeCount(), 2);
  await openDirectly('.map-route.flight', 'CA181');
  click('[data-map-layer="flight-track"]'); assert.equal(routeCount(), 2);
  await openDirectly('.map-route.map-flight-track', 'CA181', true);
  click('[data-map-layer="airway"]');
  click('[data-map-layer="rail"]'); assert.equal(routeCount(), 1);
  document.querySelector('.map-route').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.ok(document.querySelector('.map-route.selected'));
  assert.doesNotMatch(related().textContent, /PRIVATE ENGLISH NAME/);
  assert.deepEqual([...related().querySelectorAll('[data-action=view]')].map(row => row.dataset.id), ['b']);
  click('.related-tickets-dialog [data-action=view]');
  await wait(() => document.querySelector('.ticket-detail-modal'));
  assert.equal(document.querySelector('.heading-service').textContent, 'CA181');
  click('.ticket-detail-modal [data-action=close-modal]');
  await wait(() => !document.querySelector('.ticket-detail-modal'));
  assert.equal(related().open, true);
  related().dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const map = document.querySelector('.journey-map-canvas');
  assert.equal(related(), null);
  assert.equal(document.activeElement, map);
  assert.equal(document.querySelector('.map-route.selected'), null);
  assert.equal(document.querySelector('.map-route.dimmed'), null);
  document.querySelector('[data-map-node="airport:PEK"]').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(related().querySelector('[data-action=view]').dataset.id, 'b');
  click('.related-tickets-dialog [data-close-related]');
  assert.equal(document.querySelector('.map-node.selected'), null);
  assert.deepEqual(await db.get('records'), records);
  dom.window.close();
});

test('an aggregated airline route overlays its saved tracks and lets a ticket select one', async t => {
  const dom = new JSDOM('<div id="map"></div>');
  const { window } = dom, previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { value: window, configurable: true });
  bindTestDialogs(window);
  const flight = (id, date, coordinates, extra = {}) => createRecord({
    id, type: 'flight', template: 'air-boarding-pass', origin: 'PEK', destination: 'HND',
    service: 'CA181', departureDate: date, ...extra,
    ...(coordinates && { flightTrack: {
      flightStr: `${extra.service || 'CA181'}_${extra.origin || 'PEK'}_${extra.destination || 'HND'}_${date}_0`,
      queriedAt: '2026-11-28T00:00:00Z', segments: [coordinates]
    } })
  });
  const rows = [
    flight('outbound-track', '2026-09-18', [[116.59, 40.08], [126, 37.8], [139.78, 35.55]], { aircraftRegistration: 'B-1234' }),
    flight('return-track', '2026-10-19', [[139.78, 35.55], [126, 40.8], [116.59, 40.08]], { origin: 'HND', destination: 'PEK', service: 'CA182' }),
    flight('without-track', '2026-10-23')
  ];
  const root = window.document.querySelector('#map');
  const options = { layers: ['airway'] };
  const dispose = mountJourneyMap(root, rows, { icon: () => '', options });
  t.after(() => {
    dispose();
    dom.window.close();
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  });
  const zoomIn = root.querySelector('[data-map-zoom="in"]');
  for (let i = 0; i < 35; i++) zoomIn.click();
  assert.equal(options.viewport.zoom, 100_000);
  assert.equal(root.querySelector('.map-waypoints'), null);
  root.querySelector('[data-map-fit]').click();
  root.querySelector('.map-route').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const dialog = root.querySelector('.related-tickets-dialog[open]');
  const trackButton = id => dialog.querySelector(`[data-compare-track="${id}"]`);
  for (let attempt = 0; attempt < 100 && trackButton('return-track').disabled; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(trackButton('return-track').disabled, false);
  assert.equal(trackButton('without-track'), null);
  assert.equal(dialog.querySelector('.related-ticket-no-track').textContent, '无航迹');
  assert.match(dialog.querySelector('[data-id="outbound-track"]').textContent, /B-1234/);
  const definition = id => {
    const href = dialog.querySelector(`[data-comparison-path="${id}"] use`).getAttribute('href');
    return dialog.querySelector(href).getAttribute('d');
  };
  assert.notEqual(definition('outbound-track'), definition('return-track'));
  assert.equal(dialog.querySelectorAll('[data-comparison-path]').length, 2);
  assert.equal(trackButton(''), null);
  assert.equal(trackButton('return-track').getAttribute('aria-pressed'), 'false');
  trackButton('return-track').click();
  assert.equal(trackButton('return-track').getAttribute('aria-pressed'), 'true');
  assert.equal(dialog.querySelector('[data-comparison-path].selected').dataset.comparisonPath, 'return-track');
  assert.equal(dialog.querySelector('[data-comparison-path].dimmed').dataset.comparisonPath, 'outbound-track');
  trackButton('return-track').click();
  assert.equal(trackButton('return-track').getAttribute('aria-pressed'), 'false');
  assert.equal(dialog.querySelectorAll('[data-comparison-path]:is(.selected,.dimmed)').length, 0);
  assert.deepEqual([...dialog.querySelectorAll('[data-action=view]')].map(button => button.dataset.id),
    ['without-track', 'return-track', 'outbound-track']);
  dialog.querySelector('[data-close-related]').click();
  assert.equal(dialog.isConnected, false);
  root.querySelector('[data-map-layer="flight-track"]').click();
  assert.ok(root.querySelector('.map-waypoints'));
});
