import { hasOriginalBoardingCode } from './boarding-metadata.js';
import { flightNumber } from './flight-query.js';
import { ticketServiceNumber } from './record-kind.js';

export function flightEntryDraft(record) {
  if (record.type !== 'flight' || hasOriginalBoardingCode(record) || !record.marketingFlightNumber) return record;
  const fieldSources = { ...record.fieldSources };
  if (fieldSources.marketingFlightNumber) fieldSources.service = fieldSources.marketingFlightNumber;
  else delete fieldSources.service;
  return { ...record, service: record.marketingFlightNumber, operatingFlightInput: record.service, marketingFlightNumber: '', fieldSources };
}

export function flightEntryRecord(draft) {
  if (draft.type !== 'flight' || hasOriginalBoardingCode(draft) || !draft.operatingFlightInput?.trim()) return draft;
  const service = flightNumber(draft.operatingFlightInput);
  const marketingFlightNumber = ticketServiceNumber(service) === ticketServiceNumber(draft.service) ? '' : flightNumber(draft.service);
  const fieldSources = { ...draft.fieldSources };
  if (marketingFlightNumber && fieldSources.service) fieldSources.marketingFlightNumber = fieldSources.service;
  else delete fieldSources.marketingFlightNumber;
  fieldSources.service = 'manual';
  return { ...draft, service, marketingFlightNumber, fieldSources };
}
