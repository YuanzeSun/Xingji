import test from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../src/db.js';
import { D1Store } from '../src/d1.js';
import { createRecord } from '../src/model.js';
import { createBoardingCode } from '../src/bcbp.js';
import { planArchiveFieldMigration, writeArchiveFieldMigration } from '../src/archive-field-migration.js';
import { prepareCloud } from './helpers/cloud.js';
import { browser, until } from './helpers/d1-app.js';
import { endpoint, memoryD1, token } from './helpers/d1.js';

const flight = createRecord({
  id: 'flight-test', type: 'flight', template: 'air-boarding-pass', service: 'CA181',
  originCode: 'PEK', destinationCode: 'HND', departureDate: '2025-11-15', aircraftRegistration: 'B1234',
  lookupValues: { aircraftRegistration: 'B1234' }, fieldSources: { aircraftRegistration: 'variflight' }
});
delete flight.arrivalTerminal;
const oldFlight = {
  ...flight, orderNumber: 'OBSOLETE-ORDER', boardingCodeOperatingFlight: 'NH181', offsetX: '', '<old>': 0,
  fieldSources: { ...flight.fieldSources, offsetX: 'manual' }, lockedFields: ['service', 'offsetX']
};
const cleanFlight = { ...flight, lockedFields: ['service'] };
const train = createRecord({ id: 'train-test', service: 'G21', departureDate: '2026-01-01', orderNumber: 'E123456',
  ticketMarks: [{ text: '网', shape: 'circle', offsetX: 6, offsetY: -4 }] });

test('GitHub migration lists removed fields and rewrites only the affected shard on confirmation', async () => {
  const window = browser();
  const server = await prepareCloud([flight, train], { profile: { chineseName: '测试' } });
  const getFiles = () => server.trees.get(server.commits.get(server.head).tree);
  const files = { ...getFiles() };
  const path = 'archive/2025.json', index = 'archive/index.json';
  const manifest = JSON.parse(server.blobs.get(files[index]));
  delete manifest.settings.flightMcpKey;
  const shard = JSON.parse(server.blobs.get(files[path]));
  const legacy = { ...oldFlight, arrivalDate: { year: 2025, dayOfYear: 320 }, arrivalTime: '03:55' };
  delete legacy.arrivalDayOffset;
  files[path] = manifest.files[path] = server.blob(JSON.stringify({ ...shard, records: [legacy] }));
  files[index] = server.blob(JSON.stringify(manifest));
  server.head = server.commit(server.tree(files));
  const initialHead = server.head;
  const button = () => document.querySelector('[data-action="migrate-fields"]');
  const preview = () => document.querySelector('[data-field-migration-form]');
  try {
    await import('../src/app.js');
    await until(() => button()?.disabled === false && document.querySelector('#connection-state')?.textContent.includes('机票起降日期格式已更新'));
    assert.equal(document.querySelector('[data-action="import-json"]').disabled, true);
    assert.equal(button().closest('section').querySelector('h2').textContent, '数据迁移');
    assert.equal(document.querySelector('.backup-panel').contains(button()), false);
    button().click();
    await until(preview);
    assert.deepEqual([...preview().querySelectorAll('code')].map(node => node.textContent), [
      'arrivalDate', 'arrivalDayOffset', '<old>', 'arrivalDate', 'boardingCodeOperatingFlight',
      'fieldSources.offsetX', 'lockedFields["offsetX"]', 'offsetX', 'orderNumber'
    ]);
    assert.match(preview().textContent, /2025-11-15 · CA181 · 北京首都 → 东京羽田/);
    assert.match(preview().textContent, /2025-11-16 → arrivalDayOffset \+1 天/);
    assert.equal(preview().querySelector('old'), null);
    preview().querySelector('form button[data-action="close-modal"]').click();
    await until(() => !preview());
    assert.equal(server.head, initialHead);
    assert.equal(server.calls.some(call => call.method !== 'GET'), false);

    button().click();
    await until(preview);
    preview().querySelector('[type="submit"]').click();
    await until(() => !preview() && server.head !== initialHead && button()?.disabled === false);
    assert.equal(document.querySelector('[data-action="import-json"]').disabled, false);
    assert.deepEqual(JSON.parse(server.blobs.get(getFiles()[path])).records, [{ ...cleanFlight, arrivalDayOffset: 1, arrivalTime: '03:55' }]);
    assert.deepEqual(JSON.parse(server.blobs.get(getFiles()[index])).settings, manifest.settings);
    assert.equal(getFiles()['archive/2026.json'], files['archive/2026.json']);
    assert.equal((await db.get('records')).find(row => row.id === flight.id).aircraftRegistration, 'B1234');

    button().click();
    await until(preview);
    assert.match(preview().textContent, /没有需要清理的废弃字段/);
    assert.equal(preview().querySelector('[type="submit"]'), null);
  } finally {
    window.dispatchEvent(new window.Event('offline'));
    window.close();
  }
});

