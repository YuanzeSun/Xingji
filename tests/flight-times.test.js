import {ACTUAL_FLIGHT_FIELDS, journeyCalendarDate, journeyDayOffset} from '../src/journey-days.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {flightTimeWarnings,validateFlightTimes} from '../src/flight-times.js';
import { flightConnectionTimeline } from '../src/flight-time-comparison.js';
import { ticketDetailsMarkup } from '../src/ticket-details.js';
import { demoRecords } from '../src/demo.js';
import {flightCandidates,flightCompletion} from '../src/flight-lookup-model.js';
import {createRecord,archive,readArchive} from '../src/model.js';
import {mapFlightResult} from '../src/importers.js';
import {applyLookupValues,clearLookupValues,markManualFields} from '../src/lookup-values.js';
import {ticketSVG} from '../src/tickets.js';
import {boardingCodeDefaults,createBoardingCode} from '../src/bcbp.js';

const base={type:'flight',template:'air-boarding-pass',service:'CA181',origin:'PEK',destination:'HND',departureDate:'2026-11-16',departureTime:'23:30',arrivalDayOffset:1,arrivalTime:'03:30'};
const provider=extra=>flightCandidates({structuredContent:{kind:'collection',items:[{FlightNo:'CA181',FlightDepcode:'PEK',FlightArrcode:'HND',FlightDeptimePlanDate:'2026-11-16 23:30:00',FlightArrtimePlanDate:'2026-11-17 03:30:00',FlightDeptimeDate:'2026-11-17 00:20:00',FlightArrtimeDate:'2026-11-17 04:10:00',distance:2100,...extra}]}},base)[0];

test('flight saves compare complete time pairs in both directions with an inclusive 24-hour limit', () => {
  const checked = extra => validateFlightTimes(createRecord({ ...base, ...extra }));
  assert.doesNotThrow(() => checked({ actualDepartureDayOffset:1, actualDepartureTime:'23:30' }));
  assert.doesNotThrow(() => checked({ actualArrivalDayOffset:0, actualArrivalTime:'03:30' }));
  assert.doesNotThrow(() => checked({ departureTime:'', actualDepartureDayOffset:2, actualDepartureTime:'23:31' }));
  assert.throws(() => checked({ actualDepartureDayOffset:1, actualDepartureTime:'23:31' }), /起飞.*超过 24 小时/);
  assert.throws(() => checked({ actualArrivalDayOffset:0, actualArrivalTime:'03:29' }), /到达.*超过 24 小时/);
  assert.throws(() => checked({ destination:'测试机场', actualArrivalDayOffset:2, actualArrivalTime:'03:31' }), /到达.*超过 24 小时/);
  const clockChange = { destination:'JFK', departureDate:'2026-10-31', departureTime:'10:00',
    arrivalDayOffset:0, arrivalTime:'12:00', actualArrivalDayOffset:1 };
  assert.doesNotThrow(() => checked({ ...clockChange, actualArrivalTime:'11:00' }));
  assert.throws(() => checked({ ...clockChange, actualArrivalTime:'11:01' }), /到达.*超过 24 小时/);
});

test('flight saves reject reversed planned and actual trips using airport time zones', () => {
  const check = extra => validateFlightTimes(createRecord({ ...base, ...extra }));
  assert.throws(() => check({ arrivalDayOffset:0, arrivalTime:'23:50' }), {
    message: '计划到达时间不能早于计划起飞时间。', fields: ['arrivalDayOffset','arrivalTime']
  });
  assert.throws(() => check({ actualDepartureDayOffset:1, actualDepartureTime:'00:20',
    actualArrivalDayOffset:1, actualArrivalTime:'01:19' }), {
    message: '实际到达时间不能早于实际起飞时间。', fields: ['actualArrivalDayOffset','actualArrivalTime']
  });
  assert.doesNotThrow(() => check({ destination:'LHR', departureTime:'18:00', arrivalDayOffset:0, arrivalTime:'16:00' }));
  assert.doesNotThrow(() => check({ arrivalDayOffset:1, arrivalTime:'00:30' }));
  assert.doesNotThrow(() => check({ origin:'NRT', destination:'LAX', departureTime:'00:30', arrivalDayOffset:-1, arrivalTime:'18:30' }));
});

