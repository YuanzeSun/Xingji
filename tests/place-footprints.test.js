import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';
import { projectPoint } from '../src/geo.js';
import { journeyDate } from '../src/journey-date.js';
import { collectPlaceFootprints, indexPlaceRegions } from '../src/place-footprint-data.js';
import { mountRailPlayground } from '../src/rail-playground.js';

const boundaries = new URL('../public/place-footprints/regions.json.gz', import.meta.url);

test('place footprints separate ticket endpoints from track and stopover regions', async () => {
  const { province, city, taiwan } = JSON.parse(gunzipSync(await readFile(boundaries)));
  const cities = [...taiwan, ...city];
  const date = journeyDate('2026-08-01');
  const flight = { type: 'flight', originCode: 'PKX', destinationCode: 'MFM', departureDate: date,
    flightStop: { airport: 'CAN' }, flightTrack: { segments: [[[114.50, 37.96], [114.50, 36.10], [114.50, 35.47]]] } };
  const rail = { type: 'rail', service: 'G1', origin: '上海虹桥', destination: '杭州东', departureDate: date,
    railJourney: { query: { trainNum: 'G1', origin: '上海虹桥', destination: '杭州东', boardingDate: date },
      stops: ['南京南', '上海虹桥', '嘉兴南', '杭州东'].map(station => ({ station })) } };
  const records = [flight, rail, { ...flight, originCode: 'CTU', departureDate: journeyDate('2199-01-01') }];
  const provinces = indexPlaceRegions(province, cities);
  const endpoints = collectPlaceFootprints(records, provinces, false, '2026-12-01');
  assert.deepEqual([...endpoints.visited].sort(), ['110000', '310000', '330000', '820000']);
  assert.equal(endpoints.passed.size, 0);

  const all = collectPlaceFootprints(records, indexPlaceRegions(cities), true, '2026-12-01');
  assert.deepEqual([...all.visited].sort(), ['110000', '310000', '330100', '820000']);
  for (const id of ['130400', '330400', '440100']) assert.ok(all.passed.has(id), id);
  assert.equal(all.passed.has('320100'), false);
  assert.equal(all.passed.has('110000'), false);
});

test('a transit segment can cross a region without a stored point inside it', () => {
  const regions = indexPlaceRegions([['region', '示例市', [[[[1, 1], [2, 1], [2, 2], [1, 2]]]]]]);
  const passed = new Set();
  regions.addLine([[0, 2.5], [1, 2], [0, 1.5]], new Set(), passed);
  assert.equal(passed.size, 0);
  regions.addLine([[0, 1.5], [3, 1.5]], new Set(), passed);
  assert.deepEqual([...passed], ['region']);
});

test('connecting flight stops count only as transit, including across year filters', async () => {
  const { province, city } = JSON.parse(gunzipSync(await readFile(boundaries)));
  const inbound = {
    id: 'z-inbound', type: 'flight', originCode: 'KMG', destinationCode: 'CAN',
    departureDate: '2025-12-31', ticketNumber: '784-0000000020/1'
  };
  const onward = {
    id: 'a-onward', type: 'flight', originCode: 'CAN', destinationCode: 'PEK',
    departureDate: '2026-01-01', ticketNumber: '7840000000020/2'
  };
  const today = '2026-06-01';
  const provinces = indexPlaceRegions(province, city), cities = indexPlaceRegions(city);
  for (const [regions, stop] of [[provinces, '440000'], [cities, '440100']]) {
    const endpoints = collectPlaceFootprints([onward, inbound], regions, false, today);
    assert.equal(endpoints.visited.has(stop), false);
    assert.equal(endpoints.ticketsByRegion.has(stop), false);

    const all = collectPlaceFootprints([onward, inbound], regions, true, today);
    assert.equal(all.passed.has(stop), true);
    assert.deepEqual(all.ticketsByRegion.get(stop), [onward, inbound]);
    for (const [year, leg] of [['2025', inbound], ['2026', onward]]) {
      const allInYear = collectPlaceFootprints([onward, inbound], regions, true, today, year);
      assert.equal(allInYear.visited.has(stop), false);
      assert.deepEqual(allInYear.ticketsByRegion.get(stop), [leg]);
    }
  }
  const sameDay = { ...onward, departureDate: inbound.departureDate };
  assert.equal(collectPlaceFootprints([sameDay, inbound], provinces, true, today).passed.has('440000'), true);
  const separate = { ...onward, ticketNumber: '9990000000021' };
  const returnLeg = { ...onward, destinationCode: inbound.originCode };
  for (const other of [separate, returnLeg]) {
    assert.equal(collectPlaceFootprints([inbound, other], provinces, false, today).visited.has('440000'), true);
  }
});

