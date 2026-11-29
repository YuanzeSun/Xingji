import { readBoardingCode } from './bcbp.js';
import { BOARDING_METADATA_LABELS, boardingMetadataValues, hasOriginalBoardingCode } from './boarding-metadata.js';
import { daysInYear, journeyDate, dateLabel } from './journey-date.js';
import { identityPattern, maskIdentity } from './identity.js';
import { boardingMatchedPassenger, resolveTicketIdentity } from './personal-profile.js';
import { ticketFieldLocked } from './barcode-fields.js';
import { flightCarrierCode, flightNumberKey } from './flight-number.js';
import { flightAirportCode } from './flight-query.js';

const labels = {
  ...BOARDING_METADATA_LABELS, service: '航班号', departureDate: '出发日期',
  origin: '出发机场', destination: '到达机场', passenger: '旅客姓名',
  pnr: '订座编号 PNR', seat: '座位号', seatClass: '舱位代码',
  ticketNumber: '票号', gate: '登机口', boardingTime: '登机时间', identity: '证件号'
};
const compact = value => String(value || '').normalize('NFKC').replace(/\s+/gu, '').toUpperCase();
const nameKey = value => compact(value).replace(/[^\p{L}]/gu, '');
const isAirport = key => key === 'origin' || key === 'destination';

export function boardingScanReview(record, read, rescan, profile) {
  const sameService = flightNumberKey(record.service) === flightNumberKey(read.service);
  const currentDate = journeyDate(record.departureDate);
  const year = rescan || read.legCount === 1 || sameService ? currentDate?.year : null;
  const date = { year: year && read.dayOfYear <= daysInYear(year) ? year : null, dayOfYear: read.dayOfYear };
  const document = resolveTicketIdentity(read.identityHint, profile, 'national-id');
  const canMatchPassenger = !rescan || !record.identity || identityPattern(record.identity) === identityPattern(document?.identity);
  const matchedPassenger = canMatchPassenger ? boardingMatchedPassenger(read, profile, document) : '';
  const incoming = {
    service: read.service, departureDate: date, origin: read.originCode, destination: read.destinationCode,
    passenger: read.passengerChinese || matchedPassenger || read.passenger,
    pnr: read.pnr, seat: read.seat, seatClass: read.cabin,
    ticketNumber: read.ticketNumber, gate: read.gate, boardingTime: read.boardingTime,
    identity: document?.identity, ...boardingMetadataValues(read)
  };
  const original = hasOriginalBoardingCode(record);
  const previous = rescan && original ? readBoardingCode(record.boardingCode, record.boardingLegIndex) : null;
  const airports = rescan ? { origin: flightAirportCode(record, 'origin'), destination: flightAirportCode(record, 'destination') } : {};
  const bookedService = rescan && !original && !record.marketingFlightNumber &&
    read.marketingCarrier && read.marketingCarrier !== read.carrier && read.marketingCarrier === flightCarrierCode(record.service) &&
    currentDate?.dayOfYear === read.dayOfYear && airports.origin === read.originCode && airports.destination === read.destinationCode
    ? record.service : '';
  const differentMembership = record.frequentFlyerCarrier && read.frequentFlyerCarrier &&
    compact(record.frequentFlyerCarrier) !== read.frequentFlyerCarrier;
  const same = (key, old, value) => {
    if (key === 'departureDate') return currentDate?.dayOfYear === value.dayOfYear;
    if (isAirport(key)) return airports[key] === value;
    if (key === 'service') return sameService;
    if (key === 'seat') return compact(old).replace(/^0+/, '') === compact(value).replace(/^0+/, '');
    if (key === 'identity') return identityPattern(old) === identityPattern(value);
    if (key === 'passenger') {
      const name = nameKey(old);
      const previousChinese = previous?.passengerChinese || (record.fieldSources?.passenger === 'profile-match' && old);
      return [read.passenger, value].some(candidate => candidate && nameKey(candidate) === name) ||
        (!read.passengerChinese && previous && previousChinese && nameKey(previousChinese) === name && nameKey(previous.passenger) === nameKey(read.passenger));
    }
    return compact(old) === compact(value);
  };
  const describe = (key, value, code) => {
    if (key === 'departureDate') return dateLabel(value, '-');
    if (key === 'identity') return maskIdentity(value);
    return isAirport(key) && code && value !== code ? `${value}（${code}）` : value;
  };
  const values = {}, conflicts = [], confirmed = [];
  let added = 0;
  for (const [key, value] of Object.entries(incoming)) {
    if (!value || (differentMembership && key === 'frequentFlyerNumber')) continue;
    const airport = isAirport(key);
    const oldCode = airport ? airports[key] : '';
    const old = record[key] || oldCode;
    const present = key === 'departureDate' ? !!currentDate?.dayOfYear : !!old;
    const update = airport ? { [key]: value, [key + 'Code']: value } : { [key]: value };
    const membership = differentMembership && key === 'frequentFlyerCarrier';
    if (membership) update.frequentFlyerNumber = read.frequentFlyerNumber || '';
    if (!rescan || !present) {
      Object.assign(values, update);
      if (!present) added++;
    } else if (key === 'passenger' && matchedPassenger && record.fieldSources?.passenger === 'barcode' && nameKey(old) === nameKey(read.passenger)) {
      values.passenger = matchedPassenger;
    } else if (!same(key, old, value)) {
      const existing = membership ? [old, record.frequentFlyerNumber].filter(Boolean).join(' · ')
        : key === 'service' && bookedService ? '购票 ' + old : describe(key, old, oldCode);
      const scanned = membership ? [value, read.frequentFlyerNumber].filter(Boolean).join(' · ') : describe(key, value);
      conflicts.push({ key, label: labels[key], existing, scanned, update });
    } else if (key === 'departureDate') {
      values.departureDate = value;
    } else if (key === 'identity' && !ticketFieldLocked(record, key)) {
      values.identity = value;
    } else if (!previous && key !== 'identity') {
      confirmed.push(...Object.keys(update));
    }
  }
  const conflicting = key => conflicts.some(conflict => conflict.key === key);
  const rejected = (conflicting('service') && conflicting('departureDate')) ||
    (conflicting('origin') && conflicting('destination') && !!airports.origin && !!airports.destination);
  return { values, conflicts, confirmed, rejected, added, bookedService, matchedPassenger, identitySource: document?.masked ? 'profile-match' : 'barcode' };
}
