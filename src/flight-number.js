const pattern = /^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])(\d{1,5}[A-Z]?)$/;

export const flightNumber = value => String(value || '').normalize('NFKC').replace(/\s/g, '').toUpperCase();

export function flightNumberParts(value) {
  const match = pattern.exec(flightNumber(value));
  return match && { carrier: match[1], number: match[2] };
}

export const flightCarrierCode = value => flightNumberParts(value)?.carrier || '';

export function flightNumberKey(value) {
  const number = flightNumber(value);
  const match = pattern.exec(number);
  return match ? match[1] + match[2].replace(/^0+(?=\d)/, '') : number;
}

export function flightCarrier(record, { marketing = false } = {}) {
  const operating = flightCarrierCode(record.service);
  return marketing ? flightCarrierCode(record.marketingFlightNumber) || record.marketingCarrier || operating : operating;
}
