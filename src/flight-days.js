import { calendarDate } from './journey-date.js';

const DAY = 86_400_000;
const flightOffsets = [-1, 0, 1, 2];
const boardingOffsets = [-1, 0, 1];
export const flightDayOffsets = field => field === 'boardingDayOffset' ? boardingOffsets : flightOffsets;
export const isFlightDayOffset = (value, field) => flightDayOffsets(field).includes(value);
export const flightDayLabel = day => `${day < 0 ? '' : '+'}${day} 天`;

export const ACTUAL_FLIGHT_TIMES = { actualDepartureDayOffset: 'actualDepartureTime', actualArrivalDayOffset: 'actualArrivalTime' };
export const ACTUAL_FLIGHT_FIELDS = Object.entries(ACTUAL_FLIGHT_TIMES).flat();
export const OPTIONAL_FLIGHT_TIMES = { arrivalDayOffset: 'arrivalTime', ...ACTUAL_FLIGHT_TIMES };
export const FLIGHT_TIME_PAIRS = { ...OPTIONAL_FLIGHT_TIMES, boardingDayOffset: 'boardingTime' };
export const FLIGHT_DAY_FIELDS = Object.keys(FLIGHT_TIME_PAIRS);

export function flightCalendarDate(record, field) {
  if (field === 'departureDate') return calendarDate(record.departureDate);
  const offset = record[field];
  if (!isFlightDayOffset(offset, field)) return '';
  const departure = calendarDate(record.departureDate);
  if (departure.length !== 10) return '';
  const day = new Date(Date.parse(departure) + offset * DAY).toISOString().slice(0, 10);
  return day >= '1800-01-01' && day <= '2200-12-31' ? day : '';
}

export function flightDayOffset(departure, event, field) {
  if (departure.length !== 10 || event.length !== 10) return '';
  const offset = (Date.parse(event) - Date.parse(departure)) / DAY;
  return isFlightDayOffset(offset, field) ? offset : '';
}
