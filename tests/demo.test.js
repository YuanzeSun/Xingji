import {calendarDate} from '../src/journey-date.js';
import {journeyCalendarDate} from '../src/journey-days.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {demoRecords} from '../src/demo.js';
import {railJourneyMatches,railJourneyRange} from '../src/rail-journey.js';
import {railRouteMatches} from '../src/rail-route-snapshot.js';
import {savedRailwayNetwork} from '../src/railway-network.js';
import {railJourneyMarkup} from '../src/rail-journey-ui.js';
import {readBoardingCode} from '../src/bcbp.js';
import {validateTicketForm} from '../src/ticket-form.js';
import {journeyStatistics} from '../src/statistics-model.js';
import {ticketSVG} from '../src/tickets.js';
import {boardingBaggageIndex,withBoardingBaggage} from '../src/boarding-baggage.js';
import { ELECTRONIC_RAIL_RECEIPT } from '../src/rail-template.js';

test('recent sample journeys follow the date across month and year boundaries while historical tickets keep their dates',()=>{
  for(const today of ['2026-11-17','2027-01-02']){
    const rows=demoRecords(today),recent=rows.filter(record=>Date.parse(today)-Date.parse(calendarDate(record.departureDate))>0 && Date.parse(today)-Date.parse(calendarDate(record.departureDate))<=3*86400000);
    assert.equal(rows.length,12);assert.equal(recent.length,5);assert.equal(recent.filter(record=>record.type==='rail').length,2);assert.equal(recent.filter(record=>record.type==='flight').length,3);
    assert.equal(calendarDate(rows.find(record=>record.template==='rail-blue').departureDate),'2018-10-01');assert.equal(calendarDate(rows.find(record=>record.template==='rail-red-classic').departureDate),'2014-07-12');assert.equal(calendarDate(rows.find(record=>record.template==='rail-red').departureDate),'2017-09-10');
    for(const record of rows){assert.doesNotThrow(()=>validateTicketForm(record));assert.ok(calendarDate(record.departureDate)<=journeyCalendarDate(record, 'arrivalDayOffset'));for(const key of ['passenger','identity','origin','destination','departureTime','arrivalTime','price','gate','departureZone','arrivalZone'])assert.ok(record[key],record.id+' '+key);assert.equal(Object.hasOwn(record, 'orderNumber'),record.type==='rail');
      assert.ok(record.template === ELECTRONIC_RAIL_RECEIPT ? record.railInvoice?.electronicTicketNumber : record.ticketNumber, record.id);
    }
    const statistics=journeyStatistics(rows,{dateTo:today},today);
    assert.equal(statistics.flight,6);assert.equal(statistics.rail,6);
    assert.equal(statistics.fares.flight.cents, 612000);
    assert.deepEqual(statistics.repeatedTrainsets.map(({name,count})=>({name,count})),[{name:'CR400BF-B-5099',count:2}]);
    assert.deepEqual(statistics.repeatedAircraft.map(({name,count})=>({name,count})),[{name:'B-DEMO1',count:2}]);
  }
});

test('every sample train has an offline route with line names, a complete timetable and applicable rolling-stock fields',()=>{
  const rows=demoRecords('2026-11-17').filter(record=>record.type==='rail');
  assert.deepEqual(rows.map(record=>record.service),['G21','G7602','Z83','G6203','C2021','G21']);
  for(const record of rows){
    assert.equal(railRouteMatches(record),true,record.service);assert.equal(railJourneyMatches(record),true,record.service);
    assert.ok(record.railRoute.lineLabels?.length || record.railRoute.fullRoute?.lineLabels?.length);
    assert.ok(record.railRoute.elevation.values.length > 1);
    for(const key of ['carriage','seat','seatClass','issuer','railBureau','railModel','railPowerSupply','railMileage','railRunner','railCarOwner','railPlatform'])assert.ok(record[key],record.service+' '+key);
    if (record.template === ELECTRONIC_RAIL_RECEIPT) {
      assert.match(record.railInvoice.electronicTicketNumber, /^\d{25}$/);
      assert.equal(Object.hasOwn(record, 'ticketNumber'), false);
      assert.equal(Object.hasOwn(record, 'saleCode'), false);
    } else {
      assert.ok(record.saleCode);
      assert.ok(record.ticketCode);
    }
    const range=railJourneyRange(record.railJourney);assert.equal(calendarDate(record.railJourney.stops[range.from].departureDate),calendarDate(record.departureDate));assert.equal(calendarDate(record.railJourney.stops[range.to].arrivalDate),journeyCalendarDate(record, 'arrivalDayOffset'));
    assert.match(railJourneyMarkup(record,rows),/列车全程/);
    const access=record.railJourney.access[0];assert.equal(access.station,record.origin);assert.equal(access.platform,record.railPlatform);assert.equal(calendarDate(access.date),calendarDate(record.departureDate));assert.ok(access.gates.length);
    if(record.service!=='Z83'){
      assert.ok(record.railTrainsets);
      for(const stock of record.railJourney.trainsets)for(const key of ['customType','modelRemark','carRemark'])assert.ok(stock[key],record.service+' '+key);
    }
  }
  const before=globalThis.fetch;globalThis.fetch=()=>{throw new Error('Demo must not call an API');};
  try{const network=savedRailwayNetwork(rows);assert.equal(network.routes.length,5);assert.deepEqual(network.unmatched,[]);assert.deepEqual(network.failed,[]);}
  finally{globalThis.fetch=before;}
  const beijing=rows.find(record=>record.service==='G21');assert.ok(beijing.railRoute.fullRoute.stops.length>beijing.railRoute.stops.length);assert.ok(beijing.railRoute.lineLabels.some(label=>/京沪/.test(label.name)));
  const overnight=rows.find(record=>record.service==='Z83');assert.equal(overnight.arrivalDayOffset, 1);assert.equal(journeyCalendarDate(overnight, 'arrivalDayOffset'),'2014-07-13');
  rows[0].railRoute.stops[0].name='Changed';assert.equal(demoRecords('2026-11-17')[0].railRoute.stops[0].name,'北京南');
});

