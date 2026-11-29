import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import * as db from '../src/db.js';
import { createRecord } from '../src/model.js';
import { createBoardingCode, readBoardingCode } from '../src/bcbp.js';
import { flightQuery } from '../src/flight-query.js';
import { D1Store } from '../src/d1.js';
import { archiveFieldMigrationMarkup, planArchiveFieldMigration, writeArchiveFieldMigration } from '../src/archive-field-migration.js';
import { prepareCloud } from './helpers/cloud.js';
import { browser, until } from './helpers/d1-app.js';
import { endpoint, memoryD1, token } from './helpers/d1.js';

const flight = createRecord({
  id: 'flight-old', type: 'flight', template: 'air-boarding-pass', service: 'CA181',
  originCode: 'PEK', destinationCode: 'HND', departureDate: '2025-11-15',
  aircraftRegistration: 'B-1234', lookupValues: { aircraftRegistration: 'B-1234' },
  fieldSources: { aircraftRegistration: 'variflight' },
  boardingCode: createBoardingCode({
    passenger: 'DOE/JANE', pnr: 'TESTAA', origin: 'PEK', destination: 'HND', carrier: 'CA',
    flightNumber: '181', date: '2025-11-15', cabin: 'Y', seat: '12A', sequence: '25', status: '1'
  }),
  boardingCodeSource: 'original', boardingLegIndex: '0'
});
const train = createRecord({ id: 'train-current', service: 'G21', departureDate: '2026-01-01', orderNumber: 'E123456',
  ticketMarks: [{ text: '网', shape: 'circle', offsetX: 6, offsetY: -4 }] });
const oldFlight = {
  ...structuredClone(flight), aircraftRegistration: 'B1234', lookupValues: { aircraftRegistration: 'B1234' },
  orderNumber: 'TRAVEL-ORDER', flightStops: { ...flightQuery(flight), count: 1, airports: ['KIX'] },
  offsetX: '5', offsetY: '0', fieldSources: {
    ...flight.fieldSources, orderNumber: 'manual', flightStops: 'variflight', offsetX: 'manual', offsetY: 'default'
  }, lockedFields: ['orderNumber', 'offsetX']
};
delete oldFlight.arrivalTerminal;

function previewValues(ticket, field) {
  const row = [...ticket.querySelectorAll('.migration-fields > div')]
    .find(item => item.querySelector('dt').textContent === field);
  return row && [...row.querySelector('dd').children].map(item => item.textContent);
}

function replaceOldShard(server) {
  const files = { ...server.trees.get(server.commits.get(server.head).tree) };
  const manifest = JSON.parse(server.blobs.get(files['archive/index.json']));
  const path = 'archive/2025.json';
  const file = JSON.parse(server.blobs.get(files[path]));
  files[path] = manifest.files[path] = server.blob(JSON.stringify({ ...file, records: [oldFlight] }));
  files['archive/index.json'] = server.blob(JSON.stringify(manifest));
  server.head = server.commit(server.tree(files));
  return files;
}

