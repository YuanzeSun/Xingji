import { escape as e } from './html.js';
import { calendarDate, fullDate } from './journey-date.js';
import { flightsInDepartureOrder, flightTiming, localInstant } from './journey-duration.js';
import { sameTicketFlights } from './flight-ticket-shared.js';

const dayMilliseconds = 86_400_000;

function boardingOnTimeline(record) {
  if (!record.boardingTime) return null;
  const departureDay = calendarDate(record.departureDate);
  // A boarding clock time can fall on either side of midnight near the scheduled takeoff.
  const localBoarding = Date.parse(`${departureDay}T${record.boardingTime}Z`);
  const localDeparture = Date.parse(`${departureDay}T${record.departureTime}Z`);
  const offset = Math.round((localDeparture - localBoarding) / dayMilliseconds);
  const date = offset ? new Date(Date.parse(departureDay) + offset * dayMilliseconds).toISOString().slice(0, 10) : departureDay;
  const instant = localInstant(date, record.boardingTime, record.departureZone);
  return Number.isFinite(instant) ? { date, instant } : null;
}

function clock(time, date, label) {
  const day = calendarDate(date);
  return `<time class="flight-timing-clock" datetime="${e(day)}T${e(time)}"><span class="visually-hidden">${label}</span><strong>${e(time)}</strong><small>${e(day)}</small></time>`;
}

function difference(minutes, earlier, later, equal) {
  if (!minutes) return equal;
  return `${minutes < 0 ? earlier : later} ${Math.abs(minutes)} 分钟`;
}

export function flightTimeComparison(record) {
  const { plannedDeparture, plannedArrival, actualDeparture, actualArrival, plannedMinutes,
    actualMinutes, departureDifference, arrivalDifference } = flightTiming(record);
  if (!plannedMinutes || !actualMinutes) return '';

  const boarding = boardingOnTimeline(record);
  const first = Math.min(plannedDeparture, actualDeparture, boarding?.instant ?? Infinity);
  const span = Math.max(plannedArrival, actualArrival, boarding?.instant ?? -Infinity) - first;
  const position = instant => ((instant - first) / span * 100).toFixed(3) + '%';
  const row = (kind, label, departure, arrival, departureClock, arrivalClock, boardingPoint) => `
    <div class="flight-timing-row ${kind}">
      <span class="flight-timing-label">${label}</span>${departureClock}
      <span class="flight-timing-axis" style="--from:${position(departure)};--to:${position(arrival)}${boardingPoint ? ';--boarding:' + position(boardingPoint.instant) : ''}">
        <span class="flight-timing-range" aria-hidden="true"></span>
        ${boardingPoint ? `<time class="flight-timing-boarding" datetime="${e(boardingPoint.date)}T${e(record.boardingTime)}">登机 ${e(record.boardingTime)}</time>` : ''}
      </span>
      ${arrivalClock}
    </div>`;

  return `<div class="flight-time-comparison" data-flight-time-comparison>
    <div class="flight-timing-row flight-timing-head" aria-hidden="true"><span></span><span>起飞</span><span>当地时间</span><span>落地</span></div>
    ${row('planned', '计划', plannedDeparture, plannedArrival, clock(record.departureTime, record.departureDate, '起飞'), clock(record.arrivalTime, record.arrivalDate, '落地'))}
    ${row('actual', '实际', actualDeparture, actualArrival, clock(record.actualDepartureTime, record.actualDepartureDate, '起飞'), clock(record.actualArrivalTime, record.actualArrivalDate, '落地'), boarding)}
    <dl class="flight-timing-differences">
      <div><dt>起飞较计划</dt><dd>${difference(departureDifference, '提前', '晚', '准点')}</dd></div>
      <div><dt>落地较计划</dt><dd>${difference(arrivalDifference, '提前', '晚', '准点')}</dd></div>
      <div><dt>在途较计划</dt><dd>${difference(actualMinutes - plannedMinutes, '少用', '多用', '与计划相同')}</dd></div>
    </dl>
  </div>`;
}

function connectionEndpoint(airport, time, date, label) {
  return `<div class="flight-connection-endpoint"><span>${e(airport)}</span>${time && fullDate(date)
    ? clock(time, date, label) : '—'}</div>`;
}

export function flightConnectionTimeline(record, records) {
  const related = sameTicketFlights(record, records);
  if (related.length < 2) return '';
  const legs = flightsInDepartureOrder(related).map(leg => {
    const { actualDeparture, actualArrival } = flightTiming(leg);
    return { leg, actualDeparture, actualArrival };
  });
  const transfers = legs.slice(1).map(({ actualDeparture }, index) => actualDeparture - legs[index].actualArrival);
  const hasTransferTimes = transfers.every(gap => Number.isFinite(gap) && gap >= 0);
  const minutes = hasTransferTimes ? Math.round(transfers.reduce((sum, gap) => sum + gap, 0) / 60_000) : 0;
  const hours = Math.floor(minutes / 60);
  const transferLabel = hours ? `${hours} 小时 ${minutes % 60} 分` : `${minutes} 分`;

  const start = legs[0].actualDeparture;
  const span = legs.at(-1).actualArrival - start;
  const hasAxis = hasTransferTimes && legs.every(({ actualDeparture, actualArrival }) => actualArrival > actualDeparture);
  const position = instant => ((instant - start) / span * 100).toFixed(3) + '%';
  return `<section class="flight-connection-timing" data-flight-connection-timing aria-labelledby="flight-connection-title">
    <h4 id="flight-connection-title">联程时间轴</h4>
    ${hasAxis ? `<div class="flight-timing-axis" aria-hidden="true">${legs.map(({ actualDeparture, actualArrival }) =>
      `<span class="flight-timing-range" style="--from:${position(actualDeparture)};--to:${position(actualArrival)}"></span>`).join('')}</div>` : ''}
    <ol class="flight-connection-legs" role="list">${legs.map(({ leg }) => `<li>
      <strong>${e(leg.service)}</strong>
      ${connectionEndpoint(leg.originCode || leg.origin, leg.actualDepartureTime, leg.actualDepartureDate, '实际起飞')}
      <span aria-hidden="true">→</span>
      ${connectionEndpoint(leg.destinationCode || leg.destination, leg.actualArrivalTime, leg.actualArrivalDate, '实际落地')}
    </li>`).join('')}</ol>
    <dl class="flight-connection-summary"><div><dt>中转时长</dt><dd>${hasTransferTimes ? transferLabel : '—'}</dd></div></dl>
  </section>`;
}