test('D1 migration rejects a stale preview and deletes keys without replacing retained fields or markers', async () => {
  const marker = { id: 'deleted-test', deleted: true, updatedAt: train.updatedAt };
  const oldMarker = { ...marker, boardingCode: '', offsetX: '' };
  const oldLookup = { ...oldFlight, lookupValues: { ...flight.lookupValues, offsetX: '5' } };
  const server = memoryD1([oldLookup, train, marker], { flightMcpKey: 'test-key' });
  server.sqlite.exec('PRAGMA ignore_check_constraints = ON');
  server.sqlite.prepare('UPDATE tickets SET payload = ? WHERE id = ?').run(JSON.stringify(oldMarker), marker.id);
  server.sqlite.exec('PRAGMA ignore_check_constraints = OFF');
  const store = new D1Store({ url: endpoint }, token, server.fetch.bind(server));
  const options = { preserveFields: true };
  const initial = await store.read(options);
  const plan = planArchiveFieldMigration(initial);
  assert.deepEqual(plan.changes[0], { title: '删除标记 1', removed: ['boardingCode', 'offsetX'] });
  assert.ok(plan.changes[1].removed.includes('lookupValues.offsetX'));
  await store.write([oldLookup, { ...train, gate: '8' }, oldMarker], initial, initial.settings);
  await assert.rejects(writeArchiveFieldMigration(store, initial, plan), { status: 409 });

  const current = await store.read(options);
  await writeArchiveFieldMigration(store, current, planArchiveFieldMigration(current));
  const body = server.calls.filter(call => call.method === 'POST').at(-1).body;
  assert.deepEqual(body.records, [marker, cleanFlight]);
  assert.deepEqual(body.removed, []);
  const migrated = await store.read(options);
  assert.deepEqual(migrated.records, [marker, cleanFlight, { ...train, gate: '8' }]);
  assert.equal(migrated.generation, initial.generation);
  assert.equal(migrated.settings.flightMcpKey, 'test-key');
  assert.deepEqual(planArchiveFieldMigration(migrated).changes, []);
});

test('the explicit migration converts legacy flight dates and their sources across New Year', async () => {
  const old = {
    ...flight, departureDate: { year: 2024, dayOfYear: 366 },
    arrivalDate: { year: 2025, dayOfYear: 1 }, arrivalTime: '05:00',
    actualDepartureDate: { year: 2024, dayOfYear: 366 }, actualDepartureTime: '23:35',
    actualArrivalDate: { year: 2025, dayOfYear: 2 }, actualArrivalTime: '05:00',
    lookupValues: { actualDepartureDate: { year: 2024, dayOfYear: 366 } },
    gate: 'A101', boardingTime: '19:00',
    boardingCode: createBoardingCode({ passenger: 'DOE/JANE', pnr: 'TESTAA', origin: 'PEK', destination: 'HND',
      carrier: 'CA', flightNumber: '181', date: '2024-12-31', cabin: 'Y', seat: '12A', sequence: '25', status: '1' }),
    boardingCodeSource: 'original', boardingLegIndex: '0',
    fieldSources: { actualDepartureDate: 'variflight', arrivalDate: 'manual', gate: 'barcode', boardingTime: 'manual' },
    lockedFields: ['arrivalDate', 'boardingTime', 'gate']
  };
  for (const key of ['arrivalDayOffset', 'actualDepartureDayOffset', 'actualArrivalDayOffset']) delete old[key];
  const db = memoryD1([old]);
  const store = new D1Store({ url: endpoint }, token, db.fetch.bind(db));
  await assert.rejects(store.read(), /迁移数据/);
  const options = { preserveFields: true };
  const snapshot = await store.read(options);
  const plan = planArchiveFieldMigration(snapshot);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.changes[0].converted.map(({ date, offset }) => [date, offset]), [
    ['2025-01-01', 1], ['2024-12-31', 0], ['2025-01-02', 2]
  ]);
  assert.ok(plan.changes[0].removed.includes('lockedFields["gate"]'));
  await writeArchiveFieldMigration(store, snapshot, plan);
  const [saved] = (await store.read(options)).records;
  assert.deepEqual([saved.arrivalDayOffset, saved.actualDepartureDayOffset, saved.actualArrivalDayOffset], [1, 0, 2]);
  assert.deepEqual(saved.lookupValues, { actualDepartureDayOffset: 0 });
  assert.deepEqual(saved.fieldSources, { arrivalDayOffset: 'manual', actualDepartureDayOffset: 'variflight', gate: 'barcode', boardingTime: 'manual' });
  assert.deepEqual(saved.lockedFields, ['boardingTime', 'arrivalDayOffset']);
  assert.equal(saved.arrivalTime, old.arrivalTime);
  assert.deepEqual(saved.boardingCode, old.boardingCode);
  for (const key of ['arrivalDate', 'actualDepartureDate', 'actualArrivalDate']) assert.equal(Object.hasOwn(saved, key), false);
  assert.deepEqual(planArchiveFieldMigration(await store.read(options)).changes, []);
  const outOfRange = planArchiveFieldMigration({ records: [{ ...old, arrivalDate: { year: 2024, dayOfYear: 365 } }] });
  assert.match(outOfRange.errors[0].message, /无法转换为/);
  await assert.rejects(writeArchiveFieldMigration(store, snapshot, outOfRange), /没有可提交/);
});