test('GitHub migration previews changes, cancels without writing, and updates only the affected shard after confirmation', async () => {
  const window = browser();
  const server = await prepareCloud([flight, train], { profile: { chineseName: '测试' } });
  const button = () => document.querySelector('[data-action="migrate-fields"]');
  const preview = () => document.querySelector('[data-field-migration-form]');
  const files = replaceOldShard(server);
  const previewHead = server.head;
  try {
    await import('../src/app.js');
    await until(() => button()?.disabled === false && document.querySelector('[data-action="import-json"]')?.disabled === false);
    const cachedFlight = (await db.get('records')).find(row => row.id === flight.id);
    assert.equal(cachedFlight.fieldSources.offsetX, 'manual');
    assert.equal(cachedFlight.aircraftRegistration, 'B1234');
    assert.equal(server.head, previewHead);
    assert.equal(button().closest('section').querySelector('h2').textContent, '数据迁移');
    assert.equal(document.querySelector('.backup-panel').querySelector('[data-action="migrate-fields"]'), null);
    button().click();
    await until(preview);
    const ticket = preview().querySelector('.migration-records > li');
    assert.equal(ticket.querySelector('strong').textContent, '2025-11-15 · CA181 · 北京首都 → 东京羽田');
    assert.deepEqual(previewValues(ticket, 'aircraftRegistration'), ['"B1234"', '→', '"B-1234"']);
    assert.deepEqual(previewValues(ticket, 'lookupValues.aircraftRegistration'), ['"B1234"', '→', '"B-1234"']);
    assert.deepEqual(previewValues(ticket, 'orderNumber'), ['"TRAVEL-ORDER"', '→', '无此字段']);
    assert.deepEqual(previewValues(ticket, 'arrivalTerminal'), ['无此字段', '→', '""']);
    assert.deepEqual(previewValues(ticket, 'lockedFields'), ['["orderNumber","offsetX"]', '→', '[]']);
    assert.doesNotMatch(ticket.querySelector('strong').textContent, /flight-old/);
    preview().querySelector('[data-action="close-modal"]').click();
    await until(() => !preview());
    assert.equal(server.head, previewHead);
    assert.equal(server.calls.some(call => call.method !== 'GET'), false);

    button().click();
    await until(preview);
    preview().querySelector('[type="submit"]').click();
    await until(() => !preview() && server.head !== previewHead);
    await until(() => button()?.disabled === false);
    assert.deepEqual(server.records(), [flight, train]);
    assert.deepEqual(await db.get('records'), [flight, train]);
    assert.equal(server.settings().profile.chineseName, '测试');
    assert.deepEqual(server.calls.find(call => call.method === 'POST' && call.path === '/git/trees').body.tree.map(item => item.path),
      ['archive/2025.json', 'archive/index.json']);
    assert.equal(server.trees.get(server.commits.get(server.head).tree)['archive/2026.json'], files['archive/2026.json']);

    button().click();
    await until(preview);
    assert.match(preview().textContent, /票库已符合当前版本/);
    assert.equal(preview().querySelector('[type="submit"]'), null);
  } finally {
    window.dispatchEvent(new window.Event('offline'));
    window.close();
  }
});

test('D1 migration aborts on a stale preview and updates only changed records after a new preview', async () => {
  const marker = { id: 'old-deletion', deleted: true, updatedAt: train.updatedAt };
  const oldMarker = { ...marker, type: 'rail', template: train.template, offsetX: '', offsetY: '', fieldSources: {} };
  const server = memoryD1([oldFlight, train, marker], { flightMcpKey: 'test-key' });
  // Seed a preexisting deletion marker that predates the current database constraint.
  server.sqlite.exec('PRAGMA ignore_check_constraints = ON');
  server.sqlite.prepare('UPDATE tickets SET payload = ? WHERE id = ?').run(JSON.stringify(oldMarker), marker.id);
  server.sqlite.exec('PRAGMA ignore_check_constraints = OFF');
  const store = new D1Store({ url: endpoint }, token, server.fetch.bind(server));
  const snapshot = await store.readRaw();
  const plan = planArchiveFieldMigration(snapshot);
  assert.equal(plan.changes.length, 2);
  assert.equal(plan.errors.length, 0);
  const newerTrain = { ...train, gate: '8' };
  await store.write([oldFlight, newerTrain, oldMarker], snapshot, snapshot.settings);
  await assert.rejects(writeArchiveFieldMigration(store, snapshot, plan), { status: 409 });
  assert.equal((await store.readRaw()).records[0].orderNumber, oldFlight.orderNumber);

  const fresh = await store.readRaw();
  await writeArchiveFieldMigration(store, fresh, planArchiveFieldMigration(fresh));
  assert.deepEqual(server.calls.filter(call => call.method === 'POST').at(-1).body.records, [flight, marker]);
  const migrated = await store.read();
  assert.deepEqual(migrated.records, [flight, marker, newerTrain]);
  assert.equal(migrated.generation, snapshot.generation);
  assert.equal(migrated.settings.flightMcpKey, 'test-key');
  assert.equal(planArchiveFieldMigration(await store.readRaw()).changes.length, 0);
});

test('a record with an invalid required field is listed and prevents migration', async () => {
  const snapshot = { records: [oldFlight, { ...train, template: '' }] };
  const plan = planArchiveFieldMigration(snapshot);
  assert.equal(plan.changes.length, 1);
  assert.deepEqual(plan.errors, [{ title: '第 2 条票据', message: '不支持的票面样式' }]);
  await assert.rejects(writeArchiveFieldMigration({}, snapshot, plan), /没有可提交的迁移/);
});

