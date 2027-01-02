import { escape as e } from './html.js';
import { formatDate } from './model.js';
import { cityLabel } from './locations.js';
import { resolvePlace } from './places.js';
import { maskIdentity } from './identity.js';
import { describeMarks } from './ticket-marks.js';
import { railTrainsetIds } from './rail-journey.js';
import { readBoardingCode } from './bcbp.js';
import { barcodePayloadMarkup } from './barcode-payload.js';
import { flightPassengerName } from './flight-passenger.js';
import { flightTimeZoneLabel } from './flight-times.js';
import { ACTUAL_FLIGHT_FIELDS, DAY_OFFSET_FIELDS, journeyCalendarDate } from './journey-days.js';
import { boardingMetadataDetails } from './boarding-details.js';
import { railInvoiceDetails } from './rail-invoice.js';
import { SUPPLEMENT_FIELDS } from './rail-template.js';
import { isRefundReceipt } from './record-kind.js';
import { fareLabel } from './ticket-fare.js';
import { ticketFieldLabel } from './ticket-form.js';
import { fieldSourceBadge, fieldSourceLabel, isRailLookupSource } from './field-sources.js';
import { flightConnectionTimeline, flightTimeComparison } from './flight-time-comparison.js';
import { flightTiming, scheduledJourneyTiming } from './journey-duration.js';
import { axisClock, axisDayBreaks, axisPosition, axisSolarMarkers } from './journey-time-axis.js';
import { routeSolarEvents } from './route-solar-events.js';
import { railRouteMatches } from './rail-route-snapshot.js';
import { railRouteWgs84 } from './rail-projection.js';
import { isKtxTicket } from './rail-template.js';
import { airlineNameForLabel } from './airline-codes.js';
import { flightCarrier } from './flight-number.js';
import { aircraftClassification } from './aircraft.js';

const values = (record, ...keys) => keys.map(key => [key, record[key]]);

function flightAirport(record, side, terminal) {
  const place = resolvePlace(record, side);
  const name = place.chineseFullName || place.fullName || record[side] || record[side + 'Code'];
  const code = place.code || record[side + 'Code'];
  const airport = name && code && name !== code ? `${name}（${code}）` : name;
  return [airport || '待补充', terminal].filter(Boolean).join(' · ');
}

function flightSections(record) {
  const metadata = boardingMetadataDetails(record);
  const marketing = record.marketingFlightNumber ? 'marketingFlightNumber' : 'marketingCarrier';
  const classification = aircraftClassification(record.aircraft);
  const subtype = classification?.models.length === 1 ? classification.models[0] : '';
  const aircraft = subtype && subtype !== record.aircraft ? `${record.aircraft} / ${subtype}` : record.aircraft;
  return [
    ['aircraft', '航司与飞机', [
      ['airline', airlineNameForLabel(flightCarrier(record))],
      ['service', record.marketingFlightNumber && record.service],
      ...metadata.filter(([key]) => key === marketing),
      ['aircraft', aircraft],
      ['aircraftRegistration', record.aircraftRegistration]
    ]],
    ['baggage', '行李与常旅客', metadata.filter(([key]) => key !== 'marketingCarrier' && key !== 'marketingFlightNumber')],
    ['booking', '票务与条码', [
      ['price', fareLabel(record.price)],
      ...values(record, 'pnr', 'ticketNumber'),
      ['boardingCode', record.boardingCode ? '已保存条码数据' : '未收录']
    ]]
  ];
}

function railSections(record, hasRenderedCode) {
  if (isKtxTicket(record)) return [
    ['train', '列车资料', values(record, 'railModel')],
    ['booking', '票务', [['price', fareLabel(record.price, record.template)], ...values(record, 'ticketNumber')]]
  ];
  return [
    ['train', '列车资料', [
      ...values(record, 'railBureau', 'railModel'),
      ['railTrainsets', railTrainsetIds(record).join(' / ')],
      ...values(record, 'railPowerSupply', 'railRunner', 'railCarOwner')
    ]],
    ['booking', '票务与凭证', [
      ['price', fareLabel(record.price)],
      ...values(record, 'orderNumber', 'ticketNumber', 'issuer', 'saleCode'),
      ...railInvoiceDetails(record.railInvoice),
      ...(record.template === 'rail-supplement' ? values(record, ...Object.keys(SUPPLEMENT_FIELDS)) : []),
      ['ticketMarks', record.ticketMarks?.length && describeMarks(record.ticketMarks)],
      ['ticketCode', record.ticketCode ? '已收录原码数据' : hasRenderedCode ? '票面有二维码' : '未收录']
    ]]
  ];
}

function railTimeAxis(record) {
  if (isRefundReceipt(record)) return '';
  const { departure, arrival } = scheduledJourneyTiming(record);
  if (!(arrival > departure)) return '';
  const departureDate = journeyCalendarDate(record, 'departureDate');
  const arrivalDate = journeyCalendarDate(record, 'arrivalDayOffset');
  const position = axisPosition(departure, arrival);
  const zone = record.departureZone;
  const dayBreaks = zone === record.arrivalZone
    ? axisDayBreaks({ departure, arrival, departureDate, arrivalDate, zone }, position) : '';
  const segments = railRouteMatches(record) ? record.railRoute.segments.map(line => line.map(railRouteWgs84(record.railRoute))) : [];
  const events = routeSolarEvents(segments, departure, arrival);
  const endpoint = (label, date, dateField, timeField) => {
    const timeSource = detailSourceBadge(timeField, record);
    const dateSource = timeSource && fieldSourceLabel(record, dateField) === fieldSourceLabel(record, timeField)
      ? '' : detailSourceBadge(dateField, record);
    return `<div class="rail-timing-endpoint"><span>${label}</span>${axisClock(record[timeField], date)}${timeSource}${dateSource}</div>`;
  };
  return `<div class="rail-time-axis" data-rail-time-axis>
    ${endpoint('出发', departureDate, 'departureDate', 'departureTime')}
    <div class="journey-timing-axis" style="--from:0%;--to:100%">
      <span class="journey-timing-range" aria-hidden="true"></span>${dayBreaks}${axisSolarMarkers(events, position)}
    </div>
    ${endpoint('到达', arrivalDate, 'arrivalDayOffset', 'arrivalTime')}
  </div>`;
}

