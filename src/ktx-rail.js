import { KTX_STATIONS, KTX_TRACK } from './data/ktx-corridor.js';
import { calendarDate, fullDate, journeyDate } from './journey-date.js';
import { journeyCalendarDate } from './journey-days.js';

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
  if (from && to && from.index < to.index) return { from, to, between: stations.slice(from.index + 1, to.index) };
}

export function ktxMileage({ from, to }) {
  return from.mileage === null ? '' : String(Number((to.mileage - from.mileage).toFixed(1)));
}

export function buildKtxRoute(record, range, stops, queriedAt = new Date().toISOString()) {
  const { from, to, between } = range;
  const segments = KTX_TRACK.slice(from.index, to.index);
  const line = segments.flat();
  const mileage = ktxMileage(range);
  return {
    service: ktxService(record.service), origin: from.name, destination: to.name, queriedAt,
    source: KTX_ROUTE_SOURCE, segments,
    stops: [from, ...between.filter(station => stops.has(station.name)), to]
      .map(({ name, coordinates }) => ({ name, coordinates })),
    lineLabels: [{ name: '京釜高速线', coordinates: line[Math.floor(line.length / 2)],
      ...(mileage && { distanceKm: Number(mileage) }) }]
  };
}

export function ktxTimetable(record, range, selected, queriedAt = new Date().toISOString()) {
  if (!selected.size) return '';
  if (!fullDate(record.departureDate) || !record.departureTime || !record.arrivalTime) {
    throw Object.assign(new Error('记录经停站时，请填写这段行程的出发和到达日期与时间。'), { fields: ['arrivalTime'] });
  }
  const date = calendarDate(record.departureDate);
  const boardingDate = journeyDate(record.departureDate);
  const arrivalDate = journeyCalendarDate(record, 'arrivalDayOffset');
  const trainNum = ktxService(record.service);
  const origin = range.from.name, destination = range.to.name;
  const day = 86_400_000;
  const timestamp = time => Date.parse(date + 'T' + time + ':00Z');
  const last = Date.parse(arrivalDate + 'T' + record.arrivalTime + ':00Z');
  let previous = timestamp(record.departureTime);
  const stops = [{ station: origin, trainCode: trainNum, departureDate: boardingDate, departureTime: record.departureTime }];
  for (const station of range.between) {
    const entry = selected.get(station.name);
    if (!entry) continue;
    const stop = { station: station.name, trainCode: trainNum };
    let arrived;
    for (const kind of ['arrival', 'departure']) {
      const time = entry[kind];
      if (!time) continue;
      let instant = timestamp(time);
      while (instant < previous && instant <= last) instant += day;
      if (!Number.isFinite(instant) || instant > last) {
        throw new Error(station.name + '的经停时间须在乘坐区间内，且按顺序填写。');
      }
      previous = instant;
      if (kind === 'arrival') arrived = instant;
      else if (arrived !== undefined) stop.stopMinutes = Math.round((instant - arrived) / 60_000);
      stop[kind + 'Date'] = journeyDate(new Date(instant).toISOString().slice(0, 10));
      stop[kind + 'Time'] = time;
    }
    stops.push(stop);
  }
  stops.push({ station: destination, trainCode: trainNum, arrivalDate: journeyDate(arrivalDate), arrivalTime: record.arrivalTime });
  return { query: { trainNum, startDate: boardingDate, boardingDate, origin, destination }, queriedAt, stops };
}
