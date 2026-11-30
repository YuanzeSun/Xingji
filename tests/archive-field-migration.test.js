import test from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../src/db.js';
import { D1Store } from '../src/d1.js';
import { createRecord } from '../src/model.js';
import { archiveFieldMigrationMarkup, planArchiveFieldMigration, writeArchiveFieldMigration } from '../src/archive-field-migration.js';
import { prepareCloud } from './helpers/cloud.js';
import { browser, until } from './helpers/d1-app.js';
import { endpoint, memoryD1, token } from './helpers/d1.js';

const flight = createRecord({
  id: 'flight-test', type: 'flight', template: 'air-boarding-pass', service: 'CA181',
  originCode: 'PEK', destinationCode: 'HND', departureDate: '2025-11-15', aircraftRegistration: 'B1234',
  arrivalDayOffset: 0, arrivalTime: '14:30', boardingDayOffset: -1, boardingTime: '23:50',
  aircraft: '737-87L(WL)', lookupValues: { aircraft: '737-87L(WL)', aircraftRegistration: 'B1234', arrivalDayOffset: 0 },
  fieldSources: { aircraft: 'variflight', aircraftRegistration: 'variflight', arrivalDayOffset: 'variflight' }
});
delete flight.arrivalTerminal;
const oldFlight = {
  ...flight, aircraft: '737-87L（WL）', lookupValues: { ...flight.lookupValues, aircraft: '737-87L（WL）' },
  orderNumber: 'OBSOLETE-ORDER', boardingCodeOperatingFlight: 'NH181', offsetX: '', '<old>': 0,
  fieldSources: { ...flight.fieldSources, offsetX: 'manual' }, lockedFields: ['service', 'offsetX']
};
const cleanFlight = { ...flight, lockedFields: ['service'] };
const train = createRecord({ id: 'train-test', service: 'G21', departureDate: '2026-01-01', orderNumber: 'E123456',
  ticketMarks: [{ text: '网', shape: 'circle', offsetX: 6, offsetY: -4 }] });

test('migration converts only full-width aircraft parentheses and preserves boarding data', () => {
  const current = { ...flight, id: 'already-migrated', passenger: 'EXAMPLE/TRAVELER' };
  delete current.boardingDayOffset;
  const unknown = { ...flight, id: 'unknown-aircraft', aircraft: '实验型号（<X>）', lookupValues: {}, lockedFields: ['aircraft'] };
  const known = { ...flight, id: 'known-aircraft', aircraft: '330-343（X）', lookupValues: { aircraft: '330-343（X）' } };
  const lookup = { ...flight, id: 'known-lookup', lookupValues: { aircraft: '737-87L（WL）' } };
  const plan = planArchiveFieldMigration({ records: [current, known, unknown, lookup] });
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.changes.map(({ updated }) => updated), [
    { aircraft: ['330-343（X）', 'A330-343X'], 'lookupValues.aircraft': ['330-343（X）', 'A330-343X'] },
    { aircraft: ['实验型号（<X>）', '实验型号(<X>)'] },
    { 'lookupValues.aircraft': ['737-87L（WL）', '737-87L(WL)'] }
  ]);
  assert.match(archiveFieldMigrationMarkup(plan, 'test'), /实验型号（&lt;X&gt;） → 实验型号\(&lt;X&gt;\)/);
  assert.deepEqual(plan.records[0], current);
  assert.deepEqual(plan.records[1].fieldSources, known.fieldSources);
  assert.equal(plan.records[1].boardingDayOffset, -1);
  assert.equal(plan.records[1].boardingTime, '23:50');
  assert.equal(plan.validated[1].lookupValues.aircraft, 'A330-343X');
  assert.deepEqual(plan.records[2].lockedFields, ['aircraft']);
  assert.deepEqual(planArchiveFieldMigration({ records: plan.records }).changes, []);
});

test('GitHub migration lists removed fields and rewrites only the affected shard on confirmation', async () => {
  const window = browser();
  const server = await prepareCloud([flight, train], { profile: { chineseName: '测试' } });
  const getFiles = () => server.trees.get(server.commits.get(server.head).tree);
  const files = { ...getFiles() };
  const path = 'archive/2025.json', index = 'archive/index.json';
  const manifest = JSON.parse(server.blobs.get(files[index]));
  delete manifest.settings.flightMcpKey;
  const shard = JSON.parse(server.blobs.get(files[path]));
  files[path] = manifest.files[path] = server.blob(JSON.stringify({ ...shard, records: [oldFlight] }));
  files[index] = server.blob(JSON.stringify(manifest));
  server.head = server.commit(server.tree(files));
  const initialHead = server.head;
  const button = () => document.querySelector('[data-action="migrate-fields"]');
  const preview = () => document.querySelector('[data-field-migration-form]');
  try {
    await import('../src/app.js');
    await until(() => button()?.disabled === false && document.querySelector('[data-action="import-json"]')?.disabled === false);
    assert.equal(button().closest('section').querySelector('h2').textContent, '数据迁移');
    assert.equal(document.querySelector('.backup-panel').contains(button()), false);
    button().click();
    await until(preview);
    assert.deepEqual([...preview().querySelectorAll('code')].map(node => node.textContent), [
      'aircraft', 'lookupValues.aircraft', 'lockedFields', '<old>', 'boardingCodeOperatingFlight', 'fieldSources.offsetX', 'offsetX', 'orderNumber'
    ]);
    assert.match(preview().textContent, /2025-11-15 · CA181 · 北京首都 → 东京羽田/);
    assert.match(preview().textContent, /aircraft 737-87L（WL） → 737-87L\(WL\)/);
    assert.match(preview().textContent, /lockedFields - offsetX/);
    assert.equal(preview().querySelector('old'), null);
    preview().querySelector('form button[data-action="close-modal"]').click();
    await until(() => !preview());
    assert.equal(server.head, initialHead);
    assert.equal(server.calls.some(call => call.method !== 'GET'), false);

    button().click();
    await until(preview);
    preview().querySelector('[type="submit"]').click();
    await until(() => !preview() && server.head !== initialHead && button()?.disabled === false);
    assert.deepEqual(JSON.parse(server.blobs.get(getFiles()[path])).records, [cleanFlight]);
    assert.deepEqual(JSON.parse(server.blobs.get(getFiles()[index])).settings, manifest.settings);
    assert.equal(getFiles()['archive/2026.json'], files['archive/2026.json']);
    assert.equal((await db.get('records')).find(row => row.id === flight.id).aircraftRegistration, 'B1234');

    button().click();
    await until(preview);
    assert.match(preview().textContent, /没有需要迁移的字段/);
    assert.equal(preview().querySelector('[type="submit"]'), null);
  } finally {
    window.dispatchEvent(new window.Event('offline'));
    window.close();
  }
});

test('D1 migration rejects a stale preview and deletes keys without replacing retained fields or markers', async () => {
  const marker = { id: 'deleted-test', deleted: true, updatedAt: train.updatedAt };
  const oldMarker = { ...marker, boardingCode: '', offsetX: '' };
  const oldLookup = { ...oldFlight, lookupValues: { ...oldFlight.lookupValues, offsetX: '5' } };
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
