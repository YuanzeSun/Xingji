import { calendarDate } from './journey-date.js';

const DAY = 86_400_000;
export const FLIGHT_DAY_OFFSETS = [0, 1, 2];
export const isFlightDayOffset = value => FLIGHT_DAY_OFFSETS.includes(value);

const actualFlightTimes = { actualDepartureDayOffset: 'actualDepartureTime', actualArrivalDayOffset: 'actualArrivalTime' };
export const ACTUAL_FLIGHT_FIELDS = Object.entries(actualFlightTimes).flat();
export const OPTIONAL_FLIGHT_TIMES = { arrivalDayOffset: 'arrivalTime', ...actualFlightTimes };
export const FLIGHT_DAY_FIELDS = Object.keys(OPTIONAL_FLIGHT_TIMES);

export function requireStoredFlightDays(record) {
  if (record?.type === 'flight' && !record.deleted && FLIGHT_DAY_FIELDS.some(field => !Object.hasOwn(record, field))) {
    throw new Error('机票起降日期格式已更新，请在「数据与同步」运行「迁移数据」。');
  }
}

export function flightCalendarDate(record, field) {
  if (field === 'departureDate') return calendarDate(record.departureDate);
  const offset = record[field];
  if (!isFlightDayOffset(offset)) return '';
  const departure = calendarDate(record.departureDate);
  if (departure.length !== 10) return '';
  const day = new Date(Date.parse(departure) + offset * DAY).toISOString().slice(0, 10);
  return day <= '2200-12-31' ? day : '';
}

export function flightDayOffset(departure, event) {
  if (departure.length !== 10 || event.length !== 10) return '';
  const offset = (Date.parse(event) - Date.parse(departure)) / DAY;
  return isFlightDayOffset(offset) ? offset : '';
}