test('flight time warnings compare clocks across dates and use inclusive duration thresholds', () => {
  const warnings = extra => flightTimeWarnings(createRecord({ ...base, ...extra }));
  assert.deepEqual(warnings({}), []);
  assert.deepEqual(warnings({ actualDepartureDayOffset:1, actualDepartureTime:'23:30' }), [
    '计划和实际起飞时间相同（23:30）。'
  ]);
  const actual = { actualDepartureDayOffset:0, actualDepartureTime:'23:40', actualArrivalDayOffset:1 };
  // PEK to HND adds one clock hour. The planned duration is 180 minutes.
  assert.match(warnings({ ...actual, actualArrivalTime:'06:40' })[0], /2 倍.*360 分钟.*180 分钟/);
  assert.match(warnings({ ...actual, actualArrivalTime:'02:10' })[0], /一半.*90 分钟.*180 分钟/);
  assert.deepEqual(warnings({ ...actual, actualArrivalTime:'06:39' }), []);
  assert.deepEqual(warnings({ ...actual, actualArrivalTime:'02:11' }), []);
});

test('provider timestamps map to distinct airport-local events, and distance accepts only the documented kilometre value',()=>{
  const row=provider();assert.equal(row.departureTime,'23:30');assert.equal(row.actualDepartureTime,'00:20');assert.equal(journeyCalendarDate(row, 'actualDepartureDayOffset'),'2026-11-17');assert.equal(row.flightDistance,'2100');
  const utc=provider({FlightDeptimeDate:'2026-11-16T16:20:00Z',FlightArrtimeDate:'2026-11-16T19:10:00Z'});
  assert.equal(journeyCalendarDate(utc, 'actualDepartureDayOffset'),'2026-11-17');assert.equal(utc.actualDepartureTime,'00:20');assert.equal(utc.actualArrivalTime,'04:10');
  const absent=provider({FlightDeptimeDate:'',FlightArrtimeDate:null,FlightDeptimeEstDate:'2026-11-17 01:00:00',FlightArrtimeReadyDate:'2026-11-17 05:00:00'});
  for(const key of ACTUAL_FLIGHT_FIELDS)assert.equal(absent[key],'');
  for(const distance of [null,'',0,-1,'2100 miles','N/A',true,100001])assert.equal(provider({distance}).flightDistance,'');
});

test('flight completion preserves manual events as a date-time pair and clears only provider data on context changes',()=>{
  const candidate=provider(),record=createRecord({...base,actualDepartureTime:'00:30',lockedFields:['actualDepartureTime']});
  const changes=flightCompletion(record,candidate);
  assert.equal(changes.actualDepartureDayOffset,undefined);assert.equal(changes.actualDepartureTime,undefined);assert.equal(changes.actualArrivalTime,'04:10');
  applyLookupValues(record,changes,true,{kind:'flight-lookup'});assert.equal(record.fieldSources.actualArrivalTime,'variflight');assert.equal(record.fieldSources.flightDistance,'variflight');
  markManualFields(record,['actualDepartureTime']);clearLookupValues(record);
  assert.equal(record.departureTime,'23:30');assert.equal(record.actualArrivalTime,'');assert.equal(record.flightDistance,'');assert.equal(record.actualDepartureTime,'00:30');assert.equal(record.fieldSources.actualDepartureTime,'manual');
});

test('actual times and flight distance round-trip in archives and imports with validation',()=>{
  const record=provider();
  for(const saved of [readArchive(archive([record]))[0],mapFlightResult([{flightNumber:record.service,...record}])[0]]){
    for(const key of [...ACTUAL_FLIGHT_FIELDS,'flightDistance'])assert.deepEqual(saved[key],record[key],key);
  }
  for(const extra of [{actualDepartureTime:'25:00'},{actualArrivalDayOffset:3},{boardingDayOffset:2},{flightDistance:'-2'}])assert.throws(()=>createRecord({...base,...extra}));
});

