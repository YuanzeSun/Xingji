import { KTX_STATIONS, KTX_TRACK } from './data/ktx-corridor.js';
import { calendarDate } from './journey-date.js';
import { isDayOffset } from './journey-days.js';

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

// An absent list means the intermediate stops are unknown. An empty array means a nonstop train.
export function ktxStopRange(schedule, range) {
  const stops = [schedule.start, ...schedule.intermediateStops, schedule.end];
  return { stops, from: stops.indexOf(range.from.korean), to: stops.indexOf(range.to.korean) };
}

export function ktxRideTimes(record, schedule) {
  const range = ktxRange(record);
  const startsHere = schedule?.startTime && schedule.start === range?.from.korean;
  const endsHere = schedule?.endTime && schedule.end === range?.to.korean;
  return {
    departureTime: startsHere ? schedule.startTime : '',
    arrivalDayOffset: endsHere ? schedule.endDayOffset : '',
    arrivalTime: endsHere ? schedule.endTime : ''
  };
}

export function normalizeKtxSchedule(record, schedule = record.ktxSchedule) {
  if (!schedule) return;
  const { service, day, start, end, intermediateStops, line, startTime, endTime, endDayOffset } = schedule;
  const range = ktxRange(record);
  if (!range || !service || service !== ktxService(record.service) || day !== calendarDate(record.departureDate) || day.length !== 10) return;
  const name = value => typeof value === 'string' && value.trim() && value.length <= 60;
  if (!name(start) || !name(end)) return;
  const result = { service, day, start, end };
  if (intermediateStops !== undefined) {
    if (!Array.isArray(intermediateStops) || intermediateStops.length > 100 || !intermediateStops.every(name)) return;
    const { stops, from, to } = ktxStopRange(schedule, range);
    if (from < 0 || to <= from || new Set(stops).size !== stops.length) return;
    result.intermediateStops = [...intermediateStops];
    if (name(line)) result.line = line;
  } else if (!(ktxStation(start)?.index <= range.from.index && ktxStation(end)?.index >= range.to.index)) return;
  const time = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  if (time(startTime) && time(endTime) && isDayOffset(endDayOffset, 'arrivalDayOffset', 'rail') &&
      (endDayOffset || endTime >= startTime)) Object.assign(result, { startTime, endTime, endDayOffset });
  if (result.intermediateStops || result.startTime) return result;
}

export function buildKtxRoute(record, range, queriedAt = new Date().toISOString()) {
  const { from, to } = range;
  const segments = KTX_TRACK.slice(from.index, to.index);
  const line = segments.flat();
  const mileage = ktxMileage(range);
  const schedule = normalizeKtxSchedule(record);
  const ride = schedule?.intermediateStops && ktxStopRange(schedule, range);
  const stops = ride ? ride.stops.slice(ride.from, ride.to + 1).map(ktxStation).filter(Boolean) : [from, to];
  return {
    service: ktxService(record.service), origin: from.name, destination: to.name, queriedAt,
    source: KTX_ROUTE_SOURCE, segments,
    stops: stops.map(({ name, coordinates }) => ({ name, coordinates })),
    lineLabels: [{ name: '京釜高速线', coordinates: line[Math.floor(line.length / 2)],
      ...(mileage && { distanceKm: Number(mileage) }) }]
  };
}