test('playground region highlights and related tickets follow the year and transit filters', async () => {
  const railwayDate = journeyDate('2025-10-01');
  const rail = {
    id: 'rail', type: 'rail', service: 'G1', origin: '北京南', destination: '上海虹桥', departureDate: railwayDate,
    railJourney: {
      query: { trainNum: 'G1', origin: '北京南', destination: '上海虹桥', boardingDate: railwayDate },
      stops: ['北京南', '济南西', '上海虹桥'].map(station => ({ station }))
    }
  };
  const flight = { id: 'flight', type: 'flight', service: 'CZ1001', originCode: 'TNA', destinationCode: 'CAN', departureDate: journeyDate('2024-06-01') };
  const future = { ...flight, id: 'future', departureDate: journeyDate('2199-01-01') };
  const undated = { ...flight, id: 'undated', originCode: 'CTU', destinationCode: 'KMG', departureDate: '' };
  const regionData = await readFile(boundaries);
  const network = gzipSync(JSON.stringify({ vertices: 0, edges: [], extra: [], stations: [] }));
  const dom = new JSDOM('<div id="playground"></div>', { pretendToBeVisual: true });
  const { window } = dom, root = window.document.querySelector('#playground');
  const fetch = globalThis.fetch;
  globalThis.fetch = async url => new Response(url.includes('regions') ? regionData : network);
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  const dispose = mountRailPlayground(root, [rail, flight, future, undated]);
  try {
    root.querySelector('[data-mode="places"]').click();
    for (let attempt = 0; attempt < 30 && !root.querySelector('[data-place-id]'); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const province = id => root.querySelector(`[data-place-id="${id}"]`);
    const map = root.querySelector('svg');
    const transit = root.querySelector('[data-place-transit]'), year = root.querySelector('[data-place-year]');
    const tickets = () => [...root.querySelectorAll('.related-tickets-list [data-action="view"]')].map(button => button.dataset.id);
    function tapJinan() {
      const [left, top, width] = map.getAttribute('viewBox').split(' ').map(Number);
      const [x, y] = projectPoint([117, 36.65]);
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new window.MouseEvent(type, {
          bubbles: true, cancelable: true, clientX: (x - left) * 640 / width, clientY: (y - top) * 640 / width
        });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        map.dispatchEvent(event);
      }
    }
    assert.deepEqual([...year.options].map(option => option.value), ['all', '2025', '2024']);
    assert.equal(province('370000').dataset.visit, 'visited');
    assert.equal(province('510000').dataset.visit, 'visited');
    tapJinan();
    assert.deepEqual(tickets(), ['flight']);
    root.querySelector('[data-close-related]').click();

    transit.click();
    tapJinan();
    assert.deepEqual(tickets(), ['rail', 'flight']);
    root.querySelector('[data-close-related]').click();

    year.value = '2025';
    year.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(province('370000').dataset.visit, 'passed');
    assert.equal(province('440000').dataset.visit, '');
    assert.equal(province('510000').dataset.visit, '');
    assert.match(root.querySelector('[data-place-status]').textContent, /点亮 3 \/ \d+ 个省级行政区 · 仅途经 1 个/);
    tapJinan();
    assert.deepEqual(tickets(), ['rail']);
    assert.match(root.querySelector('.related-tickets-list').textContent, /G1/);
    root.querySelector('[data-close-related]').click();

    root.querySelector('[data-place-level="city"]').click();
    assert.equal(province('370100').dataset.visit, 'passed');
    transit.click();
    assert.equal(province('370100').dataset.visit, '');
    tapJinan();
    assert.equal(root.querySelector('.related-tickets-dialog'), null);
  } finally {
    dispose();
    window.close();
    globalThis.fetch = fetch;
  }
});
