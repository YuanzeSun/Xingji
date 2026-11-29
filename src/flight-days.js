import { calendarDate } from './journey-date.js';

const DAY = 86_400_000;
export const FLIGHT_DAY_OFFSETS = [0, 1, 2];
export const isFlightDayOffset = value => FLIGHT_DAY_OFFSETS.includes(value);

export const ACTUAL_FLIGHT_TIMES = { actualDepartureDayOffset: 'actualDepartureTime', actualArrivalDayOffset: 'actualArrivalTime' };
export const ACTUAL_FLIGHT_FIELDS = Object.entries(ACTUAL_FLIGHT_TIMES).flat();
export const OPTIONAL_FLIGHT_TIMES = { arrivalDayOffset: 'arrivalTime', ...ACTUAL_FLIGHT_TIMES };
export const FLIGHT_DAY_FIELDS = Object.keys(OPTIONAL_FLIGHT_TIMES);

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
