import { flightLookupService } from './record-kind.js';
import { BOARDING_BAGGAGE_FIELDS } from './boarding-metadata.js';
import { isFlightJourney } from './record-kind.js';
import { flightsInDepartureOrder } from './journey-duration.js';
import { groupFlightTickets } from './flight-ticket-shared.js';

const hasBags = data => BOARDING_BAGGAGE_FIELDS.some(key => data[key]?.trim());
const baggageLeg = record => ({
  airport: record.destinationCode || record.destination || '',
  service: flightLookupService(record),
  departureDate: record.departureDate
});

export function boardingBaggage(record) {
  if (Object.hasOwn(record, 'boardingSticker')) return record.boardingSticker;
  return isFlightJourney(record) && hasBags(record) ? record : null;
}

export function withBoardingBaggage(record, index) {
  return record.type === 'flight' ? { ...record, boardingSticker: index.get(record.id)?.sticker ?? null } : record;
}

export function boardingBaggageIndex(records) {
  const result = new Map();
  const { numbered, unnumbered } = groupFlightTickets(records);
  for (const record of unnumbered) {
    if (hasBags(record)) result.set(record.id, { sticker: record, laterLeg: false });
  }

  for (const group of numbered.values()) {
    const legs = flightsInDepartureOrder(group);
    const fields = Object.fromEntries(BOARDING_BAGGAGE_FIELDS.map(key =>
      [key, legs.find(record => record[key]?.trim())?.[key] || '']));
    const sticker = Object.values(fields).some(Boolean) ? {
      ...fields, to: baggageLeg(legs.at(-1)),
      via: legs.slice(0, -1).reverse().map(baggageLeg).filter(leg => leg.airport)
    } : null;
    legs.forEach((record, index) => result.set(record.id, { sticker: index === 0 ? sticker : null, laterLeg: index > 0 }));
  }
  return result;
}
