import { calendarDate } from './journey-date.js';
import { resolvePlace } from './places.js';
import { flightLookupService } from './record-kind.js';
import { flightNumberParts } from './flight-number.js';

export const isAirportCode = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value);

export function flightAirportCode(record, side) {
  const place = resolvePlace(record, side);
  if (place.status === 'matched') return place.code;
  const name = String(record[side] || '').normalize('NFKC').trim().toUpperCase();
  const code = String(record[side + 'Code'] || '').normalize('NFKC').trim().toUpperCase();
  const literal = code || name;
  if (!literal || (place.status === 'unknown' && isAirportCode(literal) && (!code || !name || code === name))) return literal;
}

export function flightQuery(record) {
  if (record.type && record.type !== 'flight') throw new Error('航班查询仅用于机票');
  const flight = flightNumberParts(flightLookupService(record) || record.fnum);
  if (flight?.carrier.length !== 2) throw new Error('请填写完整航班号，例如 CA181');
  const date = calendarDate(record.departureDate ?? record.date ?? '');
  if (date.length !== 10) throw new Error('请先选择完整的出发日期');
  const query = { fnum: flight.carrier + flight.number, date };
  for (const [side, key] of [['origin', 'dep'], ['destination', 'arr']]) {
    const airport = flightAirportCode(record, side);
    if (airport === undefined) throw new Error(side === 'origin' ? '请先确认出发机场名称或三字码' : '请先确认到达机场名称或三字码');
    const code = airport || record[key];
    if (isAirportCode(code)) query[key] = code;
  }
  return query;
}
