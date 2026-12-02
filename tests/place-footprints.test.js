import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { journeyDate } from '../src/journey-date.js';
import { collectPlaceFootprints, indexPlaceRegions } from '../src/place-footprint-data.js';

test('place footprints separate ticket endpoints from track and stopover regions', async () => {
  const { province, city, taiwan } = JSON.parse(gunzipSync(await readFile(new URL('../public/place-footprints/regions.json.gz', import.meta.url))));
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
