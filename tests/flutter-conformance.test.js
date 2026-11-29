import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {calendarDate,dateLabel} from '../src/journey-date.js';
import {FLIGHT_DAY_FIELDS} from '../src/flight-days.js';
import {deduplicateRecords,mergeThreeWay,validateRecord,FIELDS,SCHEMA_VERSION,TEMPLATES} from '../src/model.js';
import {readBCBP} from '../src/bcbp-reader.js';
import {railLineFixtures} from './helpers/rail-line-fixtures.js';

const fixture=JSON.parse(await readFile(new URL('../specs/fixtures/conformance.json',import.meta.url),'utf8'));
const fields=JSON.parse(await readFile(new URL('../specs/archive-format/fields.json',import.meta.url),'utf8'));
test('shared rail line fixtures track the verified browser geometry matcher',async()=>{
  assert.deepEqual(JSON.parse(await readFile(new URL('../specs/fixtures/rail-line-names.json',import.meta.url),'utf8')),railLineFixtures);
});
const flutterFlightFields = ['airline', 'boardingCodeOperatingFlight', 'actualDepartureDate', 'actualArrivalDate'];
test('shared Flutter and Web archive fields match outside Web flight date offsets',()=>{
  assert.deepEqual(fields.fields.filter(field => !flutterFlightFields.includes(field)),
    FIELDS.filter(field => !FLIGHT_DAY_FIELDS.includes(field)));
  assert.equal(fields.schemaVersion,SCHEMA_VERSION);
  assert.deepEqual(fields.templates,TEMPLATES);
});
for(const row of fixture.dates)test(`shared date fixture ${row.input}`,()=>{
  assert.equal(calendarDate(row.stored),row.calendar);assert.equal(dateLabel(row.stored),row.label);
});
for(const row of fixture.barcodes)test(`shared BCBP fixture ${row.expected.legCount} legs`,()=>{
  assert.deepEqual(readBCBP(Buffer.from(row.payload,'base64').toString('latin1')),row.expected);
});
for(const row of fixture.dedup)test(`Web archive IDs with shared fixture ${row.name}`,()=>{
  const distinctIds = new Set(row.input.map(record => record.id)).size === row.input.length;
  const expected = distinctIds ? row.input.map(validateRecord) : row.expected.map(record =>
    Object.fromEntries(Object.entries(record).filter(([field]) => !flutterFlightFields.includes(field))));
  assert.deepEqual(deduplicateRecords(row.input), expected);
});
for(const row of fixture.merges)test(`shared merge fixture ${row.name}`,()=>{
  const result=mergeThreeWay(row.base,row.local,row.remote);
  assert.deepEqual(result.records,row.expectedRecords);
  assert.deepEqual(result.conflicts.map(({id,field})=>({id,field})),row.conflictFields);
});