test('the preview shows different values for the same field on each ticket and shows deletion marker changes', () => {
  const second = { ...oldFlight, id: 'second-flight', service: 'CA182', aircraftRegistration: 'B5678',
    lookupValues: { aircraftRegistration: 'B5678' }, obsolete: '<img src=x>' };
  const deleted = createRecord({ ...flight, id: 'previously-deleted', deleted: true });
  const plan = planArchiveFieldMigration({ records: [
    oldFlight, { ...second, flightStops: { ...second.flightStops, fnum: second.service } },
    { ...deleted, offsetX: '0', offsetY: '0' }
  ] });
  const preview = JSDOM.fragment(archiveFieldMigrationMarkup(plan, 'Cloudflare D1 主票库'));
  assert.match(preview.textContent, /将整理 2 张票据的字段，并精简 1 条删除标记/);
  const [firstTicket, secondTicket, marker] = preview.querySelectorAll('.migration-records > li');
  assert.match(firstTicket.querySelector('strong').textContent, /CA181/);
  assert.match(secondTicket.querySelector('strong').textContent, /CA182/);
  assert.deepEqual(previewValues(firstTicket, 'aircraftRegistration'), ['"B1234"', '→', '"B-1234"']);
  assert.deepEqual(previewValues(secondTicket, 'aircraftRegistration'), ['"B5678"', '→', '"B-5678"']);
  assert.deepEqual(previewValues(secondTicket, 'obsolete'), ['"<img src=x>"', '→', '无此字段']);
  assert.equal(preview.querySelector('img'), null);
  assert.equal(marker.querySelector('strong').textContent, '删除标记 1');
  assert.deepEqual(previewValues(marker, 'offsetX'), ['"0"', '→', '无此字段']);
  assert.doesNotMatch(preview.textContent, /previously-deleted|second-flight/);
  assert.deepEqual(plan.records.at(-1), { id: deleted.id, deleted: true, updatedAt: deleted.updatedAt });
  assert.equal(planArchiveFieldMigration({ records: plan.records }).changes.length, 0);
});

test('migration moves the old operating flight into service and keeps the booked flight', () => {
  const legacy = {
    ...flight, service: 'CA181', boardingCodeOperatingFlight: 'NH181', boardingCodeSource: 'generated',
    passenger: 'DOE/JANE', pnr: 'TESTAA', seat: '12A', seatClass: 'Y',
    airline: '全日空航空', marketingCarrier: 'CA',
    lookupValues: { airline: '全日空航空', marketingCarrier: 'CA' },
    fieldSources: { service: 'manual', airline: 'variflight', marketingCarrier: 'variflight' }
  };
  const { records: [record], errors, changes } = planArchiveFieldMigration({ records: [legacy] });
  assert.deepEqual(errors, []);
  assert.equal(record.service, 'NH181');
  assert.equal(record.marketingFlightNumber, 'CA181');
  assert.equal(record.marketingCarrier, '');
  assert.equal(readBoardingCode(record.boardingCode).service, 'NH181');
  assert.equal(flightQuery(record).fnum, 'CA181');
  assert.deepEqual(record.lookupValues, {});
  for (const field of ['airline', 'boardingCodeOperatingFlight']) {
    assert.equal(Object.hasOwn(record, field), false);
    assert.ok(changes[0].fields.some(change => change.field === field && !Object.hasOwn(change, 'after')));
  }
});

test('registration migration only updates B registrations with a valid suffix', () => {
  const records = ['b306r', 'BHNA', 'B16620', 'N123AB', 'JA123A', '', 'B123456'].map((aircraftRegistration, index) =>
    createRecord({ ...flight, id: `registration-${index}`, aircraftRegistration }));
  const plan = planArchiveFieldMigration({ records });
  assert.equal(plan.errors.length, 0);
  assert.deepEqual(plan.changes.map(change => change.fields), [
    [{ field: 'aircraftRegistration', before: 'b306r', after: 'B-306R' }],
    [{ field: 'aircraftRegistration', before: 'BHNA', after: 'B-HNA' }],
    [{ field: 'aircraftRegistration', before: 'B16620', after: 'B-16620' }]
  ]);
  assert.deepEqual(plan.records.map(record => record.aircraftRegistration),
    ['B-306R', 'B-HNA', 'B-16620', 'N123AB', 'JA123A', '', 'B123456']);
});
