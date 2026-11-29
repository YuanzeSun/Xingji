import { calendarDate } from './journey-date.js';

const DAY = 86_400_000;
const flightOffsets = [-1, 0, 1, 2];
const boardingOffsets = [-1, 0, 1];
const railOffsets = [0, 1, 2, 3, 4, 5, 6, 7];
export const dayOffsets = (field, type) => type === 'rail' ? (field === 'arrivalDayOffset' ? railOffsets : []) :
  field === 'boardingDayOffset' ? boardingOffsets : flightOffsets;
export const isDayOffset = (value, field, type) => dayOffsets(field, type).includes(value);
export const dayOffsetLabel = day => `${day < 0 ? '' : '+'}${day} 天`;

export const ACTUAL_FLIGHT_TIMES = { actualDepartureDayOffset: 'actualDepartureTime', actualArrivalDayOffset: 'actualArrivalTime' };
export const ACTUAL_FLIGHT_FIELDS = Object.entries(ACTUAL_FLIGHT_TIMES).flat();
export const OPTIONAL_FLIGHT_TIMES = { arrivalDayOffset: 'arrivalTime', ...ACTUAL_FLIGHT_TIMES };
export const FLIGHT_TIME_PAIRS = { ...OPTIONAL_FLIGHT_TIMES, boardingDayOffset: 'boardingTime' };
export const DAY_OFFSET_FIELDS = Object.keys(FLIGHT_TIME_PAIRS);

export function journeyCalendarDate(record, field) {
  if (field === 'departureDate') return calendarDate(record.departureDate);
  const offset = record[field];
  if (!isDayOffset(offset, field, record.type)) return '';
  const departure = calendarDate(record.departureDate);
  if (departure.length !== 10) return '';
  const day = new Date(Date.parse(departure) + offset * DAY).toISOString().slice(0, 10);
  return day >= '1800-01-01' && day <= '2200-12-31' ? day : '';
}

export function journeyDayOffset(departure, event, field, type) {
  if (departure.length !== 10 || event.length !== 10) return '';
  const offset = (Date.parse(event) - Date.parse(departure)) / DAY;
  return isDayOffset(offset, field, type) ? offset : '';
}

export function validateTimePair(record, day, time) {
  const hasDay = isDayOffset(record[day], day, record.type);
  if (hasDay !== Boolean(record[time])) {
    throw Object.assign(new Error('完整填写或清空全部'), { fields: [hasDay ? time : day] });
  }
  if (hasDay && !journeyCalendarDate(record, day)) {
    throw Object.assign(new Error('请核对相对出发日期的天数。'), { fields: [day] });
  }
}