test('demo flights have independent boarding codes and cover the aircraft grouping options',()=>{
  const rows=demoRecords('2026-11-17').filter(record=>record.type==='flight');
  const baggage = boardingBaggageIndex(rows);
  for(const record of rows){
    const code=readBoardingCode(record.boardingCode);assert.equal(record.boardingCodeSource,'generated');assert.equal(code.service,record.service);assert.equal(code.originCode,record.originCode);assert.equal(code.destinationCode,record.destinationCode);assert.equal(code.seat,record.seat);assert.equal(code.cabin,record.seatClass);assert.equal(code.pnr,record.pnr);assert.equal(atob(record.boardingCode.rawBytes)[22],' ');
    for(const key of ['aircraft','aircraftRegistration','departureTerminal','arrivalTerminal','boardingTime','pnr','flightDistance','actualDepartureTime','actualArrivalTime','frequentFlyerCarrier','frequentFlyerNumber'])assert.ok(record[key],record.service+' '+key);
    assert.deepEqual([record.arrivalDayOffset, record.actualDepartureDayOffset, record.actualArrivalDayOffset], [0, 0, 0]);
  }
  assert.deepEqual(rows.filter(record => baggage.get(record.id)?.sticker).map(record => record.service), ['CA181', 'MU9901']);
  const first = rows.find(record => record.service === 'CA181'), onward = rows.find(record => record.service === 'NH108');
  assert.equal(first.ticketNumber, onward.ticketNumber);
  assert.equal(first.destinationCode, onward.originCode);
  assert.equal(first.checkedBaggageCount, onward.checkedBaggageCount);
  assert.match(ticketSVG(withBoardingBaggage(first, baggage)), /TO: SFO NH108 14NOV<.*VIA: HND CA181 14NOV</s);
  assert.equal(rows.find(record=>record.service==='MU5403').destinationCode,'CTU');assert.equal(rows.find(record=>record.service==='CA181').destinationCode,'HND');assert.equal(rows.find(record=>record.service==='CA181').passenger,'EXAMPLE/TRAVELER');
  assert.equal(new Set(rows.map(record=>record.boardingCode.rawBytes)).size, rows.length);
  assert.deepEqual(rows.filter(record => record.service.startsWith('MU990')).map(record=>record.aircraft),['737-8Q8','737-800','737-8']);
  const counts = aircraftSubtypes => Object.fromEntries(journeyStatistics(rows,{aircraftSubtypes}).aircraft.map(({name,count})=>[name,count]));
  assert.deepEqual(counts(true),{'737-800':2,'737 MAX 8':1,A321ceo:1,'A330-300':1,'787-9':1});
  assert.deepEqual(counts(false),{'737':3,'787':1,A321:1,A330:1});
  const mileage = journeyStatistics(rows, { dateTo: '2026-11-17' }, '2026-11-17');
  assert.equal(mileage.flightMileageTrips, 6);
  assert.equal(rows.find(record=>record.service==='MU9901').flightStop.airport, 'WUH');
  assert.equal(mileage.flightMileage, 17068);
});