function detailLabel(record, key, labels) {
  if (key === 'price' && isRefundReceipt(record)) return '退票费（元）';
  if (record.type === 'flight' && key === 'airline') return '实际承运航司';
  if (record.type === 'flight' && key === 'service') return '实际承运航班';
  if (record.type === 'flight' && key === 'marketingFlightNumber') return '营销航班';
  if (key === 'seat' && record.type === 'flight') return '座位 / 舱位';
  if (key === 'issuer' && record.template === 'rail-supplement') return '出票客运段';
  return ticketFieldLabel(key, record.type, labels[key]);
}

export function ticketDetailsMarkup(record, labels, hasRenderedCode, records = []) {
  const flight = record.type === 'flight';
  const timing = flight && flightTiming(record);
  const comparison = flight && flightTimeComparison(record, timing);
  const plannedOnTimeline = comparison && timing.plannedMinutes;
  const railTimeline = flight ? '' : railTimeAxis(record);
  const showScheduleFields = !plannedOnTimeline && !railTimeline;
  const stop = flight && record.flightStop?.airport;
  const boarding = flight && (readBoardingCode(record.boardingCode, record.boardingLegIndex) || {});
  const passenger = flight ? flightPassengerName(record, boarding) : record.passenger;
  const arrivalDate = journeyCalendarDate(record, 'arrivalDayOffset');
  const seat = [
    !flight && record.carriage && record.carriage + '车',
    record.railStanding ? '无座' : record.seat,
    record.seatClass
  ].filter(Boolean).join(' · ');
  const sections = [
    ['journey', '行程安排', [
      ...(flight ? [
        ['origin', flightAirport(record, 'origin', record.departureTerminal)],
        ['destination', flightAirport(record, 'destination', record.arrivalTerminal)]
      ] : [
        ['originCity', cityLabel(record, 'origin') || '待补充'],
        ['destinationCity', cityLabel(record, 'destination') || '待补充']
      ]),
      ['departureDate', showScheduleFields && formatDate(record.departureDate)],
      ['departureTime', showScheduleFields && (flight || isRailLookupSource(record.fieldSources?.departureTime)) && record.departureTime],
      ['arrivalDayOffset', showScheduleFields && arrivalDate && formatDate(arrivalDate)],
      ['arrivalTime', showScheduleFields && record.arrivalTime],
      ...(flight ? [
        ['gate', record.gate],
        ['seat', seat]
      ] : []),
      ...values(record, flight ? 'flightDistance' : 'railMileage'),
      ['flightStop', stop && flightAirport({ type: 'flight', originCode: stop }, 'origin')]
    ], railTimeline],
    ...(flight ? [['actual-times', plannedOnTimeline ? '计划与实际起降' : '实际起降',
      comparison ? [] : ACTUAL_FLIGHT_FIELDS.map(key => {
        if (!DAY_OFFSET_FIELDS.includes(key)) return [key, record[key]];
        const date = journeyCalendarDate(record, key);
        return [key, date && formatDate(date)];
      }),
      comparison + flightConnectionTimeline(record, records)]] : []),
    ['passenger', flight ? '旅客' : isKtxTicket(record) ? '座席与站台' : '旅客与乘车', [
      ['passenger', passenger],
      ['identity', maskIdentity(record.identity)],
      ...(!flight ? [...values(record, 'railPlatform', 'gate'), ['seat', seat]] : [])
    ]],
    ...(flight ? flightSections(record) : railSections(record, hasRenderedCode))
  ];
  return `<div class="ticket-detail-groups">${sections.map(([name, title, rows, timeline]) => {
    const fields = rows.filter(([, value]) => value);
    if (!fields.length && !timeline) return '';
    const heading = `ticket-detail-${name}`;
    return `<section class="ticket-detail-group" data-ticket-detail="${name}" aria-labelledby="${heading}">
      <h3 id="${heading}">${title}</h3>
      ${fields.length ? `<dl class="detail-grid">${fields.map(([key, value]) => {
        const timeZone = flight && flightTimeZoneLabel(key);
        const payload = key === 'boardingCode' ? barcodePayloadMarkup(record.boardingCode) : '';
        return `<div data-detail-field="${e(key)}"${payload ? ' class="full-field"' : ''}><dt>${e(detailLabel(record, key, labels))}${detailSourceBadge(key, record)}</dt>` +
          `<dd>${e(value)}${timeZone ? ` <small class="flight-local-time">${e(timeZone)}</small>` : ''}${payload}</dd></div>`;
      }).join('')}</dl>` : ''}${timeline || ''}
    </section>`;
  }).join('')}</div>`;
}

function detailSourceBadge(key, record) {
  const source = record.fieldSources?.[key];
  return source && (key === 'flightStop' || isRailLookupSource(source))
    ? fieldSourceBadge(key, record) : '';
}