test('boarding-pass rendering and generated barcode remain based on planned time regardless of actual flight data',()=>{
  const planned=createRecord({...base,passenger:'张三',seat:'12A',seatClass:'Y'}),actual=createRecord({...planned,actualDepartureDayOffset:1,actualDepartureTime:'00:20',actualArrivalDayOffset:1,actualArrivalTime:'04:10',flightDistance:'2100'});
  assert.equal(ticketSVG(planned),ticketSVG(actual));assert.match(ticketSVG(actual),/23:30/);assert.doesNotMatch(ticketSVG(actual),/00:20|04:10/);
  const code=record=>createBoardingCode({...boardingCodeDefaults({...record,passenger:'ZHANG/SAN',pnr:'ABC123'}),sequence:'25',status:'1'});
  assert.deepEqual(code(planned),code(actual));
});

test('flight details show boarding only on the actual timeline', () => {
  const record = createRecord({ ...base, boardingDayOffset: -1, boardingTime: '22:55', gate: 'E23', seat: '24K', seatClass: 'Y',
    passenger: '示例旅客', identity: 'P00000000' });
  const details = JSDOM.fragment(ticketDetailsMarkup(record, {}, false));
  const journey = details.querySelector('[data-ticket-detail="journey"]');
  assert.equal(journey.querySelector('[data-detail-field="boardingTime"], [data-detail-field="boardingDayOffset"]'), null);
  assert.equal(journey.querySelector('[data-detail-field="gate"] dd').textContent, 'E23');
  assert.equal(journey.querySelector('[data-detail-field="seat"] dd').textContent, '24K · Y');
  assert.equal(details.querySelector('.flight-timing-boarding'), null);
  assert.match(details.querySelector('[data-ticket-detail="passenger"]').textContent, /P0\*{5}00/);

  const complete = createRecord({ ...record, actualDepartureDayOffset: 0, actualDepartureTime: '23:40',
    actualArrivalDayOffset: 1, actualArrivalTime: '04:21' });
  const timedDetails = JSDOM.fragment(ticketDetailsMarkup(complete, {}, false));
  const boarding = timedDetails.querySelector('.actual .flight-timing-boarding');
  assert.equal(boarding.textContent, '登机 22:55');
  assert.equal(boarding.dateTime, '2026-11-15T22:55');
  assert.equal(timedDetails.querySelector('[data-detail-field="boardingTime"], [data-detail-field="boardingDayOffset"]'), null);
});

test('flight details mark a track crossing with an icon on the actual timeline', () => {
  const record = demoRecords('2026-11-30').find(ticket => ticket.service === 'CA181');
  const details = ticket => JSDOM.fragment(ticketDetailsMarkup(ticket, {}, false));
  const page = details(record);
  const marker = page.querySelector('.flight-timing-row.actual .flight-solar-marker.sunset');
  const position = Number.parseFloat(marker.style.getPropertyValue('--at'));
  assert.ok(position > 30 && position < 50);
  assert.equal(marker.getAttribute('aria-label'), '日落');
  assert.equal(marker.textContent.trim(), '');
  assert.ok(marker.querySelector('svg'));
  assert.equal(page.querySelector('.flight-timing-row.planned .flight-solar-marker'), null);
  assert.equal(details({ ...record, flightTrack: undefined }).querySelector('.flight-solar-marker'), null);
  assert.equal(details({ ...record, actualArrivalTime: '' }).querySelector('.flight-solar-marker'), null);
  assert.ok(details({ ...record, departureTime: '', arrivalTime: '' }).querySelector('.flight-timing-row.actual .flight-solar-marker'));
});

