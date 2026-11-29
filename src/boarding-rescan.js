import { readBoardingCode } from './bcbp.js';
import { BOARDING_METADATA_LABELS, boardingMetadataValues, hasOriginalBoardingCode } from './boarding-metadata.js';
import { daysInYear, journeyDate, dateLabel } from './journey-date.js';
import { resolvePlace } from './places.js';
import { identityPattern, maskIdentity } from './identity.js';
import { resolveTicketIdentity } from './personal-profile.js';
import { ticketFieldLocked } from './barcode-fields.js';
import { flightCarrierCode } from './flight-carrier.js';

const labels = {
  ...BOARDING_METADATA_LABELS, service: '航班号', departureDate: '出发日期',
  origin: '出发机场', destination: '到达机场', passenger: '旅客姓名',
  pnr: '订座编号 PNR', seat: '座位号', seatClass: '舱位代码',
  ticketNumber: '票号', gate: '登机口', boardingTime: '登机时间', identity: '证件号'
};
const compact = value => String(value || '').normalize('NFKC').replace(/\s+/gu, '').toUpperCase();
const nameKey = value => compact(value).replace(/[^\p{L}]/gu, '');
const serviceKey = value => compact(value).replace(/^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])0+(?=\d)/, '$1');
const isAirport = key => key === 'origin' || key === 'destination';
const airportCode = (record, key) => {
  const place = resolvePlace(record, key);
  return place.status === 'matched' ? place.code : compact(record[key + 'Code']) || (/^[A-Z]{3}$/.test(compact(record[key])) ? compact(record[key]) : '');
};

export function boardingScanReview(record, read, rescan, profile) {
  const currentDate = journeyDate(record.departureDate);
  const year = rescan || read.legCount === 1 || serviceKey(record.service) === serviceKey(read.service) ? currentDate?.year : null;
  const date = { year: year && read.dayOfYear <= daysInYear(year) ? year : null, dayOfYear: read.dayOfYear };
  const document = resolveTicketIdentity(read.identityHint, profile, 'national-id');
  const incoming = {
    service: read.service, departureDate: date, origin: read.originCode, destination: read.destinationCode,
    passenger: read.passengerChinese || read.passenger,
    pnr: read.pnr, seat: read.seat, seatClass: read.cabin,
    ticketNumber: read.ticketNumber, gate: read.gate, boardingTime: read.boardingTime,
    identity: document?.identity, ...boardingMetadataValues(read)
  };
  const previous = rescan && hasOriginalBoardingCode(record) ? readBoardingCode(record.boardingCode, record.boardingLegIndex) : null;
  const airports = rescan ? { origin: airportCode(record, 'origin'), destination: airportCode(record, 'destination') } : {};
  const bookedService = rescan && !hasOriginalBoardingCode(record) && !record.marketingFlightNumber &&
    read.marketingCarrier && read.marketingCarrier !== read.carrier && read.marketingCarrier === flightCarrierCode(record.service) &&
    currentDate?.dayOfYear === read.dayOfYear && airports.origin === read.originCode && airports.destination === read.destinationCode
    ? record.service : '';
  const differentMembership = record.frequentFlyerCarrier && read.frequentFlyerCarrier &&
    compact(record.frequentFlyerCarrier) !== read.frequentFlyerCarrier;
  const same = (key, old, value) => {
    if (key === 'departureDate') return currentDate?.dayOfYear === value.dayOfYear;
    if (isAirport(key)) return airports[key] === value;
    if (key === 'service') return serviceKey(old) === serviceKey(value);
    if (key === 'seat') return compact(old).replace(/^0+/, '') === compact(value).replace(/^0+/, '');
    if (key === 'identity') return identityPattern(old) === identityPattern(value);
    if (key === 'passenger') {
      const name = nameKey(old);
      return [read.passenger, read.passengerChinese].some(value => value && nameKey(value) === name) ||
        (!read.passengerChinese && previous?.passengerChinese && nameKey(previous.passengerChinese) === name && nameKey(previous.passenger) === nameKey(read.passenger));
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
  return { values, conflicts, confirmed, rejected, added, bookedService, identitySource: document?.masked ? 'profile-match' : 'barcode' };
}
