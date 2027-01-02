import { KTX_STATIONS, KTX_TRACK } from './data/ktx-corridor.js';
import { calendarDate } from './journey-date.js';
import { journeyDayOffset } from './journey-days.js';

export const KTX_ROUTE_SOURCE = 'ktx-gyeongbu';
export const KTX_ZONE = 'Asia/Seoul';
export const KTX_MODEL = 'KTX-青龙号';

const stationKey = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\s()-]/g, '').replace(/[站역]$/, '');
const cities = ['高阳', '首尔', '光明', '牙山', '清州', '大田', '金泉', '大邱', '庆州', '蔚山', '釜山'];
const stations = KTX_STATIONS.map(([name, korean, english, mileage, coordinates], index) => ({
  id: 'KR:' + korean, name, korean, english, code: english.toUpperCase(), city: cities[index],
  mileage, coordinates, index, terms: [name, korean, english].map(stationKey)
}));

export function ktxStation(value) {
  const key = stationKey(value);
  return stations.find(station => station.terms.includes(key));
}

export function searchKtxStations(value) {
  const key = stationKey(value);
  return key ? stations.filter(station => station.terms.some(term => term.startsWith(key))) : stations;
}

export function ktxService(value) {
  const match = /^(?:KTX(?:-?(?:CHEONGRYONG|청룡))?\s*)?0*(\d{1,4})(?:\s*\(BUSAN\))?$/u
    .exec(String(value || '').normalize('NFKC').trim().toUpperCase());
  return match && Number(match[1]) ? 'KTX ' + Number(match[1]) : '';
}

export function ktxRange(record) {
  const from = ktxStation(record.origin), to = ktxStation(record.destination);
  if (from && to && from.index < to.index) return { from, to };
}

export function ktxMileage({ from, to }) {
  return from.mileage === null ? '' : String(Number((to.mileage - from.mileage).toFixed(1)));
}

export function ktxStopRange({ stops }, range) {
  const index = station => stops.findIndex(stop => stop.name === station.korean);
  return { from: index(range.from), to: index(range.to) };
}

export function ktxRideTimes(record, schedule) {
  const range = ktxRange(record);
  if (!schedule || !range) return { departureTime: '', arrivalDayOffset: '', arrivalTime: '' };
  const { from, to } = ktxStopRange(schedule, range);
  const { departure } = schedule.stops[from], { arrival } = schedule.stops[to];
  return {
    departureTime: departure?.slice(11) || '',
    arrivalDayOffset: arrival ? journeyDayOffset(schedule.day, arrival.slice(0, 10), 'arrivalDayOffset', 'rail') : '',
    arrivalTime: arrival?.slice(11) || ''
  };
}

export function normalizeKtxSchedule(record, schedule = record.ktxSchedule) {
  if (!schedule) return;
  const { service, day, line, stops } = schedule;
  const range = ktxRange(record);
  if (!range || !service || service !== ktxService(record.service) || day !== calendarDate(record.departureDate) || day.length !== 10) return;
  if (!Array.isArray(stops) || stops.length < 2 || stops.length > 100) return;
  const nameValid = value => typeof value === 'string' && value.trim() && value.length <= 60;
  const result = { service, day, stops: [] };
  if (nameValid(line)) result.line = line;
  let previous = day;
  for (const stop of stops) {
    if (!nameValid(stop?.name)) return;
    const item = { name: stop.name };
    for (const key of ['arrival', 'departure']) {
      const value = stop[key];
      if (!value) continue;
      if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d (?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ||
          value < previous || journeyDayOffset(day, value.slice(0, 10), 'arrivalDayOffset', 'rail') === '') return;
      item[key] = value;
      previous = value;
    }
    result.stops.push(item);
  }
  const { from, to } = ktxStopRange(result, range);
  if (from < 0 || to <= from || new Set(stops.map(stop => stop.name)).size !== stops.length) return;
  const departure = stops[from].departure;
  if (departure && !departure.startsWith(day)) return;
  return result;
}

export function buildKtxRoute(record, range, queriedAt = new Date().toISOString()) {
  const { from, to } = range;
  const segments = KTX_TRACK.slice(from.index, to.index);
  const line = segments.flat();
  const mileage = ktxMileage(range);
  const schedule = normalizeKtxSchedule(record);
  const ride = schedule && ktxStopRange(schedule, range);
  const stops = ride ? schedule.stops.slice(ride.from, ride.to + 1).map(stop => ktxStation(stop.name)).filter(Boolean) : [from, to];
  return {
    service: ktxService(record.service), origin: from.name, destination: to.name, queriedAt,
    source: KTX_ROUTE_SOURCE, segments,
    stops: stops.map(({ name, coordinates }) => ({ name, coordinates })),
    lineLabels: [{ name: '京釜高速线', coordinates: line[Math.floor(line.length / 2)],
      ...(mileage && { distanceKm: Number(mileage) }) }]
  };
}