test('the connection timeline places each actual layover between flights and skips day markers across time zones', () => {
  const ticketNumber = '9990000000010';
  const leg = (service, origin, destination, date, departure, arrivalDate, arrival) => createRecord({
    ...base, service, origin, destination, ticketNumber,
    departureDate: date, departureTime: departure,
    actualDepartureDayOffset: 0, actualDepartureTime: departure, actualArrivalDayOffset: journeyDayOffset(date, arrivalDate), actualArrivalTime: arrival
  });
  const first = leg('CA981', 'PEK', 'JFK', '2026-03-07', '17:00', '2026-03-07', '23:30');
  const second = leg('BA178', 'JFK', 'LHR', '2026-03-08', '04:30', '2026-03-08', '15:40');
  const last = leg('BA304', 'LHR', 'CDG', '2026-03-08', '18:05', '2026-03-08', '20:20');
  const plot = JSDOM.fragment(flightConnectionTimeline(last, [last, first, second]));
  const ranges = [...plot.querySelectorAll('.flight-timing-range')];
  const transfers = [...plot.querySelectorAll('.flight-connection-axis .flight-connection-transfer')];
  assert.equal(ranges.length, 3);
  assert.equal(ranges[0].style.getPropertyValue('--from'), '0.000%');
  assert.equal(ranges.at(-1).style.getPropertyValue('--to'), '100.000%');
  assert.deepEqual(transfers.map(label => label.textContent), ['4h0m', '2h25m']);
  for (const [index, transfer] of transfers.entries()) {
    const position = parseFloat(transfer.style.getPropertyValue('--at'));
    assert.ok(position > parseFloat(ranges[index].style.getPropertyValue('--to')));
    assert.ok(position < parseFloat(ranges[index + 1].style.getPropertyValue('--from')));
  }
  assert.equal(plot.querySelector('.flight-connection-day-break, dl'), null);
  const incomplete = JSDOM.fragment(flightConnectionTimeline(last, [last, first, { ...second, actualDepartureDayOffset: '' }]));
  assert.equal(incomplete.querySelector('.flight-timing-axis'), null);
  assert.equal(incomplete.querySelectorAll('time').length, 5);
  assert.equal(incomplete.querySelector('.flight-connection-transfer-fallback').textContent, '2h25m');
  assert.equal(flightConnectionTimeline(first, [first, { ...second, ticketNumber: '9990000000011' }]), '');
});

test('the connection timeline marks the exact midnight positions when all airports use one time zone', () => {
  const first = createRecord({ ...base, destination: 'SHA', ticketNumber: '9990000000011',
    departureDate: '2026-11-28', actualDepartureDayOffset: 0, actualDepartureTime: '22:00',
    actualArrivalDayOffset: 0, actualArrivalTime: '23:30' });
  const next = createRecord({ ...base, service: 'MU5403', origin: 'SHA', destination: 'CTU', ticketNumber: first.ticketNumber,
    departureDate: '2026-11-29', actualDepartureDayOffset: 0, actualDepartureTime: '00:30',
    actualArrivalDayOffset: 0, actualArrivalTime: '02:00' });
  const plot = JSDOM.fragment(flightConnectionTimeline(next, [next, first]));
  const [marker] = plot.querySelectorAll('.flight-connection-day-break');
  assert.equal(plot.querySelectorAll('.flight-connection-day-break').length, 1);
  assert.equal(marker.title, '2026-11-29 00:00');
  assert.equal(marker.style.getPropertyValue('--at'), '50.000%');
  assert.equal(plot.querySelector('.flight-connection-transfer').textContent, '1h0m');
  const sameDay = { ...first, actualDepartureTime: '19:00', actualArrivalTime: '20:30' };
  const earlier = { ...next, departureDate: sameDay.departureDate, actualDepartureTime: '21:30',
    actualArrivalDate: sameDay.actualArrivalDate, actualArrivalTime: '23:00' };
  assert.equal(JSDOM.fragment(flightConnectionTimeline(earlier, [earlier, sameDay])).querySelector('.flight-connection-day-break'), null);
});
