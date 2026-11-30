import { escape as e } from './html.js';
import { journeyCalendarDate } from './journey-days.js';
import { flightsInDepartureOrder, flightTiming, localInstant } from './journey-duration.js';
import { sameTicketFlights } from './flight-ticket-shared.js';
import { flightSolarEvents } from './flight-solar-events.js';

const dayMilliseconds = 86_400_000;

function boardingOnTimeline(record) {
  if (!record.boardingTime) return null;
  const date = record.boardingDayOffset === '' || record.boardingDayOffset == null
    ? inferredBoardingDate(record) : journeyCalendarDate(record, 'boardingDayOffset');
  const instant = localInstant(date, record.boardingTime, record.departureZone);
  return Number.isFinite(instant) ? { date, instant } : null;
}

function inferredBoardingDate(record) {
  if (!record.departureTime) return '';
  const departureDay = journeyCalendarDate(record, 'departureDate');
  if (departureDay.length !== 10) return '';
  // A boarding clock time can fall on either side of midnight near the scheduled takeoff.
  const localBoarding = Date.parse(`${departureDay}T${record.boardingTime}Z`);
  const localDeparture = Date.parse(`${departureDay}T${record.departureTime}Z`);
  const offset = Math.round((localDeparture - localBoarding) / dayMilliseconds);
  return journeyCalendarDate({ ...record, boardingDayOffset: offset }, 'boardingDayOffset');
}

function clock(time, date, label) {
  return `<time class="flight-timing-clock" datetime="${e(date)}T${e(time)}"><span class="visually-hidden">${label}</span><strong>${e(time)}</strong><small>${e(date)}</small></time>`;
}

function difference(minutes, earlier, later, equal) {
  if (!minutes) return equal;
  return `${minutes < 0 ? earlier : later} ${Math.abs(minutes)} 分钟`;
}

function solarIcon(kind) {
  const arrow = kind === 'sunrise' ? 'M12 8V2m-3 3 3-3 3 3' : 'M12 2v6m-3-3 3 3 3-3';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${arrow}M3 20h18M7 17a5 5 0 0 1 10 0M4 14l2 1m12 0 2-1"/></svg>`;
}

export function flightTimeComparison(record, timing = flightTiming(record)) {
  const { plannedDeparture, plannedArrival, actualDeparture, actualArrival, plannedMinutes,
    actualMinutes, departureDifference, arrivalDifference } = timing;
  if (!actualMinutes) return '';
  const events = flightSolarEvents(record.flightTrack, actualDeparture, actualArrival);
  if (!plannedMinutes && !events.length) return '';

  const boarding = boardingOnTimeline(record);
  const first = Math.min(plannedMinutes ? plannedDeparture : Infinity, actualDeparture, boarding?.instant ?? Infinity);
  const span = Math.max(plannedMinutes ? plannedArrival : -Infinity, actualArrival, boarding?.instant ?? -Infinity) - first;
  const position = instant => ((instant - first) / span * 100).toFixed(3) + '%';
  const solarMarkers = events.map(({ kind, instant }) => {
    const label = kind === 'sunrise' ? '日出' : '日落';
    return `<span class="flight-solar-marker ${kind}" style="--at:${position(instant)}" role="img" aria-label="${label}" title="${label}">${solarIcon(kind)}</span>`;
  }).join('');
  const row = (kind, label, departure, arrival, departureClock, arrivalClock, boardingPoint) => `
    <div class="flight-timing-row ${kind}">
      <span class="flight-timing-label">${label}</span>${departureClock}
      <span class="flight-timing-axis" style="--from:${position(departure)};--to:${position(arrival)}${boardingPoint ? ';--boarding:' + position(boardingPoint.instant) : ''}">
        <span class="flight-timing-range" aria-hidden="true"></span>
        ${boardingPoint ? `<time class="flight-timing-boarding" datetime="${e(boardingPoint.date)}T${e(record.boardingTime)}">登机 ${e(record.boardingTime)}</time>` : ''}
        ${kind === 'actual' ? solarMarkers : ''}
      </span>
      ${arrivalClock}
    </div>`;

  return `<div class="flight-time-comparison" data-flight-time-comparison>
    <div class="flight-timing-row flight-timing-head" aria-hidden="true"><span></span><span>起飞</span><span>当地时间</span><span>落地</span></div>
    ${plannedMinutes ? row('planned', '计划', plannedDeparture, plannedArrival, clock(record.departureTime, journeyCalendarDate(record, 'departureDate'), '起飞'), clock(record.arrivalTime, journeyCalendarDate(record, 'arrivalDayOffset'), '落地')) : ''}
    ${row('actual', '实际', actualDeparture, actualArrival, clock(record.actualDepartureTime, journeyCalendarDate(record, 'actualDepartureDayOffset'), '起飞'), clock(record.actualArrivalTime, journeyCalendarDate(record, 'actualArrivalDayOffset'), '落地'), boarding)}
    ${plannedMinutes ? `<dl class="flight-timing-differences">
      <div><dt>起飞较计划</dt><dd>${difference(departureDifference, '提前', '晚', '准点')}</dd></div>
      <div><dt>落地较计划</dt><dd>${difference(arrivalDifference, '提前', '晚', '准点')}</dd></div>
      <div><dt>在途较计划</dt><dd>${difference(actualMinutes - plannedMinutes, '少用', '多用', '与计划相同')}</dd></div>
    </dl>` : ''}
  </div>`;
}

