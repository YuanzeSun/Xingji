import { KTX_STATIONS, KTX_TRACK } from './data/ktx-corridor.js';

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

export function buildKtxRoute(record, range, queriedAt = new Date().toISOString()) {
  const { from, to } = range;
  const segments = KTX_TRACK.slice(from.index, to.index);
  const line = segments.flat();
  const mileage = ktxMileage(range);
  return {
    service: ktxService(record.service), origin: from.name, destination: to.name, queriedAt,
    source: KTX_ROUTE_SOURCE, segments,
    stops: [from, to].map(({ name, coordinates }) => ({ name, coordinates })),
    lineLabels: [{ name: '京釜高速线', coordinates: line[Math.floor(line.length / 2)],
      ...(mileage && { distanceKm: Number(mileage) }) }]
  };
}
