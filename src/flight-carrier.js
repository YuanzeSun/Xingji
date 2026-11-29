import { flightNumber } from './flight-query.js';

export const flightCarrierCode = value => /^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])\d{1,5}[A-Z]?$/.exec(flightNumber(value))?.[1] || '';

export function flightCarrier(record, { marketing = false } = {}) {
  const operating = flightCarrierCode(record.service);
  return marketing ? flightCarrierCode(record.marketingFlightNumber) || record.marketingCarrier || operating : operating;
}
