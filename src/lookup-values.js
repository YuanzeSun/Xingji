import { flightLookupService } from './record-kind.js';
import {placeIdentity} from './places.js';
import {hasFieldValue,markFieldSources,importFieldSource,isRailLookupSource,railTimetableSource} from './field-sources.js';
import {ACTUAL_FLIGHT_FIELDS, DAY_OFFSET_FIELDS, isDayOffset} from './journey-days.js';
import {ticketFieldLocked} from './barcode-fields.js';
import { isScannedBoardingDetail } from './boarding-metadata.js';

export const LOOKUP_FIELDS = ['railBureau','railModel','railTrainsets','railPowerSupply','railMileage','railRunner','railCarOwner','railPlatform','departureTime','arrivalDayOffset','arrivalTime','boardingDayOffset','boardingTime',...ACTUAL_FLIGHT_FIELDS,'flightDistance','aircraft','aircraftRegistration','departureTerminal','arrivalTerminal','gate','origin','destination','originCode','destinationCode'];
export function isLookupValue(record, key) {
  return Object.hasOwn(record.lookupValues || {}, key) &&
    record.lookupValues[key] === record[key] && !record.lockedFields?.includes(key);
}
export function normalizeLookupValues(input, type) {
  if(!input)return {};
  if(typeof input!=='object' || Array.isArray(input))throw new Error('自动补全来源格式不正确');
  const result={};
  for(const key of Object.keys(input).sort()){
    const value = input[key];
    const valid = LOOKUP_FIELDS.includes(key) &&
      (DAY_OFFSET_FIELDS.includes(key) ? isDayOffset(value, key, type) : typeof value === 'string' && value.length <= 1000);
    if (!valid) throw new Error(`自动补全来源字段不正确：lookupValues.${key}`);
    result[key] = value;
  }
  return result;
}
export function markManualFields(record, fields, source = 'manual') {
  fields=fields.filter(key=>!ticketFieldLocked(record,key));
  markFieldSources(record,fields,source);
  record.lookupValues={...record.lookupValues};
  const locked=new Set(record.lockedFields || []);
  for(const key of fields){locked.add(key);delete record.lookupValues[key];}
  record.lockedFields=[...locked].sort();
}
export function applyLookupValues(record, changes, automatic = true, source) {
  const confirmed = automatic && source?.kind === 'flight-lookup' ? source.replace : undefined;
  const entries = Object.entries(changes)
    .filter(([key]) => !ticketFieldLocked(record, key) &&
      (!automatic || !isScannedBoardingDetail(record, key) || confirmed?.includes(key)));
  const applied = Object.fromEntries(entries);
  record.lookupValues = { ...record.lookupValues };
  Object.assign(record, applied);
  const kind = automatic ? importFieldSource(source?.kind) || 'lookup' : 'manual';
  markFieldSources(record, Object.keys(applied), kind);
  if (isRailLookupSource(kind) && applied.railJourney) {
    const timetableKind = importFieldSource(railTimetableSource(applied.railJourney));
    if (timetableKind !== kind) markFieldSources(record, ['railJourney'], timetableKind);
  }
  const dataDate = isRailLookupSource(kind) && source.dataDate;
  if (dataDate) record.railFieldDates ??= {};
  for (const [key, value] of entries) {
    const unlocked = !record.lockedFields?.includes(key);
    const hasValue = hasFieldValue(value);
    if (!automatic && !hasValue && unlocked) delete record.fieldSources[key];
    if (!LOOKUP_FIELDS.includes(key)) continue;
    if (dataDate && hasValue) record.railFieldDates[key] = source.fieldDates?.[key] || dataDate;
    if (automatic && hasValue && unlocked) record.lookupValues[key] = value;
    else delete record.lookupValues[key];
  }
  return applied;
}
export function lookupContext(record) {
  return JSON.stringify([record.type,record.template==='rail-refund-receipt',String(flightLookupService(record) || '').replace(/\s/g,'').toUpperCase(),record.departureDate,...['origin','destination'].map(side=>placeIdentity(record,side) || record[side])]);
}
export function clearLookupValues(record) {
  const changes={};
  for(const key of Object.keys(record.lookupValues || {}))if(isLookupValue(record,key)){record[key]='';changes[key]='';}
  record.lookupValues={};record.railJourney='';record.railRoute='';
  delete record.flightStop;
  delete record.ktxSchedule;
  const removed = [...Object.keys(changes),'railJourney','railRoute','flightStop','ktxSchedule'];
  record.fieldSources={...record.fieldSources};
  if (record.railFieldDates) record.railFieldDates = { ...record.railFieldDates };
  for (const key of removed) {
    delete record.fieldSources[key];
    if (record.railFieldDates) delete record.railFieldDates[key];
  }
  return changes;
}
