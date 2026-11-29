import test from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../src/db.js';
import { D1Store } from '../src/d1.js';
import { createRecord } from '../src/model.js';
import { createBoardingCode } from '../src/bcbp.js';
import { archiveFieldMigrationMarkup, planArchiveFieldMigration, writeArchiveFieldMigration } from '../src/archive-field-migration.js';
import { prepareCloud } from './helpers/cloud.js';
import { browser, until } from './helpers/d1-app.js';
import { endpoint, memoryD1, token } from './helpers/d1.js';

const flight = createRecord({
  id: 'flight-test', type: 'flight', template: 'air-boarding-pass', service: 'CA181',
  originCode: 'PEK', destinationCode: 'HND', departureDate: '2025-11-15', aircraftRegistration: 'B1234',
  arrivalDayOffset: 0, arrivalTime: '14:30',
  lookupValues: { aircraftRegistration: 'B1234', arrivalDayOffset: 0 },
  fieldSources: { aircraftRegistration: 'variflight', arrivalDayOffset: 'variflight' }
});
delete flight.arrivalTerminal;
const oldFlight = {
  ...flight, orderNumber: 'OBSOLETE-ORDER', boardingCodeOperatingFlight: 'NH181', offsetX: '', '<old>': 0,
  fieldSources: { ...flight.fieldSources, offsetX: 'manual' }, lockedFields: ['service', 'offsetX']
};
delete oldFlight.boardingDayOffset;
const cleanFlight = { ...flight, boardingDayOffset: 0, lockedFields: ['service'] };
const train = createRecord({ id: 'train-test', service: 'G21', departureDate: '2026-01-01', orderNumber: 'E123456',
  ticketMarks: [{ text: '网', shape: 'circle', offsetX: 6, offsetY: -4 }] });

test('migration only upgrades original Latin names backed by a unique matching identity', () => {
  const identity = '200000200001010018';
  const document = { type: 'national-id', number: identity };
  const profile = { chineseName: '张三', documents: [document] };
  const boardingCode = createBoardingCode({ passenger: 'ZHANG/SAN', origin: 'PEK', destination: 'LXA', carrier: 'TV',
    flightNumber: '9816', date: '2025-11-15', pnr: 'ABC123', seat: '23A', cabin: 'B', sequence: '28', status: '1', identity });
  const original = createRecord({ ...flight, id: 'passenger-migration', service: 'TV9816', destinationCode: 'LXA',
    passenger: 'ZHANGSAN', identity, fieldSources: { passenger: 'barcode' }, boardingCode, boardingCodeSource: 'original', boardingLegIndex: '0' });
  const records = [{ ...original, lockedFields: ['service', 'offsetX'] }, { ...original, id: 'manual', fieldSources: { passenger: 'manual' } },
    { ...original, id: 'different-document', identity: 'P00000000' }];
  const plan = planArchiveFieldMigration({ records, settings: { profile } });
  assert.equal(plan.errors.length, 0);
  assert.equal(plan.changes.length, 1);
  assert.deepEqual(plan.changes[0].updated.passenger, ['ZHANGSAN', '张三']);
  assert.match(archiveFieldMigrationMarkup(plan, 'test'), /<code>passenger<\/code> ZHANGSAN → 张三/);
  assert.match(archiveFieldMigrationMarkup(plan, 'test'), /<code>lockedFields<\/code> \+ passenger · - offsetX<\/p>/);
  assert.deepEqual(plan.validated[0].boardingCode, boardingCode);
  assert.equal(plan.validated[0].passenger, '张三');
  assert.equal(plan.validated[0].fieldSources.passenger, 'profile-match');
  assert.ok(plan.validated[0].lockedFields.includes('passenger'));
  assert.equal(plan.validated[1].passenger, 'ZHANGSAN');
  assert.equal(plan.validated[2].passenger, 'ZHANGSAN');
  const ambiguous = { ...profile, documents: [document, { ...document, number: '210000200001010018' }] };
  assert.deepEqual(planArchiveFieldMigration({ records, settings: { profile: ambiguous } }).changes[0].updated,
    { lockedFields: [['service', 'offsetX'], ['service']] });
  assert.deepEqual(planArchiveFieldMigration({ records: plan.records, settings: { profile } }).changes, []);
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
      'boardingDayOffset', 'lockedFields', '<old>', 'boardingCodeOperatingFlight', 'fieldSources.offsetX', 'offsetX', 'orderNumber'
    ]);
    assert.match(preview().textContent, /2025-11-15 · CA181 · 北京首都 → 东京羽田/);
    assert.match(preview().textContent, /补齐 boardingDayOffset \+0 天/);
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
