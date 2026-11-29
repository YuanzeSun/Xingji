import { airlineNameForCode, airlineNameForLabel } from './airline-codes.js';
import { boardingFlightParts, readBoardingCode } from './bcbp.js';
import { hasOriginalBoardingCode } from './boarding-metadata.js';
import { flightNumber } from './flight-query.js';

const carrierPrefix = value => /^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])\d{1,5}[A-Z]?$/.exec(flightNumber(value))?.[1] || '';

export function flightCarrier(record, { marketing = false, boarding } = {}) {
  if (!marketing) {
    const operated = boardingFlightParts(record.boardingCodeOperatingFlight)?.carrier;
    if (operated) return operated;
    // The saved field also reflects which value the user kept after comparing two scans.
    if (airlineNameForLabel(record.airline)) return record.airline;
  }

  const original = hasOriginalBoardingCode(record)
    ? boarding ?? readBoardingCode(record.boardingCode, record.boardingLegIndex)
    : null;
  const marketed = record.marketingCarrier?.trim() || carrierPrefix(record.marketingFlightNumber) || original?.marketingCarrier;
  if (!marketing && (original?.carrier || marketed)) return original?.carrier || '';
  if (marketing && marketed) return marketed;

  const code = carrierPrefix(record.service);
  if (airlineNameForCode(code)) return code;
  return marketing ? record.airline || original?.carrier || '' : '';
}
