import {BOARDING_METADATA_FIELDS} from './boarding-metadata.js';
import {fieldState,takeField,takeBoardingCode,mergeBoardingCode} from './record-merge-metadata.js';
import {JOURNEY_DATE_FIELDS,journeyDate,storedJourneyDate,calendarDate,fullDate,dateLabel} from './journey-date.js';
import { isRefundReceipt, ticketKind, ticketServiceNumber } from './record-kind.js';
import { RAIL_POINTS_FARE } from './ticket-fare.js';
import {readBoardingCode} from './bcbp.js';
export {resolveRecordConflict} from './record-merge-metadata.js';
import {LOOKUP_FIELDS,normalizeLookupValues,isLookupValue as isAutomatic} from './lookup-values.js';
import {normalizeFieldSources,isFieldSourceEntry,normalizeRailFieldDates,markFieldSources,importFieldSource,hasFieldValue,profileMatchFieldLocked,railBarcodeFieldLocked,railImportFieldLocked,railInvoiceFieldLocked,sourceFieldValue} from './field-sources.js';
import {ACTUAL_FLIGHT_FIELDS, DAY_OFFSET_FIELDS, dayOffsets, isDayOffset} from './journey-days.js';
import {BOARDING_FIELDS,refreshGeneratedCode} from './boarding-code-state.js';
import { normalizeRailRoute, railRouteMatches } from './rail-route-snapshot.js';
import { normalizeFlightTrack } from './flight-track.js';
import { normalizeFlightStop } from './flight-stop.js';
import { normalizeMarks } from './ticket-marks.js';
import { normalizeTicketCode } from './ticket-code.js';
import { normalizeBoardingCode } from './boarding-code.js';
import { normalizeSeatClass } from './seat-classes.js';
import { normalizeAircraft } from './aircraft.js';
import { normalizePlaces } from './places.js';
import { normalizeRailBureau, splitRailModel, normalizeRailPowerSupply } from './rail-details.js';
import { cityLabel } from './locations.js';
import { isStoredTimeZone } from './data/time-zone-ids.js';
import { flightCarrierCode, flightNumber, flightNumberKey } from './flight-number.js';
import { normalizeRailJourney, railJourneyMatches, normalizeRailTrainsets } from './rail-journey.js';
import { requireCompleteIdentity } from './identity.js';
import { normalizeRailInvoice } from './rail-invoice.js';
import { DEFAULT_RAIL_TEMPLATE, PAPER_TICKET_NUMBERS, SUPPLEMENT_FIELDS, TEMPLATES, isElectronicRailReceipt, isKtxTicket, isRailReceiptTemplate } from './rail-template.js';
import { ktxRange, ktxRideTimes, ktxService, ktxStation, KTX_MODEL, normalizeKtxSchedule } from './ktx-rail.js';
export { DEFAULT_RAIL_TEMPLATE, TEMPLATES };
export const SCHEMA_VERSION = 2;
const OPTIONAL_FIELDS = ['railInvoice', 'ktxSchedule', 'flightTrack', 'flightStop', 'railShowIssuer', 'marketingFlightNumber'];
export const FIELDS = ['type', 'template', 'origin', 'destination', 'originCity', 'destinationCity', 'originCode', 'destinationCode', 'service', 'departureDate', 'departureTime', 'arrivalDayOffset', 'arrivalTime', ...ACTUAL_FLIGHT_FIELDS, 'flightDistance', 'flightTrack', 'flightStop', 'departureZone', 'arrivalZone', 'passenger', 'identity', 'carriage', 'seat', 'seatClass', 'railStanding', 'price', 'orderNumber', 'ticketNumber', 'saleCode', 'issuer', 'railShowIssuer', 'gate', 'departureTerminal', 'arrivalTerminal', 'boardingDayOffset', 'boardingTime', 'aircraft', 'aircraftRegistration', 'railBureau', 'railModel', 'railTrainsets', 'railPowerSupply', 'railMileage', 'railRunner', 'railCarOwner', 'railPlatform', 'railRoute', 'railJourney', 'ktxSchedule', 'railInvoice', ...Object.keys(SUPPLEMENT_FIELDS), 'pnr', 'ticketMarks', 'ticketCode', 'boardingCode', 'boardingCodeSource', 'boardingLegIndex', ...BOARDING_METADATA_FIELDS, 'lookupValues', 'fieldSources', 'provenance', 'deleted'];
const flightFields = FIELDS.filter(field => field !== 'orderNumber' && field !== 'ktxSchedule');
const railFields = FIELDS.filter(field => field !== 'ktxSchedule' && (field === 'arrivalDayOffset' || !DAY_OFFSET_FIELDS.includes(field)));
const ktxFields = [...railFields.filter(field => field !== 'passenger' && field !== 'identity' && !ACTUAL_FLIGHT_FIELDS.includes(field)), 'ktxSchedule'];
export function fieldsForRecord(record) {
  if (record.type === 'flight') return flightFields;
  return isKtxTicket(record) ? ktxFields : railFields;
}
export const RECORD_METADATA_FIELDS = ['id', 'createdAt', 'updatedAt', 'sources', 'lockedFields', 'railFieldDates'];
export const isLockableField = (field, fields) => fields.includes(field) &&
  !['originCity', 'destinationCity', 'lookupValues', 'fieldSources', 'boardingCodeSource'].includes(field);
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
export const now = () => new Date().toISOString();
export const clone = value => structuredClone(value);
export const sameRecords = (a, b) => JSON.stringify([...a].sort((x, y) => x.id.localeCompare(y.id))) === JSON.stringify([...b].sort((x, y) => x.id.localeCompare(y.id)));
export function deletionMarker(record, updatedAt = record.updatedAt) {
  return { id: record.id, deleted: true, updatedAt: typeof updatedAt === 'string' ? updatedAt : now() };
}
export function createRecord(values = {}) {
  const record = Object.fromEntries(FIELDS.filter(key => !OPTIONAL_FIELDS.includes(key)).map(k => [k, '']));
  Object.assign(record, { id: crypto.randomUUID(), type: 'rail', template: DEFAULT_RAIL_TEMPLATE, departureZone: 'Asia/Shanghai', arrivalZone: 'Asia/Shanghai', provenance: 'commemorative', deleted: false, ticketMarks: [], sources: [], lockedFields: [], createdAt: now(), updatedAt: now() });
  for (const k of [...FIELDS, ...RECORD_METADATA_FIELDS]) if (Object.hasOwn(values, k)) record[k] = JOURNEY_DATE_FIELDS.includes(k) ? journeyDate(values[k]) : clone(values[k]);
  record.fieldSources=normalizeFieldSources(record.fieldSources);
  const source=importFieldSource(values.sources?.[0]?.kind);
  if (source && !Object.hasOwn(values, 'fieldSources')) {
    const provided = Object.keys(values).filter(key => FIELDS.includes(key));
    const years = JOURNEY_DATE_FIELDS.filter(key => record[key]?.year).map(key => key + 'Year');
    markFieldSources(record, [...provided, ...years], source);
  }
  for(const key of ['type','template','departureZone','arrivalZone','provenance'])if(!record.fieldSources[key] && !Object.hasOwn(values,key))record.fieldSources[key]='default';
  return validateRecord(record);
}
export function validDate(value) {
  if (!value) return true;
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1800 || year > 2200 || (month !== undefined && (month < 1 || month > 12))) return false;
  return day === undefined || (day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate());
}
export function validateRecord(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('票据不是有效对象');
  if (!validId(input.id)) throw new Error('票据ID无效');
  if (Object.hasOwn(input, 'deleted') && typeof input.deleted !== 'boolean') throw new Error('删除状态须为布尔值');
  if (input.deleted === true) return deletionMarker(input);
  if (!['rail', 'flight'].includes(input.type)) throw new Error('未知交通方式');
  if (!Object.hasOwn(TEMPLATES, input.template)) throw new Error('不支持的票面样式');
  if ((input.type === 'flight') !== input.template.startsWith('air-')) throw new Error('票面与交通方式不匹配');
  const fields = fieldsForRecord(input);
  const out = { id: input.id };
  for (const field of fields) {
    if (field === 'flightTrack' || field === 'flightStop' || field === 'ktxSchedule') continue;
    if (field === 'railShowIssuer') {
      if (isRailReceiptTemplate(input.template) && input.railShowIssuer === true) out.railShowIssuer = true;
      continue;
    }
    if (Object.hasOwn(SUPPLEMENT_FIELDS, field) && input.template !== 'rail-supplement') continue;
    if (field === 'railInvoice') {
      const invoice = input.type === 'rail' ? normalizeRailInvoice(input.railInvoice) : undefined;
      if (invoice) out.railInvoice = invoice;
      continue;
    }
    if (JOURNEY_DATE_FIELDS.includes(field)) {out[field]=storedJourneyDate(input[field]);continue;}
    if (DAY_OFFSET_FIELDS.includes(field)) {
      const offset = input[field] ?? '';
      if (offset !== '' && !isDayOffset(offset, field, input.type)) {
        throw new Error(`字段 ${field} 只能为 ${dayOffsets(field, input.type).join('、')}`);
      }
      out[field] = offset;
      continue;
    }
    if (field === 'fieldSources') { out.fieldSources = normalizeFieldSources(input.fieldSources); continue; }
    if (field === 'lookupValues') { out.lookupValues = normalizeLookupValues(input.lookupValues, input.type); continue; }
    if (field === 'railStanding') { out.railStanding = input.type === 'rail' && input.railStanding === true; continue; }
    if (field === 'deleted') { out.deleted = false; continue; }
    if (field === 'ticketMarks') { out.ticketMarks = normalizeMarks(input.ticketMarks); continue; }
    if (field === 'ticketCode') { out.ticketCode = normalizeTicketCode(input.ticketCode); continue; }
    if (field === 'boardingCode') { out.boardingCode = normalizeBoardingCode(input.boardingCode); continue; }
    if (field === 'railRoute') { out.railRoute = normalizeRailRoute(input.railRoute); continue; }
    if (field === 'railJourney') { out.railJourney = isKtxTicket(input) ? '' : normalizeRailJourney(input.railJourney); continue; }
    if (input[field] !== undefined && typeof input[field] !== 'string') throw new Error(`字段 ${field} 必须为文字`);
    out[field] = (input[field] || '').slice(0, 1000);
  }
  out.seatClass = normalizeSeatClass(out.seatClass, out.type);
  if (out.type === 'rail' && ['无座', '站票'].includes(out.seatClass)) throw new Error('请填写席别，并单独选择无座');
  if (out.railStanding) out.seat = '';
  out.aircraft = normalizeAircraft(out.aircraft);
  out.railBureau = normalizeRailBureau(out.railBureau);
  out.railTrainsets = normalizeRailTrainsets(out.railTrainsets);
  const railModel=splitRailModel(out.railModel);out.railModel=railModel.model;
  out.railPowerSupply=normalizeRailPowerSupply(out.railPowerSupply || railModel.powerSupply);
  for (const [field,label] of [['railMileage','铁路里程'],['flightDistance','航程距离']]) if(out[field] && (!/^(?:0|[1-9]\d{0,5})(?:\.\d{1,3})?$/.test(out[field]) || Number(out[field])>100000))throw new Error(label+'须为 0 至 100000 km，可保留三位小数');
  if (out.type === 'flight') {
    out.service = flightNumber(out.service);
    out.marketingFlightNumber = flightNumber(out.marketingFlightNumber);
    if (out.marketingFlightNumber && !flightCarrierCode(out.marketingFlightNumber)) {
      throw Object.assign(new Error('营销航班号请填完整号码，如 CA7941。'), { fields: ['marketingFlightNumber'] });
    }
    const count = out.checkedBaggageCount.normalize('NFKC').trim();
    const weight = out.checkedBaggageWeight.normalize('NFKC').trim();
    if (count && (!/^\d{1,4}$/.test(count) || Number(count) > 2997)) throw new Error('托运行李件数须为 0 至 2997 的整数');
    if (weight && !/^\d{1,6}(?:\.\d{1,3})?$/.test(weight)) throw new Error('托运行李总重请填写公斤数，最多三位小数');
    out.checkedBaggageCount = count ? String(Number(count)) : '';
    out.checkedBaggageWeight = weight ? String(Number(weight)) : '';
  }
  if (out.type !== 'flight' || !out.marketingFlightNumber) delete out.marketingFlightNumber;
  for (const field of ['departureTime', 'arrivalTime', 'boardingTime', 'actualDepartureTime', 'actualArrivalTime']) if (out[field] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(out[field])) throw new Error('时间请填写 HH:mm');
  for (const field of ['departureZone', 'arrivalZone']) if (out[field] && !isStoredTimeZone(out[field])) throw new Error('请填写有效时区，例如 Asia/Shanghai');
  if (out.price === RAIL_POINTS_FARE) {
    if (out.type !== 'rail' || isRefundReceipt(out)) throw new Error('此票据的票价须为金额');
  } else if (out.price && !/^\d{1,9}(\.\d{1,2})?$/.test(out.price)) throw new Error('票价请填写正数，最多两位小数');
  if (isKtxTicket(out)) {
    const service = ktxService(out.service);
    if (out.service && !service) throw Object.assign(new Error('请填写有效的 KTX 车次。'), { fields: ['service'] });
    out.service = service;
    const schedule = normalizeKtxSchedule(input);
    if (schedule) out.ktxSchedule = schedule;
    const times = ktxRideTimes(out, schedule);
    Object.assign(out, times);
    markFieldSources(out, ['ktxSchedule', ...Object.keys(times)], 'korail');
    out.railModel = KTX_MODEL;
    out.fieldSources.railModel = 'default';
    delete out.fieldSources.railJourney;
    for (const side of ['origin', 'destination']) {
      if (out[side] && !ktxStation(out[side])) throw Object.assign(new Error('请选择京釜高速线车站。'), { fields: [side] });
    }
    if (out.origin && out.destination && !ktxRange(out)) {
      throw Object.assign(new Error('请选择往釜山方向的乘坐区间。'), { fields: ['destination'] });
    }
    if (out.price && !/^\d{1,9}$/.test(out.price)) throw Object.assign(new Error('韩元票价请填写整数。'), { fields: ['price'] });
  }
  for (const key of ['railSupplementFee', 'railSupplementSurcharge']) {
    if (out[key] && !/^\d{1,9}(\.\d{1,2})?$/.test(out[key])) throw new Error(SUPPLEMENT_FIELDS[key] + '须为非负金额，最多两位小数');
  }
  out.createdAt = typeof input.createdAt === 'string' ? input.createdAt : now();
  out.updatedAt = typeof input.updatedAt === 'string' ? input.updatedAt : now();
  out.sources = (Array.isArray(input.sources) ? input.sources : []).slice(0, 200).filter(s => s && typeof s === 'object').map(s => ({ kind: String(s.kind || 'manual').slice(0, 80), label: String(s.label || '').slice(0, 300), at: String(s.at || now()).slice(0, 40) }));
  out.sources.sort((a, b) => wireOrder(JSON.stringify(a), JSON.stringify(b)));
  out.lockedFields = [...new Set((Array.isArray(input.lockedFields) ? input.lockedFields : []).filter(field => isLockableField(field, fields)))].sort();
  if (isElectronicRailReceipt(out)) {
    for (const field of PAPER_TICKET_NUMBERS) {
      delete out[field];
      delete out.fieldSources[field];
    }
    out.lockedFields = out.lockedFields.filter(field => !PAPER_TICKET_NUMBERS.includes(field));
  }
  if (out.type !== 'flight' || !out.boardingCode) {
    for (const field of BOARDING_FIELDS) out[field] = '';
  } else {
    if (!['original', 'generated'].includes(out.boardingCodeSource)) throw new Error('条码来源无效');
    if (!/^[0-3]$/.test(out.boardingLegIndex)) throw new Error('条码航段无效');
    if (out.boardingCodeSource === 'original') {
      const boarding = readBoardingCode(out.boardingCode);
      const index = Number(out.boardingLegIndex);
      if (index >= (boarding?.legCount ?? 1)) throw new Error('条码航段无效');
    } else if (out.boardingLegIndex !== '0') throw new Error('条码航段无效');
  }
  if (out.boardingCodeSource !== 'original' || out.fieldSources.marketingCarrier !== 'barcode') {
    out.marketingCarrier = '';
    delete out.fieldSources.marketingCarrier;
  }
  normalizePlaces(out);
  for (const side of ['origin','destination']) out[side+'City']=cityLabel(out,side);
  if (out.railRoute && !railRouteMatches(out)) out.railRoute = '';
  const flightTrack = normalizeFlightTrack(out, input.flightTrack);
  if (flightTrack) out.flightTrack = flightTrack;
  const flightStop = normalizeFlightStop(out, input.flightStop);
  if (flightStop) out.flightStop = flightStop;
  else delete out.fieldSources.flightStop;
  if (out.railJourney && !railJourneyMatches(out)) {
    if(out.railJourney.distanceQueriedAt && !out.lockedFields.includes('railMileage'))out.railMileage='';
    out.railJourney = '';
  }
  out.lookupValues=Object.fromEntries(Object.entries(out.lookupValues).filter(([key,value])=>JSON.stringify(out[key])===JSON.stringify(value) && !out.lockedFields.includes(key) && hasFieldValue(out[key])).map(([key])=>[key,out[key]]));
  refreshGeneratedCode(out);
  out.fieldSources=Object.fromEntries(Object.entries(out.fieldSources).filter(([key,kind])=>
    isFieldSourceEntry(key,kind,fields) && (kind==='manual' || hasFieldValue(sourceFieldValue(out,key)))));
  const dates = normalizeRailFieldDates(out, input.railFieldDates);
  if (Object.keys(dates).length) out.railFieldDates = dates;
  return out;
}
export function archive(records, { preserveFields = false } = {}) {
  return { format: 'xingji-archive', schemaVersion: SCHEMA_VERSION, exportedAt: now(),
    records: preserveFields ? records : records.map(validateRecord) };
}
export function readArchive(input, { preserveFields = false } = {}) {
  if (!input || input.format !== 'xingji-archive' || input.schemaVersion !== SCHEMA_VERSION || !Array.isArray(input.records)) throw new Error('档案格式无效');
  return preserveFields ? input.records : validateRecords(input.records);
}
export function validateRecords(input) {
  if (!Array.isArray(input)) throw new Error('档案格式无效');
  const records = input.map((record, index) => {
    try { return validateRecord(record); }
    catch (error) { throw new Error(`第 ${index + 1} 条票据：${error.message}`, { cause: error }); }
  });
  if (new Set(records.map(r => r.id)).size !== records.length) throw new Error('备份包含重复ID');
  return records;
}
function joinRecords(existing, incoming) {
  existing.updatedAt = [existing.updatedAt, incoming.updatedAt].sort().at(-1);
  if (existing.deleted || incoming.deleted) {
    existing.deleted = true;
    return;
  }
  const empty = value => !hasFieldValue(value);
  for (const field of FIELDS) {
    if (['lookupValues','fieldSources'].includes(field) || BOARDING_FIELDS.includes(field) || field === 'deleted') continue;
    const fromInvoice = railInvoiceFieldLocked(incoming,field) && !railInvoiceFieldLocked(existing,field) && !railBarcodeFieldLocked(existing,field);
    if (!fromInvoice && existing.lockedFields.includes(field)) continue;
    if (fromInvoice || incoming.lockedFields.includes(field) || (empty(existing[field]) && !empty(incoming[field]))) takeField(existing,incoming,field);
  }
  const missingCode = !existing.boardingCode;
  if(!existing.lockedFields.includes('boardingCode') && (incoming.lockedFields.includes('boardingCode') || missingCode))takeBoardingCode(existing,incoming);
  existing.sources = union(existing.sources, incoming.sources);
  existing.lockedFields = union(existing.lockedFields, incoming.lockedFields);
  existing.createdAt = [existing.createdAt, incoming.createdAt].sort()[0];
}
export function deduplicateRecords(records) {
  const byId = new Map();
  // When copies share an ID, prefer the named copy for otherwise unmarked values.
  const ordered = records.map((record, index) => ({ record: validateRecord(record), index })).sort((a, b) => Number(!!b.record.passenger) - Number(!!a.record.passenger) || a.index - b.index);
  for (const entry of ordered) {
    const existing = byId.get(entry.record.id);
    if (!existing) byId.set(entry.record.id, entry);
    else {
      joinRecords(existing.record, entry.record);
      existing.index = Math.min(existing.index, entry.index);
    }
  }
  return [...byId.values()].sort((a, b) => a.index - b.index).map(({ record }) => validateRecord(record));
}
function backupTripKey(record) {
  if (record.deleted || !fullDate(record.departureDate)) return '';
  const service = record.type === 'flight' ? flightNumberKey(record.service) : ticketServiceNumber(record.service);
  return service ? JSON.stringify([record.type, ticketKind(record), service, calendarDate(record.departureDate)]) : '';
}
export function mergeBackupRecords(records, backupRecords) {
  const before = new Map(records.map(record => [record.id, record]));
  const activeTrips = new Set(records.map(backupTripKey).filter(Boolean));
  const imported = [];
  for (const record of backupRecords) {
    if (record.deleted) continue;
    requireCompleteIdentity(record.identity);
    const trip = backupTripKey(record);
    if (before.get(record.id)?.deleted) {
      if (trip && activeTrips.has(trip)) continue;
      imported.push({ ...record, id: crypto.randomUUID(), updatedAt: now() });
    } else {
      imported.push(record);
    }
    if (trip) activeTrips.add(trip);
  }
  const merged = deduplicateRecords([...records, ...imported]);
  for (const record of merged) {
    const previous = before.get(record.id);
    if (previous && !equal(record, previous)) record.updatedAt = now();
  }
  return merged;
}
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function union(a = [], b = []) { return [...new Map([...a, ...b].map(x => [JSON.stringify(x), x])).values()].sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))); }
export function mergeThreeWay(baseRecords, localRecords, remoteRecords) {
  const base = new Map(baseRecords.map(r => [r.id, r]));
  const local = new Map(localRecords.map(r => [r.id, r]));
  const remote = new Map(remoteRecords.map(r => [r.id, r]));
  const records = []; const conflicts = [];
  for (const id of new Set([...base.keys(), ...local.keys(), ...remote.keys()])) {
    const b = base.get(id), l = local.get(id), r = remote.get(id);
    if (!l) { if (r) records.push(clone(r)); continue; }
    if (!r) { records.push(clone(l)); continue; }
    if (l.deleted || r.deleted) {
      const kept = l.deleted ? r : l;
      const changed = !kept.deleted && b && FIELDS.some(field => field !== 'deleted' && !equal(kept[field], b[field]));
      const marker = deletionMarker(l.deleted ? l : r, [l.updatedAt, r.updatedAt].sort().at(-1));
      if (changed) conflicts.push({ id, field: 'deleted', base: b.deleted, local: l.deleted, remote: r.deleted, context: { local: clone(l), remote: clone(r) } });
      records.push(marker);
      continue;
    }
    const merged = clone(l);
    merged.lockedFields = union(l.lockedFields, r.lockedFields);
    for (const field of FIELDS.filter(key=>!['lookupValues','fieldSources'].includes(key) && !BOARDING_FIELDS.includes(key))) {
      const lv = l[field], rv = r[field], bv = b?.[field];
      const trackFieldLock=[b,l,r].some(record=>record && (profileMatchFieldLocked(record,field) || railBarcodeFieldLocked(record,field) || railImportFieldLocked(record,field)));
      const ls=fieldState(l,field,trackFieldLock),rs=fieldState(r,field,trackFieldLock),bs=fieldState(b,field,trackFieldLock);
      if(equal(lv,rv)){
        let owner=r.lockedFields.includes(field) || (isAutomatic(l,field) && !isAutomatic(r,field)) ? r : l;
        if(trackFieldLock && equal(rs,bs))owner=l;
        else if(trackFieldLock && equal(ls,bs))owner=r;
        takeField(merged,owner,field,trackFieldLock);continue;
      }
      if(equal(rs,bs)){takeField(merged,l,field,trackFieldLock);continue;}
      if (!b) {
        const empty = value => !hasFieldValue(value);
        const ll = l.lockedFields.includes(field), rl = r.lockedFields.includes(field);
        if (empty(lv) && !ll) { takeField(merged,r,field,trackFieldLock); continue; }
        if (empty(rv) && !rl) { takeField(merged,l,field,trackFieldLock); continue; }
        if (ll !== rl) { takeField(merged,rl ? r : l,field,trackFieldLock); continue; }
        if (['template', 'provenance', 'departureZone', 'arrivalZone'].includes(field) && !ll && !rl) continue;
      }
      if (equal(ls,bs))takeField(merged,r,field,trackFieldLock);
      else {
        takeField(merged,l,field,trackFieldLock);
        conflicts.push({id,field,base:bv,local:lv,remote:rv,fieldSources:{local:l.fieldSources[field],remote:r.fieldSources[field]},...(trackFieldLock ? {trackFieldLock} : {}),...(trackFieldLock || LOOKUP_FIELDS.includes(field) ? {context:{local:clone(l),remote:clone(r)}} : {})});
      }
    }
    merged.sources = union(l.sources, r.sources);
    mergeBoardingCode(b,l,r,merged,conflicts);
    if(!conflicts.some(conflict=>conflict.id===id))refreshGeneratedCode(merged);
    merged.updatedAt = [l.updatedAt, r.updatedAt].sort().at(-1);
    records.push(merged);
  }
  return { records, conflicts };
}
const wireOrder = (a, b) => a < b ? -1 : a > b ? 1 : 0;
export const yearOf = r => String((!r.deleted && journeyDate(r.departureDate)?.year) || 'unknown');
export function partition(records) {
  const years = {};
  for (const record of records) (years[yearOf(record)] ||= []).push(record);
  for (const rs of Object.values(years)) rs.sort((a, b) => wireOrder(a.id, b.id));
  return years;
}
export function formatDate(value) { return value ? dateLabel(value) : '日期待补充'; }
