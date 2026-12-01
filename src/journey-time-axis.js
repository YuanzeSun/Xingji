import { escape as e } from './html.js';
import { localInstant } from './journey-duration.js';

const dayMilliseconds = 86_400_000;

export const axisPosition = (start, end) => instant => ((instant - start) / (end - start) * 100).toFixed(3) + '%';

export function axisClock(time, date, label = '') {
  return `<time class="journey-timing-clock" datetime="${e(date)}T${e(time)}">${label ? `<span class="visually-hidden">${e(label)}</span>` : ''}<strong>${e(time)}</strong><small>${e(date)}</small></time>`;
}

export function axisDayBreaks({ departure, arrival, departureDate, arrivalDate, zone }, position) {
  const lastDay = Date.parse(arrivalDate);
  const marks = [];
  for (let day = Date.parse(departureDate) + dayMilliseconds; day <= lastDay; day += dayMilliseconds) {
    const date = new Date(day).toISOString().slice(0, 10);
    const midnight = localInstant(date, '00:00', zone);
    if (midnight > departure && midnight <= arrival) {
      const label = date + ' 00:00';
      marks.push(`<span class="journey-day-break" style="--at:${position(midnight)}" title="${label}" role="img" aria-label="${label}"></span>`);
    }
  }
  return marks.join('');
}

export function axisSolarMarkers(events, position) {
  return events.map(({ kind, instant }) => {
    const sunrise = kind === 'sunrise';
    const label = sunrise ? '日出' : '日落';
    const arrow = sunrise ? 'M12 8V2m-3 3 3-3 3 3' : 'M12 2v6m-3-3 3 3 3-3';
    return `<span class="journey-solar-marker ${kind}" style="--at:${position(instant)}" role="img" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${arrow}M3 20h18M7 17a5 5 0 0 1 10 0M4 14l2 1m12 0 2-1"/></svg></span>`;
  }).join('');
}
