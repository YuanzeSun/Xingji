import { calendarDate } from './journey-date.js';
import { resolvePlace } from './places.js';
import { flightLookupService } from './record-kind.js';

export const flightNumber = value => String(value || '').normalize('NFKC').replace(/\s/g, '').toUpperCase();
export const isQueryableFlightNumber = number => /^(?=[A-Z0-9]{0,1}[A-Z])[A-Z0-9]{2}\d{1,5}[A-Z]?$/.test(number);

export function flightAirportCode(record, side) {
  const place = resolvePlace(record, side);
  if (place.status === 'matched') return place.code;
  const name = String(record[side] || '').normalize('NFKC').trim().toUpperCase();
  const code = String(record[side + 'Code'] || '').normalize('NFKC').trim().toUpperCase();
  const literal = code || name;
  if (!literal || (place.status === 'unknown' && /^[A-Z]{3}$/.test(literal) && (!code || !name || code === name))) return literal;
}

export function flightQuery(record) {
  if (record.type && record.type !== 'flight') throw new Error('航班查询仅用于机票');
  const fnum = flightNumber(flightLookupService(record) || record.fnum), date = calendarDate(record.departureDate ?? record.date ?? '');
  if (!isQueryableFlightNumber(fnum)) throw new Error('请填写完整航班号，例如 CA181');
  if (date.length !== 10) throw new Error('请先选择完整的出发日期');
  const query = { fnum, date };
  for (const [side, key] of [['origin', 'dep'], ['destination', 'arr']]) {
    const airport = flightAirportCode(record, side);
    if (airport === undefined) throw new Error(side === 'origin' ? '请先确认出发机场名称或三字码' : '请先确认到达机场名称或三字码');
    if (airport) query[key] = airport;
    else if (record[key] && /^[A-Z]{3}$/.test(record[key])) query[key] = record[key];
  }
  return query;
}
