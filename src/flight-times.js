import { flightTiming, localInstant } from './journey-duration.js';
import { OPTIONAL_FLIGHT_TIMES, flightCalendarDate, isFlightDayOffset } from './flight-days.js';

export function flightTimeZoneLabel(field) {
  if (['arrivalTime', 'actualArrivalTime'].includes(field)) return '到达地当地时间';
  if (['departureTime', 'actualDepartureTime', 'boardingTime'].includes(field)) return '出发地当地时间';
  return '';
}
export const FLIGHT_TIME_LABELS = {
  departureDate: '计划起飞日期', departureTime: '计划起飞时间', arrivalDayOffset: '计划到达日期', arrivalTime: '计划到达时间', boardingTime: '登机时间',
  actualDepartureDayOffset: '实际起飞日期', actualDepartureTime: '实际起飞时间', actualArrivalDayOffset: '实际到达日期', actualArrivalTime: '实际到达时间'
};

const oneDay = 24 * 60 * 60 * 1000;

export function validateFlightTimes(record) {
  if (record.type !== 'flight') return;
  for (const [day, time] of Object.entries(OPTIONAL_FLIGHT_TIMES)) {
    const hasDay = isFlightDayOffset(record[day]);
    if (hasDay !== Boolean(record[time])) {
      throw Object.assign(new Error('完整填写或清空全部'), { fields: [hasDay ? time : day] });
    }
    if (hasDay && !flightCalendarDate(record, day)) {
      throw Object.assign(new Error('请核对相对计划起飞日期的天数。'), { fields: [day] });
    }
  }
  const { plannedDeparture, plannedArrival, actualDeparture, actualArrival } = flightTiming(record);
  for (const [label, departure, arrival, fields] of [
    ['计划', plannedDeparture, plannedArrival, ['arrivalDayOffset', 'arrivalTime']],
    ['实际', actualDeparture, actualArrival, ['actualArrivalDayOffset', 'actualArrivalTime']],
  ]) {
    if (arrival < departure) {
      throw Object.assign(new Error(`${label}到达时间不能早于${label}起飞时间。`), { fields });
    }
  }
  for (const [label, elapsed, plannedDate, plannedTime, actualDate, actualTime] of [
    ['起飞', actualDeparture - plannedDeparture, 'departureDate', 'departureTime', 'actualDepartureDayOffset', 'actualDepartureTime'],
    ['到达', actualArrival - plannedArrival, 'arrivalDayOffset', 'arrivalTime', 'actualArrivalDayOffset', 'actualArrivalTime'],
  ]) {
    // Both times use the same airport clock. Compare its readings if an instant cannot be resolved.
    const difference = Number.isFinite(elapsed) ? elapsed :
      localInstant(flightCalendarDate(record, actualDate), record[actualTime], 'UTC') -
        localInstant(plannedDate === 'departureDate' ? record.departureDate : flightCalendarDate(record, plannedDate), record[plannedTime], 'UTC');
    if (Math.abs(difference) > oneDay) {
      throw Object.assign(new Error(`计划${label}与实际${label}时间相差超过 24 小时，请核对日期和时间。`), {
        fields: [actualDate, actualTime]
      });
    }
  }
}

export function flightTimeWarnings(record) {
  if (record.type !== 'flight') return [];
  const warnings = [];
  const { departureTime, actualDepartureTime, arrivalTime, actualArrivalTime } = record;
  if (departureTime && departureTime === actualDepartureTime) warnings.push(`计划和实际起飞时间相同（${departureTime}）。`);
  if (arrivalTime && arrivalTime === actualArrivalTime) warnings.push(`计划和实际到达时间相同（${arrivalTime}）。`);

  const { plannedDeparture, plannedArrival, actualDeparture, actualArrival, plannedMinutes, actualMinutes } = flightTiming(record);
  const planned = plannedArrival - plannedDeparture;
  const actual = actualArrival - actualDeparture;
  if (planned > 0 && actual >= 0) {
    const difference = actual >= planned * 2 ? '达到计划的 2 倍或以上' : actual * 2 <= planned ? '只有计划的一半或更短' : '';
    if (difference) warnings.push(`实际在途时间${difference}（实际 ${actualMinutes} 分钟，计划 ${plannedMinutes} 分钟）。`);
  }
  return warnings;
}