function connectionEndpoint(airport, time, date, label) {
  return `<div class="flight-connection-endpoint"><span>${e(airport)}</span>${time && date ? clock(time, date, label) : '—'}</div>`;
}

function transferDuration(gap) {
  const minutes = Math.round((gap.end - gap.start) / 60_000);
  return `${Math.floor(minutes / 60)}h${minutes % 60}m`;
}

function connectionDayBreaks(first, last, position) {
  const zone = first.leg.departureZone;
  const firstDay = Date.parse(journeyCalendarDate(first.leg, 'actualDepartureDayOffset'));
  const lastDay = Date.parse(journeyCalendarDate(last.leg, 'actualArrivalDayOffset'));
  const marks = [];
  for (let day = firstDay + dayMilliseconds; day <= lastDay; day += dayMilliseconds) {
    const date = new Date(day).toISOString().slice(0, 10);
    const midnight = localInstant(date, '00:00', zone);
    if (midnight > first.actualDeparture && midnight <= last.actualArrival) {
      marks.push(`<span class="flight-connection-day-break" style="--at:${position(midnight)}" title="${date} 00:00" role="img" aria-label="${date} 00:00"></span>`);
    }
  }
  return marks.join('');
}

export function flightConnectionTimeline(record, records) {
  const related = sameTicketFlights(record, records);
  if (related.length < 2) return '';
  const legs = flightsInDepartureOrder(related).map(leg => {
    const { actualDeparture, actualArrival } = flightTiming(leg);
    return { leg, actualDeparture, actualArrival };
  });
  const transfers = legs.slice(1).map(({ actualDeparture }, index) => ({ start: legs[index].actualArrival, end: actualDeparture }));
  const knownTransfer = gap => gap && gap.end >= gap.start;
  const hasAxis = transfers.every(knownTransfer) && legs.every(({ actualDeparture, actualArrival }) => actualArrival > actualDeparture);
  const first = legs[0], last = legs.at(-1);
  const start = first.actualDeparture;
  const span = last.actualArrival - start;
  const zone = first.leg.departureZone;
  const sameZone = legs.every(({ leg }) => leg.departureZone === zone && leg.arrivalZone === zone);
  const position = instant => ((instant - start) / span * 100).toFixed(3) + '%';
  return `<section class="flight-connection-timing" data-flight-connection-timing aria-labelledby="flight-connection-title">
    <h4 id="flight-connection-title">联程时间轴</h4>
    ${hasAxis ? `<div class="flight-timing-axis flight-connection-axis" style="--transfers:${transfers.length}">
      ${legs.map(({ actualDeparture, actualArrival }) =>
        `<span class="flight-timing-range" style="--from:${position(actualDeparture)};--to:${position(actualArrival)}" aria-hidden="true"></span>`).join('')}
      ${sameZone ? connectionDayBreaks(first, last, position) : ''}
      ${transfers.map((gap, index) =>
        `<span class="flight-connection-transfer" style="--at:${position((gap.start + gap.end) / 2)};--row:${index}">${transferDuration(gap)}</span>`).join('')}
    </div>` : ''}
    <ol class="flight-connection-legs" role="list">${legs.map(({ leg }, index) => `<li>
      <strong>${e(leg.service)}</strong>
      ${connectionEndpoint(leg.originCode || leg.origin, leg.actualDepartureTime, journeyCalendarDate(leg, 'actualDepartureDayOffset'), '实际起飞')}
      <span aria-hidden="true">→</span>
      ${connectionEndpoint(leg.destinationCode || leg.destination, leg.actualArrivalTime, journeyCalendarDate(leg, 'actualArrivalDayOffset'), '实际落地')}
    </li>${!hasAxis && knownTransfer(transfers[index]) ? `<li class="flight-connection-transfer-fallback">${transferDuration(transfers[index])}</li>` : ''}`).join('')}</ol>
  </section>`;
}
