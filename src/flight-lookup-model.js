import {sameDate} from './journey-date.js';
import { createRecord, validDate } from './model.js';
import { AIRPORT_TIMEZONES } from './data/airport-timezones.js';
import { normalizeAircraftRegistration, reconcileAircraft } from './aircraft.js';
import { flightAirportCode, flightQuery, isAirportCode } from './flight-query.js';
import { flightNumberKey } from './flight-number.js';
import { flightLookupService } from './record-kind.js';
import { normalizeFlightStop } from './flight-stop.js';
import { ticketFieldLocked } from './barcode-fields.js';
import { OPTIONAL_FLIGHT_TIMES, FLIGHT_TIME_PAIRS, flightDayOffset, isFlightDayOffset } from './flight-days.js';
import { hasFieldValue } from './field-sources.js';
import { BOARDING_CHANGE_FIELDS, isScannedBoardingDetail } from './boarding-metadata.js';

const clean = value => typeof value === 'string' && !/^(?:-+|null|undefined|n\/?a)$/i.test(value.trim()) ? value.trim().slice(0, 1000) : '';

function airportTime(value, zone) {
  const text = clean(value), match = text.match(/^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!match || !validDate(match[1])) return null;
  if (!match[4]) return { date: match[1], time: `${match[2]}:${match[3]}` };
  const instant = new Date(text.replace(' ', 'T'));
  if (!zone || !Number.isFinite(instant.getTime())) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function optionalFlightTime(departure, event, dayField) {
  const day = event ? flightDayOffset(departure.date, event.date, dayField) : '';
  if (day !== '') return { [dayField]: day, [FLIGHT_TIME_PAIRS[dayField]]: event.time };
}

function scheduleRow(row, fnum) {
  if (!row || flightNumberKey(row.FlightNo) !== flightNumberKey(fnum)) return;
  const dep = clean(row.FlightDepcode).toUpperCase(), arr = clean(row.FlightArrcode).toUpperCase();
  if (!isAirportCode(dep) || !isAirportCode(arr)) return;
  const departure = airportTime(row.FlightDeptimePlanDate, AIRPORT_TIMEZONES[dep]);
  if (!departure) return;
  const arrival = airportTime(row.FlightArrtimePlanDate, AIRPORT_TIMEZONES[arr]);
  const scheduled = [undefined, null, '', '0', 0].includes(row.LegFlag ?? row.legFlag);
  const rawCount = row.StopFlag ?? row.stopFlag;
  const number = typeof rawCount === 'string' && /^\d+$/.test(rawCount.trim()) ? Number(rawCount) : rawCount;
  const count = Number.isSafeInteger(number) && number >= 0 ? number : undefined;
  const airport = clean(row.StopAirportCode ?? row.stopAirportCode).toUpperCase();
  return { row, dep, arr, departure, arrival, scheduled, count, airport };
}

const localTime = time => time && `${time.date}T${time.time}`;

function stopFromLegs({ dep, arr, departure, arrival }, legs) {
  if (!arrival) return '';
  const starts = legs.filter(leg => leg.dep === dep && leg.arr !== dep && leg.arr !== arr &&
    localTime(leg.departure) === localTime(departure));
  const ends = legs.filter(leg => leg.arr === arr && localTime(leg.arrival) === localTime(arrival));
  const stops = new Set(starts.filter(first => ends.some(last =>
    first.arr === last.dep && localTime(first.arrival) <= localTime(last.departure))).map(leg => leg.arr));
  return stops.size === 1 ? stops.values().next().value : '';
}

function stopEvidenceFor(whole, legs) {
  const { dep, arr, count, airport } = whole;
  if (!whole.scheduled || dep === arr) return;
  if (count === 0 || count > 1) return { count };
  if (airport && !isAirportCode(airport)) return;
  const stop = airport && airport !== dep && airport !== arr ? airport : stopFromLegs(whole, legs);
  if (count === 1 || stop) return { count: 1, airport: stop };
}

function confirmedStopAirport(evidence) {
  if (evidence.some(value => value.count !== 1)) return;
  const airports = new Set(evidence.map(value => value.airport).filter(Boolean));
  if (airports.size === 1) return airports.values().next().value;
}

export function flightCandidates(result, input) {
  const query = flightQuery(input);
  const payload = flightPayload(result);
  if (payload?.kind !== 'collection' || !Array.isArray(payload.items)) throw new Error('航班返回结构不符合工具定义，未修改票据');
  if (payload.items.length > 100) throw new Error('候选航班过多，请补充起降机场后再查询');
  const candidates = new Map();
  const schedules = payload.items.map(row => scheduleRow(row, query.fnum)).filter(Boolean);
  const legs = schedules.filter(item => item.scheduled && item.arrival && !item.count && !item.airport);
  for (const item of schedules) {
    const { row, dep, arr, departure, arrival } = item;
    if (departure.date !== query.date || (query.dep && query.dep !== dep) || (query.arr && query.arr !== arr)) continue;
    const actualDeparture = airportTime(row.FlightDeptimeDate, AIRPORT_TIMEZONES[dep]), actualArrival = airportTime(row.FlightArrtimeDate, AIRPORT_TIMEZONES[arr]);
    const primaryBoarding = plannedBoarding(row.scheduledBoardingTime, departure, AIRPORT_TIMEZONES[dep]);
    const alternateBoarding = plannedBoarding(row.FlightBoardingTimePlanDate, departure, AIRPORT_TIMEZONES[dep]);
    const boarding = primaryBoarding?.boardingDayOffset === undefined && primaryBoarding?.boardingTime === alternateBoarding?.boardingTime
      ? alternateBoarding : primaryBoarding ?? alternateBoarding;
    // The tool defines kilometres, without certifying a sum of actual track points.
    const distance = typeof row.distance === 'number' || typeof row.distance === 'string' ? String(row.distance).trim() : '';
    const record = { type: 'flight', template: 'air-boarding-pass', service: query.fnum, departureDate: departure.date, departureTime: departure.time,
      origin: dep, originCode: dep, destination: arr, destinationCode: arr,
      ...optionalFlightTime(departure, arrival, 'arrivalDayOffset'),
      ...optionalFlightTime(departure, actualDeparture, 'actualDepartureDayOffset'),
      ...optionalFlightTime(departure, actualArrival, 'actualArrivalDayOffset'),
      flightDistance: /^(?:0|[1-9]\d{0,5})(?:\.\d{1,3})?$/.test(distance) && Number(distance) > 0 && Number(distance) <= 100000 ? distance : '',
      departureTerminal: clean(row.FlightDepTerminal) || clean(row.FlightHTerminal),
      arrivalTerminal: clean(row.FlightArrTerminal) || clean(row.FlightTerminal), gate: clean(row.BoardGate),
      ...boarding };
    const key = JSON.stringify(record);
    if (!candidates.has(key)) candidates.set(key, { record, aircraftValues: new Set(), registrations: new Set(), stopEvidence: [] });
    const { aircraftValues, registrations, stopEvidence } = candidates.get(key);
    const evidence = stopEvidenceFor(item, legs);
    if (evidence) stopEvidence.push(evidence);
    for (const value of [row.miniAirplaneModels, row.generic, row.aircraftType]) {
      aircraftValues.add(Number.isInteger(value) ? String(value) : clean(value));
    }
    const registration = normalizeAircraftRegistration(row.aircraftNumber) || normalizeAircraftRegistration(row.AircraftNumber);
    if (registration) registrations.add(registration);
  }
  return [...candidates.values()].map(({ record, aircraftValues, registrations, stopEvidence }) => {
    const { name, conflicts } = reconcileAircraft(aircraftValues);
    const airport = confirmedStopAirport(stopEvidence);
    const flightStop = airport ? {
      fnum: query.fnum, date: query.date, dep: record.originCode, arr: record.destinationCode, airport
    } : undefined;
    const candidate = createRecord({ ...record, aircraft: name, aircraftRegistration: registrations.size === 1 ? [...registrations][0] : '', flightStop });
    return conflicts.length ? { ...candidate, aircraftConflicts: conflicts } : candidate;
  });
}

function flightPayload(result) {
  let payload = result?.structuredContent;
  if (!payload) {
    const text = result?.content?.filter(part => part.type === 'text').map(part => part.text).join('\n') || '';
    try { payload = JSON.parse(text); } catch { throw new Error('尚未识别航班返回结构，未修改票据'); }
  }
  if (result.isError || payload?.error) throw new Error('飞常准未能完成查询，请检查账户权益或稍后重试');
  return payload;
}

function plannedBoarding(value, departure, zone) {
  const text = clean(value);
  if (/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(text)) return { boardingTime: text.slice(0, 5) };
  return optionalFlightTime(departure, airportTime(text, zone), 'boardingDayOffset');
}

export function rotationRegistration(result, query) {
  const item = flightPayload(result)?.item;
  const flight = item?.currentFlight;
  const key = flightNumberKey(query.fnum);
  if (!query.dep || !query.arr || flightNumberKey(item?.fnum) !== key || item?.date !== query.date ||
    flightNumberKey(flight?.fnum) !== key || flight?.departureCode !== query.dep || flight?.arrivalCode !== query.arr) return '';
  const registration = normalizeAircraftRegistration(item.aircraftNumber), current = normalizeAircraftRegistration(flight.aircraftNumber);
  return registration && current && registration !== current ? '' : current || registration;
}

// Public schedules cannot supply a passenger, fare, seat, cabin, PNR or barcode.
const scheduleFields = ['departureTime', 'flightDistance', 'aircraft', 'gate'];
const airportTerminals = [['origin', 'departureTerminal'], ['destination', 'arrivalTerminal']];
const timePairs = Object.entries(OPTIONAL_FLIGHT_TIMES);
const canFill = (record, field) => !hasFieldValue(record[field]) && !record.lockedFields?.includes(field) && !ticketFieldLocked(record, field);
const canFillFlightStop = record => canFill(record, 'flightStop') && record.fieldSources?.flightStop !== 'manual';
const canCompletePair = (record, [first, second]) =>
  (canFill(record, first) && (hasFieldValue(record[second]) || canFill(record, second))) ||
  (canFill(record, second) && hasFieldValue(record[first]));

export function flightLookupNeeds(record) {
  let airports = false, terminals = false;
  for (const [side, terminal] of airportTerminals) {
    const code = side + 'Code';
    if (flightAirportCode(record, side) === undefined) continue;
    airports ||= Boolean(canCompletePair(record, [side, code]));
    terminals ||= canFill(record, terminal);
  }
  return {
    schedule: airports || [...scheduleFields, 'boardingTime'].some(field =>
      canFill(record, field) || isScannedBoardingDetail(record, field)) || timePairs.some(pair => canCompletePair(record, pair)),
    terminals,
    registration: canFill(record, 'aircraftRegistration'),
    stopover: canFillFlightStop(record)
  };
}

const sameFlight = (record, candidate) => record.type === 'flight' && candidate.type === 'flight' &&
  flightNumberKey(flightLookupService(record)) === flightNumberKey(flightLookupService(candidate)) && sameDate(record.departureDate, candidate.departureDate);

export function scannedBoardingChanges(record, candidate) {
  const fields = BOARDING_CHANGE_FIELDS.filter(key => isScannedBoardingDetail(record, key) && candidate[key]);
  if (!fields.length || !sameFlight(record, candidate) || !airportTerminals.every(([side]) => {
    const current = flightAirportCode(record, side);
    return current && current === flightAirportCode(candidate, side);
  })) return [];
  const gateKey = value => value.normalize('NFKC').replace(/\s+/gu, '').toUpperCase();
  return fields.flatMap(key => {
    const previous = record[key];
    const value = key === 'gate' ? gateKey(candidate[key]) : candidate[key];
    if (!value || (key === 'gate' ? gateKey(previous) : previous) === value) return [];
    return [{ key, previous, value }];
  });
}

export function flightCompletion(record, candidate) {
  if (!sameFlight(record, candidate)) return {};
  const changes = {};
  const fill = field => { if (canFill(record, field) && hasFieldValue(candidate[field])) changes[field] = candidate[field]; };
  for (const [side, terminal] of airportTerminals) {
    const code = side + 'Code', existing = flightAirportCode(record, side), found = flightAirportCode(candidate, side);
    if (existing === undefined || !found || (existing && existing !== found)) return {};
    if (canCompletePair(record, [side, code])) { fill(side); fill(code); }
    fill(terminal);
  }
  for (const field of [...scheduleFields, 'aircraftRegistration']) fill(field);
  if (candidate.boardingTime && (record.boardingTime === candidate.boardingTime || canFill(record, 'boardingTime')) &&
      (!hasFieldValue(record.boardingDayOffset) || !hasFieldValue(candidate.boardingDayOffset) ||
       record.boardingDayOffset === candidate.boardingDayOffset)) {
    fill('boardingTime');
    fill('boardingDayOffset');
  }
  for (const pair of timePairs) {
    const [day, time] = pair;
    if (!isFlightDayOffset(candidate[day], day) || !candidate[time]) continue;
    if ((isFlightDayOffset(record[day], day) && record[day] !== candidate[day]) || (record[time] && record[time] !== candidate[time])) continue;
    if (!canCompletePair(record, pair)) continue;
    fill(day);
    fill(time);
  }
  if (canFillFlightStop(record)) {
    const stop = normalizeFlightStop({ ...record, ...changes }, candidate.flightStop);
    if (stop) changes.flightStop = stop;
  }
  return changes;
}
