import {calendarDate, journeyDate} from '../src/journey-date.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createRecord, archive, readArchive } from '../src/model.js';
import { railQuery, railDetails, railCompletion } from '../src/rail-lookup-model.js';
import { lookupRailDetails } from '../src/rail-data.js';
import { railLookupMarkup, railTimetableMarkup, bindRailLookup as bindRailLookupUI } from '../src/rail-lookup.js';
import { lookupRailTimetableReference } from '../src/rail-timetable-reference.js';
import { applyLookupValues } from '../src/lookup-values.js';
import { fieldSourceLabel } from '../src/field-sources.js';
import { journeyStatistics } from '../src/statistics-model.js';
import { mountStatistics } from '../src/statistics.js';
import { ticketSVG } from '../src/tickets.js';
import { ticketDetailsMarkup } from '../src/ticket-details.js';
import { railMileageComparisonMarkup } from '../src/rail-journey-ui.js';
import { railRouteNeedsSave, RAIL_TIMETABLE_ROUTE } from '../src/rail-route-snapshot.js';

const record = extra => createRecord({ type:'rail', service:'G1', origin:'北京南', destination:'上海虹桥', departureDate:'2026-11-17', ...extra });
const railEditor = ticket => railLookupMarkup(ticket) + railTimetableMarkup(ticket);
const bindRailLookup = (form, options) => bindRailLookupUI(form, {
  lookupReference: async () => { throw new Error('测试未返回参考资料'); }, ...options
});
const payload = extra => ({ success:true, data:{ bureau:'H', bureauShortName:'上局', car:'CR400BF-S', numberFull:['G1'], rundays:['20261116','20261117'], timetable:[{station:'北京南',day:0,arrive:'06:30',depart:'06:30'},{station:'南京南',day:0,arrive:'10:13',depart:'10:15'},{station:'上海虹桥',day:0,arrive:'11:24',depart:'11:24'}], ...extra } });

test('rail inference only runs with a matching timetable and an empty route, and records its own source', async () => {
  const ticket = record();
  const dom = new JSDOM('<form>' + railEditor(ticket) + '</form>');
  const form = dom.window.document.querySelector('form');
  const origin = [116.38, 39.87], destination = [121.32, 31.19];
  const route = { service: ticket.service, origin: ticket.origin, destination: ticket.destination,
    source: RAIL_TIMETABLE_ROUTE, queriedAt: '2026-12-01T00:00:00Z', segments: [[origin, destination]],
    stops: [{ name: ticket.origin, coordinates: origin }, { name: ticket.destination, coordinates: destination }] };
  const alternate = { ...route, segments: [[origin, [117.5, 36], destination]] };
  const elevationRoutes = [];
  let pending, requested = 0, mileageComparisons = [], candidates, choice = 0;
  const reviewed = [];
  const dispose = bindRailLookup(form, { getRecord: () => ticket, canQuery: () => true,
    apply: (changes, source) => applyLookupValues(ticket, changes, true, source),
    inferRoute: async () => { requested++; return candidates || [{ route, mileageComparisons }]; },
    pickRoute: async (_record, options) => { reviewed.push(options); return options[choice]; },
    loadElevation: async segments => { elevationRoutes.push(segments); },
    onPending: promise => { pending = promise; }
  });
  const infer = form.querySelector('[data-rail-infer]');
  assert.equal(infer.disabled, true);
  infer.click();
  assert.equal(requested, 0);
  ticket.railJourney = railDetails(payload(), railQuery(ticket)).railJourney;
  form.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(infer.disabled, false);
  infer.click();
  assert.equal(infer.disabled, true);
  await pending;
  assert.equal(ticket.railRoute, route);
  assert.equal(reviewed[0].length, 1);
  assert.equal(ticket.fieldSources.railRoute, RAIL_TIMETABLE_ROUTE);
  assert.equal(infer.disabled, true);
  const [saved] = readArchive(archive([ticket]));
  assert.equal(saved.railRoute.source, RAIL_TIMETABLE_ROUTE);
  assert.equal(railRouteNeedsSave(saved, { ...route, source: undefined }), true);
  ticket.railRoute = '';
  form.dispatchEvent(new dom.window.Event('rail-route-removed'));
  assert.equal(infer.disabled, false);
  mileageComparisons = [
    { from: '北京南', to: '南京南', length: 1015, mileage: 1000, mismatch: false },
    { from: '南京南', to: '苏州北', length: 85, mileage: 300, mismatch: true },
    { from: '苏州北', to: '上海虹桥', length: 76, mileage: null, mismatch: false }
  ];
  choice = null;
  infer.click();
  await pending;
  assert.equal(ticket.railRoute, '');
  const comparison = JSDOM.fragment(railMileageComparisonMarkup(reviewed[1][0].mileageComparisons));
  const cells = [...comparison.querySelectorAll('tbody tr')].map(row => [...row.cells].map(cell => cell.textContent));
  assert.deepEqual(cells, [
    ['北京南 → 南京南', '1,000.0', '1,015.0', '+15.0'],
    ['南京南 → 苏州北', '300.0', '85.0', '-215.0'],
    ['苏州北 → 上海虹桥', '—', '76.0', '—']
  ]);
  assert.equal(comparison.querySelector('.rail-mileage-warning').textContent, '-215.0');
  assert.match(form.querySelector('[data-rail-status]').textContent, /已取消/);
  choice = 0;
  infer.click();
  await pending;
  assert.equal(ticket.railRoute, route);
  assert.equal('mileageComparisons' in readArchive(archive([ticket]))[0].railRoute, false);
  ticket.railRoute = '';
  form.dispatchEvent(new dom.window.Event('rail-route-removed'));
  candidates = [{ route, mileageComparisons: [] }, { route: alternate, mileageComparisons: [] }];
  choice = null;
  infer.click();
  await pending;
  assert.equal(ticket.railRoute, '');
  choice = 1;
  infer.click();
  await pending;
  assert.equal(ticket.railRoute, alternate);
  assert.deepEqual(elevationRoutes, [route.segments, route.segments, alternate.segments]);
  dispose();
  dom.window.close();
});

test('RailGo requests send only public train and start-day identifiers and reject absent or mismatched data', async () => {
  const ticket = record({service:'ｇ１',passenger:'示例旅客',identity:'P000001',price:'100'}), query=railQuery(ticket), calls=[];
  const result=await lookupRailDetails(query,{fetcher:async(url,options)=>{calls.push({url,options});return Response.json(payload());}});
  const url=new URL(calls[0].url);
  assert.deepEqual([...url.searchParams],[['trainNum','G1'],['date','20261117']]);
  assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.referrerPolicy,'no-referrer');
  assert.equal(result.railBureau,'上海局');assert.equal(result.railModel,'CR400BF-S');
  assert.throws(()=>railQuery({...ticket,departureDate:'2026-11'}),/完整/);
  assert.throws(()=>railQuery({...ticket,service:'G1?secret=x'}),/车次/);
  assert.throws(()=>railQuery({...ticket,type:'flight'}),/火车行程/);
  assert.throws(()=>railQuery({...ticket,template:'rail-refund-receipt'}),/火车行程/);
  assert.throws(()=>railDetails(payload({rundays:['20261118']}),query),/未确认/);
  assert.throws(()=>railDetails(payload({rundays:[]}),query),/返回了时刻表，但未提供开行日期/);
  assert.throws(()=>railDetails(payload({numberFull:['G2']}),query),/未确认/);
  assert.throws(()=>railDetails(payload({bureauShortName:'京局'}),query),/不一致/);
  assert.throws(()=>railDetails(payload(),{...query,origin:'深圳北'}),/已返回时刻表.*缺少「深圳北」/);
  await assert.rejects(lookupRailDetails(query,{fetcher:async()=>Response.json({success:false},{status:400})}),/未查到/);
  await assert.rejects(lookupRailDetails(query,{fetcher:async()=>new Response('',{status:429})}),/较频繁/);
});

test('a boarding day is checked against the first-station date, including an after-midnight station departure', () => {
  const ticket=record({origin:'南京南'}), wrong=railQuery(ticket);
  const data=payload({timetable:[{station:'北京南',day:0,arrive:'19:00',depart:'19:00'},{station:'南京南',day:0,arrive:'23:58',depart:'00:05'},{station:'上海虹桥',day:1,arrive:'02:00',depart:'02:00'}]});
  assert.throws(() => railDetails(data, wrong), {
    message: '查询结果对应的上车日为 2026-11-18，未填入', retryDate: '2026-11-16',
  });
  const sameDay = railQuery(record({ departureDate: '2025-09-30' }), '2025-10-01');
  assert.throws(() => railDetails(payload({ rundays: ['20251001'] }), sameDay),
    /上车日为 2025-10-01，未填入/);
  const query=railQuery(ticket,'2026-11-16'), result=railDetails(data,query);
  const completion=railCompletion(ticket,result,'2026-11-16');
  assert.equal(completion.departureTime,'00:05');assert.equal(completion.arrivalDayOffset, 0);assert.equal(completion.arrivalTime,'02:00');
  assert.equal(railCompletion({ ...ticket, arrivalTime: '02:00' }, result, '2026-11-16').arrivalDayOffset, 0);
  assert.equal(railCompletion({ ...ticket, arrivalTime: '02:15' }, result, '2026-11-16').arrivalDayOffset, undefined);
  const conflicts = [];
  const partial = { ...ticket, arrivalTime: '02:15', fieldSources: { arrivalTime: 'manual' } };
  assert.equal(railCompletion(partial, result, '2026-11-16', conflicts).arrivalDayOffset, undefined);
  assert.deepEqual(conflicts[0].companion, { arrivalDayOffset: 0 });
  assert.equal(calendarDate(completion.railJourney.query.startDate),'2026-11-16');assert.equal(completion.railBureau,'上海局');assert.equal(completion.railModel,'CR400BF-S');
  const protectedFields=railCompletion({...ticket,railBureau:'北京局',lockedFields:['railModel','departureTime']},result,'2026-11-16');
  assert.equal(protectedFields.railBureau,undefined);assert.equal(protectedFields.railModel,undefined);assert.equal(protectedFields.departureTime,undefined);
  assert.deepEqual(railCompletion({...ticket,destination:'苏州北'},result,'2026-11-16'),{});
});

test('RailGo corrects a conflicting bureau using the named passenger department, regardless of vehicle ownership', () => {
  const ticket = record({ service: 'T47', origin: '北京', destination: '齐齐哈尔', departureDate: '2026-11-24' });
  const data = payload({ bureau: 'P', bureauShortName: '京局', runner: '齐齐哈尔客运段', carOwner: '齐齐哈尔北车辆段',
    numberFull: ['T47'], rundays: ['20261124'], timetable: [
      { station: '北京', day: 0, depart: '19:10' }, { station: '齐齐哈尔', day: 1, arrive: '09:15' }
    ] });
  const query = railQuery(ticket), result = railDetails(data, query);
  assert.equal(result.railBureau, '哈尔滨局');
  assert.equal(result.bureauInferred, true);
  assert.deepEqual(result.reportedBureaus, ['北京局']);
  assert.equal(result.railRunner, '齐齐哈尔客运段');
  assert.equal(result.railCarOwner, '齐齐哈尔北车辆段');
  assert.equal(railCompletion(ticket, result).railBureau, '哈尔滨局');
  const unknown = railDetails({ ...data, data: { ...data.data, runner: '' } }, query);
  assert.equal(unknown.railBureau, '北京局');
  assert.equal(unknown.bureauInferred, false);
});

test('RailGo suggests the closest available start day from the matching timetable', () => {
  const query = railQuery(record({ departureDate: '2026-03-01' }));
  const rundays = ['20260302', '20260231', '20260228', '20260320'];
  assert.throws(() => railDetails(payload({ rundays }), query), {
    message: 'RailGo 未确认查询日期开行，未填入', retryDate: '2026-02-28',
  });
  assert.throws(() => railDetails(payload({ rundays, numberFull: ['G2'] }), query), error =>
    error.message === 'RailGo 未确认所查车次' && !error.retryDate);
});

test('new prefixes pass the lookup and snapshot checks, including combined numbers', async () => {
  for (const [service, trainNum] of [['N3', 'N3'], ['V1066/7', 'V1066']]) {
    const ticket = record({ service, departureDate: '2026-11-25' });
    const day = { numberFull: [trainNum], rundays: ['20261125'] };
    const result = await lookupRailDetails(railQuery(ticket), { enrich: false, fetcher: async url => {
      const params = new URL(url).searchParams;
      assert.equal(params.get('trainNum'), trainNum);
      assert.equal(params.get('date'), '20261125');
      return Response.json(payload(day));
    } });
    const [saved] = readArchive(archive([createRecord({ ...ticket, ...railCompletion(ticket, result) })]));
    assert.equal(saved.railJourney.query.trainNum, trainNum);
    assert.equal(saved.service, service);
    const wrongRoute = payload(day);
    wrongRoute.data.timetable[0].station = '杭州东';
    await assert.rejects(lookupRailDetails(railQuery(ticket), {
      enrich: false, fetcher: async () => Response.json(wrongRoute),
    }), /已返回时刻表.*缺少「北京南」/);
  }
});

test('a RailGo timetable without run dates can still supply independently matched track geometry', async () => {
  const ticket = record({ service: 'G749', departureDate: '2026-07-13', destination: '南京南' });
  const query = railQuery(ticket);
  const main = payload({ numberFull: ['G749'], rundays: [] });
  const north = [116.38, 39.87], south = [118.80, 31.97], calls = [];
  const track = { success: true, data: {
    stations: [{ 北京南: north }, { 南京南: south }],
    train: { '北京南-南京南': { index: 1, line: [north, [117, 35], south] } }
  } };
  const lookup = (mainData, mapData) => lookupRailDetails(query, { fetcher: async url => {
    const { pathname } = new URL(url);
    calls.push(pathname);
    if (pathname.endsWith('/getTrainMain')) return Response.json(mainData);
    if (pathname.endsWith('/mapLine')) return Response.json(mapData);
    return new Response(null, { status: 404 });
  } });
  const result = await lookup(main, track);
  assert.deepEqual(result.railRoute.stops.map(stop => stop.name), ['北京南', '南京南']);
  assert.match(result.timetableError, /未提供开行日期/);
  assert.equal(result.railJourney, undefined);
  assert.equal(result.railModel, undefined);
  assert.equal(calls.some(path => path.endsWith('/query') || path.endsWith('/getCoachPic')), false);

  const mismatchedTrack = { ...track, data: { ...track.data, stations: [...track.data.stations].reverse() } };
  const unmatched = await lookup(main, mismatchedTrack);
  assert.match(unmatched.timetableError, /未提供开行日期/);
  assert.equal(unmatched.railRoute, undefined);
  assert.equal(unmatched.railJourney, undefined);
  assert.equal(unmatched.railRunner, undefined);
  calls.length = 0;
  await assert.rejects(lookup(payload({ numberFull: ['G2'], rundays: [] }), track), /未确认所查车次/);
  assert.deepEqual(calls, ['/api/v2/getTrainMain']);
});

test('one rail query adds station mileage to an identical saved timetable and uses undated units only after cross-checking', async () => {
  const ticket = record({ departureTime: '06:30' }), query = railQuery(ticket);
  const dated = railDetails(payload(), query);
  const snapshotDate = journeyDate('2026-11-14');
  ticket.railJourney = { ...dated.railJourney, timetableReference: { provider: 'open-crh-tracker' } };
  const origin = [116.38, 39.87], destination = [121.32, 31.19];
  const savedRoute = ticket.railRoute = {
    service: ticket.service, origin: ticket.origin, destination: ticket.destination, queriedAt: dated.railJourney.queriedAt,
    segments: [[origin, destination]], stops: [{ name: ticket.origin, coordinates: origin }, { name: ticket.destination, coordinates: destination }]
  };
  const log = { ...dated, railBureau: '', railRunner: '', railCarOwner: '', railModel: '', railMileage: '1318',
    railJourney: { ...dated.railJourney, timetableReference: { provider: 'raillog', snapshotDate },
      distanceQueriedAt: dated.railJourney.queriedAt,
      stops: dated.railJourney.stops.map((stop, i) => ({ ...stop, distanceKm: [0, 1018, 1318][i] })) } };
  const dom = new JSDOM('<form>' + railEditor(ticket) + '</form>');
  const form = dom.window.document.querySelector('form');
  let pending, disagrees = true;
  const cleanup = bindRailLookup(form, {
    getRecord: () => ticket, canQuery: () => true, onPending: value => { pending = value; },
    apply: (changes, source) => applyLookupValues(ticket, changes, true, source),
    lookup: (request, options) => lookupRailDetails(request, { ...options, fetcher: async url => {
      if (!new URL(url).pathname.endsWith('/getTrainMain')) return new Response(null, { status: 404 });
      const result = payload({ rundays: [], bureau: 'C', bureauShortName: '呼局', runner: '包头客运段', carOwner: '包头车辆段' });
      if (disagrees) result.data.timetable[1].depart = '10:16';
      return Response.json(result);
    } }),
    lookupReference: async provider => { if (provider === 'raillog') return log; throw Error('暂无资料'); }
  });
  try {
    const run = async () => { form.querySelector('[data-rail-lookup]').click(); await pending; };
    await run();
    assert.equal(ticket.railRoute, savedRoute);
    assert.equal(ticket.railBureau, '');
    assert.equal(ticket.railMileage, '1318');
    assert.deepEqual(ticket.railJourney.stops.map(stop => stop.distanceKm), [0, 1018, 1318]);
    assert.equal(ticket.railJourney.timetableReference.provider, 'open-crh-tracker');
    assert.match(form.querySelector('[data-rail-result]').textContent, /距始发 km/);
    assert.match(form.querySelector('[data-rail-status]').textContent, /RailLog.*已补全各站里程/s);
    disagrees = false;
    await run();
    assert.equal(ticket.railRoute, savedRoute);
    assert.deepEqual([ticket.railBureau, ticket.railRunner, ticket.railCarOwner], ['呼和浩特局', '包头客运段', '包头车辆段']);
    assert.equal(fieldSourceLabel(ticket, 'railBureau'), 'RailGo 参考');
    assert.equal(ticket.railJourney.timetableReference.provider, 'open-crh-tracker');
    assert.equal(ticket.railFieldDates.railBureau, undefined);
    assert.match(form.querySelector('[data-rail-status]').textContent, /RailGo 参考（开行日未确认）.*已补全或更新/s);
  } finally { cleanup(); dom.window.close(); }
});

test('a renumbered old train can save its reference geometry without a matching historical timetable', async () => {
  const ticket = record({ service: 'T47', departureDate: '2026-09-24', origin: '北京', destination: '齐齐哈尔' });
  const stations = [{ 北京: [116.42, 39.90] }, { 齐齐哈尔: [124.00, 47.34] }];
  const track = { success: true, data: { stations, train: {
    '北京-齐齐哈尔': { index: 0, line: [[116.42, 39.90], [122.85, 41.50], [124.00, 47.34]] }
  } } };
  const calls = [];
  let routeData = track;
  const lookup = (query, options) => lookupRailDetails(query, { ...options, fetcher: async url => {
    const address = new URL(url);
    if (address.pathname.endsWith('/getTrainMain')) {
      calls.push(address.searchParams.get('trainNum') + '/' + address.searchParams.get('date'));
      return Response.json(payload({
        numberFull: ['T47'], rundays: ['20261124'],
        timetable: [{ station: '北京', day: 0, depart: '18:41' }, { station: '齐齐哈尔', day: 1, arrive: '09:41' }]
      }));
    }
    if (address.pathname.endsWith('/mapLine')) {
      const number = address.searchParams.get('train');
      calls.push(number);
      return number === 'N17' ? Response.json(routeData) : new Response(null, { status: 500 });
    }
    return new Response(null, { status: 503 });
  } });
  const dom = new JSDOM('<form>' + railEditor(ticket) + '<button type="submit">保存</button></form>');
  const form = dom.window.document.querySelector('form');
  let pending;
  const cleanup = bindRailLookup(form, {
    getRecord: () => ticket, canQuery: () => true, lookup, onPending: value => { pending = value; },
    apply: (changes, source) => applyLookupValues(ticket, changes, !!source, source)
  });
  try {
    form.querySelector('[data-rail-lookup]').click();
    await pending;
    assert.deepEqual(calls, ['T47/20260924', 'T47', 'N17']);
    const [saved] = readArchive(archive([ticket]));
    assert.equal(saved.service, 'T47');
    assert.equal(saved.railRoute.service, 'T47');
    assert.equal(saved.railRoute.sourceService, 'N17');
    assert.equal(saved.railJourney, '');
    assert.match(form.querySelector('[data-rail-status]').textContent, /参考线路.*N17.*未确认查询日期开行/s);
    assert.equal(form.querySelector('[data-rail-retry-date]').hidden, false);

    const reference = await lookup(railQuery(ticket, '2026-11-24'), { allowReference: true });
    assert.equal(reference.railRoute.sourceService, 'N17');
    assert.equal(calendarDate(reference.railJourney.query.referenceFor), '2026-09-24');

    routeData = { ...track, data: { ...track.data, stations: [...stations].reverse() } };
    await assert.rejects(lookup(railQuery(ticket)), /未确认查询日期开行/);
    calls.length = 0;
    await assert.rejects(lookup(railQuery({ ...ticket, departureDate: '2026-11-25' })), /未确认查询日期开行/);
    assert.deepEqual(calls, ['T47/20261125']);
  } finally { cleanup(); dom.window.close(); }
});

test('one query merges all three providers and reviews differences with individual sources and data dates', async () => {
  const ticket = record({ origin: '南京南', departureTime: '00:05' });
  const dom = new JSDOM('<form>' + railEditor(ticket) + '<button type="submit">保存</button></form>');
  const form = dom.window.document.querySelector('form');
  const fallback = form.querySelector('[data-rail-providers]'), railLog = fallback.querySelector('[data-rail-provider="raillog"]');
  const tracker = fallback.querySelector('[data-rail-provider="open-crh-tracker"]');
  const go = form.querySelector('[data-rail-lookup]');
  const calls = [];
  const trainCode = { prefix: 'G', number: 1 };
  const day = Date.parse('2026-11-16') / 86400000;
  const metadataDay = day + 1, midnight = metadataDay * 86400 - 8 * 3600;
  const trackerArrival = 93660;
  const cleanup = bindRailLookup(form, {
    getRecord: () => ticket,
    canQuery: () => true,
    apply: (changes, source) => applyLookupValues(ticket, changes, !!source, source),
    lookup: async query => {
      calls.push('RailGo');
      return railDetails(payload({ timetable: [
        { station: '北京南', day: 0, depart: '19:00' },
        { station: '南京南', day: 0, arrive: '23:58', depart: '00:05' },
        { station: '上海虹桥', day: 1, arrive: '02:00' }
      ] }), query);
    },
    lookupReference: (provider, query, time, options) => lookupRailTimetableReference(provider, query, time, {
      ...options,
      fetcher: async (address, request) => {
        const url = new URL(address);
        assert.equal(request.credentials, 'omit');
        calls.push(url.pathname);
        if (url.hostname === 'crh.lihugang.top') {
          if (url.pathname.endsWith('/current')) return Response.json({ ok: true, data: {
            trainCode, serviceDay: metadataDay, bureauCode: 'P', bureauName: '京局', passengerDepartment: '齐齐哈尔客运段',
            stops: [
              { stationName: '北京南', departAt: midnight + 68400 },
              { stationName: '南京南', arriveAt: midnight + 86280, departAt: midnight + 86700 },
              { stationName: '上海虹桥', arriveAt: midnight + trackerArrival }
            ]
          } });
          if (url.pathname === '/api/v2/history/train/G1') return Response.json({ ok: true, data: {
            trainCode, items: [{ serviceDay: day, timetableId: 1, emuId: 1, status: 1 }], emuCodeMappings: { 1: 'CR400BF-A-5059' }
          } });
          return Response.json({ ok: true, data: {
            trainCode, items: [{ serviceDayStart: day, serviceDayEndExclusive: day + 2, timetableId: 1 }],
            timetableMappings: { 1: { stops: [
              { stationName: '北京南', departOffset: 68400 },
              { stationName: '南京南', arriveOffset: 86280, departOffset: 86700 },
              { stationName: '上海虹桥', arriveOffset: trackerArrival }
            ] } }
          } });
        }
        assert.equal(url.hostname, 'api.raillog.top');
        if (url.pathname.endsWith('/versions')) return Response.json(['2026.11.28', '2026.11.14', '2026.11.03']);
        assert.deepEqual([...url.searchParams], [['trainNumber', 'G1'], ['version', '2026.11.14']]);
        return Response.json({ version: '2026.11.14', train_codes: 'G1', stops: [
          { station_name: '北京南', start_time: '19:00', arrive_day_diff: 0, mileage: 0 },
          { station_name: '南京南', arrive_time: '23:58', start_time: '00:05', arrive_day_diff: 0, mileage: 927 },
          { station_name: '上海虹桥', arrive_time: '02:00', arrive_day_diff: 1, mileage: 1318 }
        ] });
      }
    })
  });
  try {
    assert.equal(fallback.hidden, false);
    assert.equal(railLog.disabled, false);
    assert.equal(tracker.disabled, false);
    assert.deepEqual(calls, []);
    const date = form.querySelector('[data-rail-query-date]');
    date.value = '2026-11-16';
    go.click();
    await new Promise(done => setImmediate(done));
    assert.equal(calls.filter(call => call === 'RailGo').length, 1);
    assert.ok(calls.includes('/api/train-timetables/versions'));
    assert.ok(calls.includes('/api/v2/timetable/train/G1/history'));
    const review = form.querySelector('[data-rail-review]');
    assert.equal(review.hidden, false);
    assert.equal(ticket.arrivalTime, '');
    assert.equal(ticket.railTrainsets, '');
    assert.equal(ticket.railMileage, '');
    assert.match(review.textContent, /RailGo · 2026-11-16/);
    assert.match(review.textContent, /Open CRH Tracker · 2026-11-16/);
    assert.match(review.textContent, /Open CRH Tracker · 2026-11-17/);
    assert.match(review.textContent, /上海局.*哈尔滨局/s);
    const status = form.querySelector('[data-rail-status]');
    const bureauNotice = /Open CRH Tracker 返回北京局，按齐齐哈尔客运段推断为哈尔滨局/;
    assert.match(status.textContent, bureauNotice);
    review.querySelector('[data-rail-review-cancel]').click();
    assert.equal(ticket.railTrainsets, '');
    assert.equal(tracker.disabled, false);

    go.click();
    await new Promise(done => setImmediate(done));
    const group = label => [...review.querySelectorAll('fieldset')].find(field => field.querySelector('legend').textContent === label);
    const arrival = group('到达日期与时间');
    assert.equal(arrival.querySelector('[value=keep]').checked, true);
    const selectOption = (field, text) => [...group(field).querySelectorAll('label')].find(label => label.textContent.includes(text)).querySelector('input').click();
    selectOption('到达日期与时间', '02:01');
    selectOption('担当路局', '哈尔滨局');
    selectOption('车型', 'CR400BF-S');
    selectOption('列车时刻表', 'RailGo');
    review.querySelector('[data-rail-review-apply]').click();
    const [saved] = readArchive(archive([ticket]));
    assert.equal(saved.railJourney.timetableReference, undefined);
    assert.equal(saved.railJourney.trainsets[0].id, 'CR400BF-A-5059');
    assert.equal(saved.railMileage, '391');
    assert.equal(saved.arrivalTime, '02:01');
    assert.equal(fieldSourceLabel(saved, 'railMileage'), 'RailLog · 2026-11-14');
    assert.equal(saved.railRunner, '齐齐哈尔客运段');
    assert.equal(saved.fieldSources.railRunner, 'open-crh-tracker');
    assert.equal(saved.fieldSources.departureTime, undefined);
    assert.equal(saved.fieldSources.railModel, 'railgo');
    assert.equal(saved.railBureau, '哈尔滨局');
    assert.equal(fieldSourceLabel(saved, 'railBureau'), 'Open CRH Tracker · 2026-11-17');
    assert.equal(saved.fieldSources.railTrainsets, 'open-crh-tracker');
    assert.equal(saved.fieldSources.arrivalTime, 'open-crh-tracker');
    assert.equal(saved.railFieldDates.arrivalTime, '2026-11-16');
    assert.match(form.querySelector('[data-rail-result]').textContent, /RailGo.*Open CRH Tracker/);
    assert.match(status.textContent, bureauNotice);
    assert.equal(fallback.hidden, false);
    assert.equal(railLog.disabled, false);
    assert.equal(tracker.disabled, false);
  } finally { cleanup(); dom.window.close(); }
});

test('rail lookup merges timetables with a small departure difference without changing the ticket time', async t => {
  const ticket = record({ departureTime: '06:32', fieldSources: { departureTime: 'manual' } });
  const dom = new JSDOM('<form>' + railEditor(ticket) + '<button type="submit">保存</button></form>');
  const form = dom.window.document.querySelector('form');
  const cleanup = bindRailLookup(form, {
    getRecord: () => ticket, canQuery: () => true,
    apply: (changes, source) => applyLookupValues(ticket, changes, true, source),
    lookup: async query => railDetails(payload(), query),
    lookupReference: async (provider, query, departureTime, options) => {
      if (provider !== 'raillog') throw new Error('暂无资料');
      return lookupRailTimetableReference(provider, query, departureTime, { ...options, async fetcher(address) {
        return new URL(address).pathname.endsWith('/versions') ? Response.json(['2026.11.14']) : Response.json({
          version: '2026.11.14', train_codes: 'G1', stops: [
            { station_name: '北京南', start_time: '06:31', arrive_day_diff: 0, mileage: 0 },
            { station_name: '南京南', arrive_time: '10:13', start_time: '10:15', arrive_day_diff: 0, mileage: 1023 },
            { station_name: '上海虹桥', arrive_time: '11:24', arrive_day_diff: 0, mileage: 1318 }
          ]
        });
      } });
    }
  });
  t.after(() => { cleanup(); dom.window.close(); });
  form.querySelector('[data-rail-lookup]').click();
  await new Promise(done => setImmediate(done));
  assert.equal(form.querySelector('[data-rail-review]').hidden, true);
  assert.equal(ticket.departureTime, '06:32');
  assert.equal(ticket.fieldSources.departureTime, 'manual');
  assert.equal(ticket.railJourney.stops[0].departureTime, '06:30');
  assert.equal(ticket.arrivalTime, '11:24');
  assert.equal(ticket.railMileage, '1318');
});

test('Open CRH Tracker uses the inferred first-station day and rejects conflicting timetables', async () => {
  const ticket = record({ origin: '南京南', departureTime: '00:05' }), query = railQuery(ticket);
  const boardingDay = Date.parse(query.boardingDate) / 86400000;
  const trainCode = { prefix: 'G', number: 1 };
  const stops = [
    { stationName: '北京南', departOffset: 68400, stationTrainCode: trainCode },
    { stationName: '南京南', arriveOffset: 86280, departOffset: 86700, stationTrainCode: trainCode },
    { stationName: '上海虹桥', arriveOffset: 93600, stationTrainCode: trainCode }
  ];
  const items = [{ serviceDayStart: boardingDay - 2, serviceDayEndExclusive: boardingDay, timetableId: 1 }];
  const timetableMappings = { 1: { stops } };
  const day = boardingDay - 1;
  const start = day * 86400 - 8 * 3600;
  const fetcher = async address => {
    const url = new URL(address);
    if (url.pathname === '/api/v2/history/train/G1') {
      assert.deepEqual([...url.searchParams], [['start', String(start)], ['end', String(start + 86399)]]);
      return Response.json({ ok: true, data: { trainCode, items: [{ serviceDay: day, timetableId: 1, emuId: 1, status: 1 }],
        emuCodeMappings: { 1: 'CR400BF-A-5059' } } });
    }
    return Response.json({ ok: true, data: { trainCode, items, timetableMappings } });
  };
  const lookup = time => lookupRailTimetableReference('open-crh-tracker', query, time, { fetcher });
  const result = await lookup('00:05');
  assert.equal(result.arrivalDate, '2026-11-17');
  assert.equal(result.railJourney.trainsets[0].id, 'CR400BF-A-5059');
  assert.equal(result.railModel, 'CR400BF-A');
  for (const time of ['00:03', '00:06', '00:07']) assert.equal((await lookup(time)).departureTime, '00:05');
  await assert.rejects(lookup('00:08'), /未查到与票面/);
  items.push({ ...items[0], timetableId: 2 });
  timetableMappings[2] = { stops: [...stops.slice(0, -1), { ...stops.at(-1), arriveOffset: 93660 }] };
  await assert.rejects(lookup('00:05'), /历史时刻表有冲突/);
});

test('Open CRH Tracker saves units only for the current matching service day and route', async () => {
  const midnightOffset = 8 * 3600, secondsPerDay = 86400;
  const day = Math.floor((Date.now() / 1000 + midnightOffset) / secondsPerDay);
  const date = new Date(day * secondsPerDay * 1000).toISOString().slice(0, 10);
  const midnight = day * secondsPerDay - midnightOffset;
  const ticket = record({ departureDate: date, departureTime: '06:30' });
  const query = railQuery(ticket), trainCode = { prefix: 'G', number: 1 };
  const historicalStops = [
    { stationName: '北京南', departOffset: 23400, stationTrainCode: trainCode },
    { stationName: '上海虹桥', arriveOffset: 41040, stationTrainCode: trainCode }
  ];
  const current = {
    serviceDay: day, trainCode, bureauCode: 'H', bureauName: '上海局集团',
    trainDepartment: '上海动车段', passengerDepartment: '上海客运段',
    stops: [
      { stationName: '北京南', departAt: midnight + 23400, stationTrainCode: trainCode },
      { stationName: '上海虹桥', arriveAt: midnight + 41040, stationTrainCode: trainCode }
    ]
  };
  const lookup = (row, withHistory = true) => lookupRailTimetableReference('open-crh-tracker', query, ticket.departureTime, {
    async fetcher(address) {
      const path = new URL(address).pathname;
      const data = path.endsWith('/current') ? row : path.includes('/timetable/') ? {
        trainCode, items: withHistory ? [{ serviceDayStart: day, serviceDayEndExclusive: day + 1, timetableId: 1 }] : [],
        timetableMappings: { 1: { stops: historicalStops } }
      } : { trainCode, items: [] };
      return Response.json({ ok: true, data });
    }
  });
  const fields = ['railBureau', 'railRunner', 'railCarOwner'];
  const result = await lookup(current);
  applyLookupValues(ticket, railCompletion(ticket, result), true, { kind: 'open-crh-tracker' });
  const [saved] = readArchive(archive([ticket]));
  assert.deepEqual(fields.map(key => saved[key]), ['上海局', '上海客运段', '上海动车段']);
  assert.deepEqual(fields.map(key => fieldSourceLabel(saved, key)), Array(3).fill('Open CRH Tracker'));
  const details = JSDOM.fragment(ticketDetailsMarkup(saved, {}, false));
  for (const field of fields) {
    assert.equal(details.querySelector(`[data-detail-field="${field}"] .field-source`).textContent, 'Open CRH Tracker');
  }
  assert.equal(fieldSourceLabel(saved, 'arrivalTime'), 'Open CRH Tracker');
  assert.equal((await lookup(current, false)).railCarOwner, '上海动车段');
  const manual = { ...ticket, railRunner: '手填客运段', lockedFields: ['railRunner'] };
  assert.equal(railCompletion(manual, result).railRunner, undefined);
  for (const row of [
    { ...current, serviceDay: day - 1 },
    { ...current, trainCode: { prefix: 'G', number: 2 } },
    { ...current, stops: [current.stops[0], { ...current.stops[1], arriveAt: midnight + 41100 }] },
    { ...current, stops: [current.stops[0], { ...current.stops[1], stationName: '上海' }] }
  ]) {
    const unmatched = await lookup(row);
    assert.ok(fields.every(key => unmatched[key] === undefined));
    assert.ok(fields.every(key => !Object.hasOwn(railCompletion(saved, unmatched), key)));
  }
});

test('historical Tracker tickets can use dated units from an identical timetable on the next service day', async () => {
  const ticket = record({ service: 'D8888', origin: '武威东', destination: '古浪北',
    departureDate: '2026-09-30', departureTime: '12:11' });
  const query = railQuery(ticket), trainCode = { prefix: 'D', number: 8888 };
  const ticketDay = Date.parse('2026-09-30') / 86400000;
  const currentDay = Date.parse('2026-11-26') / 86400000, midnight = currentDay * 86400 - 8 * 3600;
  const stops = [
    { stationName: '武威东', departOffset: 43860, stationTrainCode: trainCode },
    { stationName: '古浪北', arriveOffset: 45000, departOffset: 45120, stationTrainCode: trainCode },
    { stationName: '兰州西', arriveOffset: 50460, stationTrainCode: trainCode }
  ];
  const current = {
    trainCode, serviceDay: currentDay, bureauCode: 'J', bureauName: '兰州局集团',
    passengerDepartment: '银川客运段', trainDepartment: '兰州车辆段',
    stops: stops.map(({ stationName, stationTrainCode, arriveOffset, departOffset }) => ({
      stationName, stationTrainCode, arriveAt: midnight + arriveOffset, departAt: midnight + departOffset
    }))
  };
  const lookup = ({ end = currentDay + 1, row = current } = {}) =>
    lookupRailTimetableReference('open-crh-tracker', query, ticket.departureTime, { async fetcher(address) {
      const path = new URL(address).pathname;
      const data = path.endsWith('/current') ? row : path.includes('/timetable/') ? {
        trainCode, items: [{ serviceDayStart: ticketDay, serviceDayEndExclusive: end, timetableId: 3560 }],
        timetableMappings: { 3560: { stops } }
      } : { trainCode, items: [] };
      return Response.json({ ok: true, data });
    } });
  const fields = ['railBureau', 'railRunner', 'railCarOwner'];
  const result = await lookup();
  applyLookupValues(ticket, railCompletion(ticket, result), true, { kind: 'open-crh-tracker', dataDate: '2026-09-30',
    fieldDates: Object.fromEntries(fields.map(key => [key, '2026-11-26'])) });
  const [saved] = readArchive(archive([ticket]));
  assert.equal(saved.arrivalTime, '12:30');
  assert.equal(calendarDate(saved.railJourney.query.startDate), '2026-09-30');
  assert.equal(calendarDate(saved.railJourney.timetableReference.unitsDate), '2026-11-26');
  assert.deepEqual(fields.map(key => saved[key]), ['兰州局', '银川客运段', '兰州车辆段']);
  assert.deepEqual(fields.map(key => fieldSourceLabel(saved, key)), Array(3).fill('Open CRH Tracker · 2026-11-26'));
  assert.equal(fieldSourceLabel(saved, 'arrivalTime'), 'Open CRH Tracker · 2026-09-30');
  const nextServiceDay = await lookup({ end: currentDay });
  assert.deepEqual(fields.map(key => nextServiceDay[key]), ['兰州局', '银川客运段', '兰州车辆段']);
  assert.equal(calendarDate(nextServiceDay.railJourney.timetableReference.unitsDate), '2026-11-26');

  const railLog = { query, arrivalDate: result.arrivalDate, arrivalTime: result.arrivalTime,
    railJourney: { ...result.railJourney, timetableReference: { provider: 'raillog', snapshotDate: journeyDate('2026-09-29') } } };
  applyLookupValues(saved, railCompletion(saved, railLog), true, { kind: 'raillog' });
  assert.equal(fieldSourceLabel(readArchive(archive([saved]))[0], 'railRunner'), 'Open CRH Tracker · 2026-11-26');
  for (const input of [
    { end: currentDay - 1 },
    { end: currentDay, row: { ...current, stops: [...current.stops.slice(0, -1), { ...current.stops.at(-1), arriveAt: midnight + 50520 }] } }
  ]) {
    const historyOnly = await lookup(input);
    assert.equal(historyOnly.arrivalTime, '12:30');
    assert.ok(fields.every(key => !Object.hasOwn(historyOnly, key)));
    applyLookupValues(saved, railCompletion(saved, historyOnly), true, { kind: 'open-crh-tracker' });
    assert.equal(fieldSourceLabel(saved, 'railRunner'), 'Open CRH Tracker · 2026-11-26');
  }
});

test('a train that left before renumbering can be queried on its manually selected start date', async () => {
  const ticket = record({ service: 'T109', origin: '南京南', departureDate: '2026-11-25' });
  const oldRun = payload({ numberFull: ['T109'], rundays: ['20261124'], timetable: [
    { station: '北京南', day: 0, depart: '23:55' },
    { station: '南京南', day: 1, arrive: '00:00', depart: '00:00' },
    { station: '上海虹桥', day: 1, arrive: '05:00' },
  ] });
  const calls = [];
  const fetcher = async url => {
    calls.push(new URL(url).searchParams.get('date'));
    return Response.json(oldRun);
  };
  await assert.rejects(lookupRailDetails(railQuery(ticket), { enrich: false, fetcher }), /未确认查询日期开行/);
  assert.deepEqual(calls, ['20261125']);
  const result = await lookupRailDetails(railQuery(ticket, '2026-11-24'), { enrich: false, fetcher, allowReference: true });
  assert.deepEqual(calls, ['20261125', '20261124']);
  assert.equal(calendarDate(result.railJourney.query.startDate), '2026-11-24');
  assert.equal(result.railJourney.query.referenceFor, undefined);
  assert.equal(result.departureTime, '00:00');
});

test('an automatic RailGo miss leaves fields blank until the user selects an available query date', async () => {
  const ticket = record({ departureTime: '07:10', lockedFields: ['departureTime'] }), calls = [];
  const timetable = [
    {station:'北京南',day:0,depart:'23:50'},
    {station:'上海虹桥',day:1,arrive:'05:30'}
  ];
  const dom = new JSDOM('<form>' + railEditor(ticket) + '<input name="service"><button type="submit">保存</button></form>');
  const form = dom.window.document.querySelector('form');
  const cleanup = bindRailLookup(form, {
    getRecord: () => ticket, canQuery: () => true,
    scannedRailQR: structuredClone(ticket),
    apply: (changes, source) => applyLookupValues(ticket, changes, !!source, source),
    lookup: (query, options) => lookupRailDetails(query, { ...options, fetcher: async url => {
      const date = new URL(url).searchParams.get('date');
      calls.push(date);
      return Response.json(payload({ timetable, rundays: date === '20261117' ? ['20261118', '20261002', '20261131', '20261116'] : ['20261116'] }));
    } })
  });
  try {
    await new Promise(done => setImmediate(done));
    assert.deepEqual(calls, ['20261117']);
    const results = form.querySelector('[data-rail-result]');
    const diagnostics = form.querySelector('[data-rail-diagnostics]');
    assert.equal(results.hidden, true);
    assert.equal(results.contains(diagnostics), false);
    assert.equal(diagnostics.hidden, false);
    assert.equal(diagnostics.open, false);
    assert.match(diagnostics.textContent, /G1 · 查询日期 2026-11-17 · HTTP 200/);
    assert.ok(diagnostics.querySelector('pre').textContent.includes('rundays: ["20261118","20261002","20261131","20261116"]'));
    assert.equal(ticket.railModel, '');
    assert.equal(ticket.arrivalDayOffset, '');
    assert.equal(ticket.railJourney, '');
    const date = form.querySelector('[data-rail-query-date]');
    assert.equal(form.querySelector('[data-rail-retry-date]').textContent, '改查 2026-11-16');
    diagnostics.open = true;
    date.value = '2026-11-16';
    date.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(form.querySelector('[data-rail-retry-date]').hidden, true);
    assert.equal(diagnostics.hidden, false);
    assert.equal(diagnostics.open, true);
    assert.deepEqual(calls, ['20261117']);
    form.querySelector('[data-rail-lookup]').click();
    await new Promise(done => setImmediate(done));
    assert.deepEqual(calls, ['20261117', '20261116']);
    assert.equal(results.hidden, false);
    assert.ok(results.querySelector('.rail-stops'));
    assert.match(form.querySelector('[data-rail-status]').textContent, /RailLog.*测试未返回参考资料/);
    assert.match(diagnostics.textContent, /G1 · 查询日期 2026-11-16 · HTTP 200/);
    assert.ok(diagnostics.querySelector('pre').textContent.includes('rundays: ["20261116"]'));
    assert.equal(diagnostics.querySelectorAll('pre').length, 1);
    const reference = form.querySelector('[data-rail-reference]');
    assert.equal(reference.hidden, false);
    assert.match(reference.textContent, /非乘车当日 · 仅供参考.*参考开行日 2026-11-16.*乘车日 2026-11-17/);
    assert.equal(calendarDate(ticket.departureDate), '2026-11-17');
    assert.equal(ticket.departureTime, '07:10');
    assert.equal(ticket.arrivalTime, '05:30');
    assert.equal(ticket.arrivalDayOffset, 1);
    assert.equal(ticket.railModel, 'CR400BF-S');
    const backup = archive([ticket]);
    const [saved] = readArchive(backup);
    assert.doesNotMatch(JSON.stringify(backup), /rundays|20261131/);
    assert.equal(saved.fieldSources.railModel, 'railgo-reference');
    assert.equal(calendarDate(saved.railJourney.stops.at(-1).arrivalDate), '2026-11-17');
    assert.match(railLookupMarkup(saved), /非乘车当日 · 仅供参考/);
    const confirmed = railDetails(payload({ car: 'CR400AF' }), railQuery(saved));
    const conflicts = [];
    railCompletion(saved, confirmed, undefined, conflicts);
    assert.ok(conflicts.some(({ field }) => field === 'railJourney'));
    assert.ok(conflicts.some(({ field }) => field === 'railModel'));
    assert.equal(saved.fieldSources.railModel, 'railgo-reference');
    ticket.service = 'G2';
    form.elements.service.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(reference.hidden, true);
    assert.equal(diagnostics.hidden, true);
    assert.equal(results.hidden, true);
    assert.equal(ticket.railModel, '');
    assert.equal(ticket.arrivalDayOffset, '');
  } finally { cleanup(); dom.window.close(); }
});

test('an explicitly selected RailGo start date can fill reference data without a prompt to change the date', async t => {
  const ticket = record({ departureDate: '2025-09-30' }), calls = [];
  const dom = new JSDOM('<form>' + railEditor(ticket) + '</form>');
  const form = dom.window.document.querySelector('form');
  const cleanup = bindRailLookup(form, {
    getRecord: () => ticket, canQuery: () => true,
    apply: (changes, source) => applyLookupValues(ticket, changes, !!source, source),
    lookup: (query, options) => lookupRailDetails(query, { ...options, fetcher: async url => {
      calls.push(new URL(url).searchParams.get('date'));
      return Response.json(payload({ rundays: ['20251001', '20250930'] }));
    } })
  });
  t.after(() => { cleanup(); dom.window.close(); });

  const start = form.querySelector('[data-rail-query-date]');
  start.value = '2025-10-01';
  start.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  form.querySelector('[data-rail-lookup]').click();
  await new Promise(done => setImmediate(done));

  assert.deepEqual(calls, ['20251001']);
  assert.equal(start.value, '2025-10-01');
  assert.equal(calendarDate(ticket.departureDate), '2025-09-30');
  assert.equal(ticket.arrivalDayOffset, 0);
  assert.equal(ticket.fieldSources.railModel, 'railgo-reference');
  assert.match(form.querySelector('[data-rail-reference]').textContent, /仅供参考.*参考开行日 2025-10-01.*乘车日 2025-09-30/);
  assert.doesNotMatch(form.querySelector('[data-rail-status]').textContent, /后重查/);
});

test('rail lookup labels only a newly filled timetable or a reviewed change', async t => {
  const ticket = record();
  const dom = new JSDOM('<form>' + railEditor(ticket) + '</form>');
  const form = dom.window.document.querySelector('form');
  const status = form.querySelector('[data-rail-status]');
  const review = form.querySelector('[data-rail-review]');
  let lookupCount = 0;
  const cleanup = bindRailLookup(form, {
    getRecord: () => ticket, canQuery: () => true,
    apply: (changes, source) => applyLookupValues(ticket, changes, true, source),
    lookup: async query => {
      const response = payload();
      if (++lookupCount === 3) response.data.timetable[1].depart = '10:17';
      return railDetails(response, query, `2026-11-17T00:00:0${lookupCount}.000Z`);
    }
  });
  t.after(() => { cleanup(); dom.window.close(); });
  const query = async () => {
    form.querySelector('[data-rail-lookup]').click();
    await new Promise(done => setImmediate(done));
  };
  await query();
  assert.match(status.textContent, /已补全或更新.*列车时刻表/);

  await query();
  assert.equal(review.hidden, true);
  assert.doesNotMatch(status.textContent, /已补全或更新/);
  assert.equal(ticket.railJourney.queriedAt, '2026-11-17T00:00:02.000Z');

  await query();
  assert.equal(review.hidden, false);
  const timetable = [...review.querySelectorAll('fieldset')]
    .find(group => group.querySelector('legend').textContent === '列车时刻表');
  assert.ok(timetable);
  timetable.querySelector('[value=use]').click();
  review.querySelector('[data-rail-review-apply]').click();
  assert.match(status.textContent, /已补全或更新.*列车时刻表/);
  assert.equal(ticket.railJourney.stops[1].departureTime, '10:17');
});

test('RailGo diagnostics remain available when a response is rejected and reset on the next lookup', async t => {
  const ticket = record({ origin: '深圳北' });
  const dom = new JSDOM('<form>' + railEditor(ticket) + '</form>');
  const form = dom.window.document.querySelector('form');
  let fetchCount = 0;
  const cleanup = bindRailLookup(form, {
    getRecord: () => ticket, canQuery: () => true, apply: () => assert.fail('Rejected data must stay out of the ticket'),
    lookup: (query, options) => lookupRailDetails(query, { ...options, enrich: false, fetcher: async () => {
      if (++fetchCount === 2) return new Response(null, { status: 429 });
      if (fetchCount === 3) return Response.json({ success: false, msg: "Train data doesn't exist" }, { status: 400 });
      return Response.json({ ...payload(), msg: '<b>example</b>' });
    } })
  });
  t.after(() => { cleanup(); dom.window.close(); });

  const button = form.querySelector('[data-rail-lookup]');
  const result = form.querySelector('[data-rail-result]');
  const diagnostics = form.querySelector('[data-rail-diagnostics]');
  const status = form.querySelector('[data-rail-status]');
  assert.equal(result.hidden, true);
  assert.equal(diagnostics.hidden, true);
  button.click();
  await new Promise(done => setImmediate(done));
  assert.match(status.textContent, /缺少「深圳北」/);
  assert.equal(result.hidden, true);
  assert.equal(diagnostics.hidden, false);
  const raw = diagnostics.querySelector('pre');
  assert.match(raw.textContent, /numberFull: \["G1"\]/);
  assert.ok(raw.textContent.includes('timetable[].station: ["北京南","南京南","上海虹桥"]'));
  assert.ok(raw.textContent.includes('msg: "<b>example</b>"'));
  assert.equal(raw.querySelector('b'), null);

  button.click();
  await new Promise(done => setImmediate(done));
  assert.match(status.textContent, /请求较频繁/);
  assert.equal(result.hidden, true);
  assert.equal(diagnostics.hidden, false);
  assert.match(diagnostics.textContent, /HTTP 429/);
  assert.equal(diagnostics.querySelector('pre'), null);
  button.click();
  await new Promise(done => setImmediate(done));
  assert.match(status.textContent, /未查到该日期的列车资料/);
  assert.match(diagnostics.textContent, /HTTP 400/);
  assert.match(diagnostics.querySelector('pre').textContent, /Train data doesn't exist/);
  diagnostics.open = true;
  cleanup();
  assert.equal(diagnostics.hidden, true);
  assert.equal(diagnostics.open, false);
  assert.equal(diagnostics.querySelector('[data-rail-responses]').textContent, '');
});

test('rail metadata persists through backups, is absent from printed tickets, and aggregates only included rail journeys', () => {
  const ticket=record({railBureau:'中国铁路上海局集团有限公司',railModel:'ｃｒ４００ｂｆ－ｓ'});
  assert.equal(ticket.railBureau,'上海局');assert.equal(ticket.railModel,'CR400BF-S');
  assert.equal(readArchive(archive([ticket]))[0].railModel,ticket.railModel);
  assert.equal(ticketSVG(ticket),ticketSVG({...ticket,railBureau:'',railModel:''}));
  const rows=[ticket,record({railBureau:'上局',railModel:'cr400bf-s'}),record({railBureau:'京局',railModel:'CR400AF'}),record({railBureau:'未来局',departureDate:'2027-01-01'}),record({railBureau:'退票局',template:'rail-refund-receipt'}),record({railBureau:'删除局',deleted:true}),createRecord({type:'flight',template:'air-boarding-pass',departureDate:'2026-11-17',railBureau:'飞机局',railModel:'AIR'})];
  const data=journeyStatistics(rows,{dateTo:'2026-11-17'});
  assert.deepEqual(data.railBureaus,[{name:'上海局',count:2},{name:'北京局',count:1}]);
  assert.deepEqual(data.railModels,[{name:'CR400BF-S',count:2},{name:'CR400AF',count:1}]);
  const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root'),cleanup=mountStatistics(root,rows,{options:{dateTo:'2026-11-17'}});
  assert.match(root.querySelector('[data-stat-ranking="rail-bureaus"]').textContent,/上海局2 次/);
  assert.match(root.querySelector('[data-stat-ranking="rail-models"]').textContent,/CR400BF-S2 次/);
  assert.doesNotMatch(root.textContent,/查看图表数据/);cleanup();dom.window.close();
});

test('rail lookup refreshes on an explicit click, blocks duplicate requests while busy and refuses stale or unavailable editor results', async () => {
  for (const invalidation of ['', 'changed', 'closed', 'saving', 'offline']) {
    const dom=new JSDOM(`<form>${railEditor(record())}<button type="submit">保存</button></form>`),form=dom.window.document.querySelector('form');
    let ticket=record(),count=0,resolve,allowed=true,signal;
    const apply=changes=>Object.assign(ticket,changes);
    const cleanup = bindRailLookup(form, { getRecord: () => ticket, canQuery: () => allowed, apply, lookup: (query, options) => {
      count++;
      signal = options.signal;
      options.onTimetableResponse({ trainNum: query.trainNum, date: query.date, httpStatus: 200, payload: payload() });
      return new Promise(done => resolve = () => done(railDetails(payload(), query)));
    } });
    const diagnostics = form.querySelector('[data-rail-diagnostics]');
    form.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(count,0);
    form.querySelector('[data-rail-lookup]').click();assert.equal(count,1);
    assert.equal(diagnostics.hidden, true);
    form.querySelector('[data-rail-lookup]').click();assert.equal(count,1);
    if(invalidation==='changed')ticket.service='G2';
    if(invalidation==='closed')cleanup();
    if(invalidation==='saving')form.querySelector('[type="submit"]').disabled=true;
    if(invalidation==='offline')allowed=false;
    resolve();await new Promise(done=>setTimeout(done,0));
    assert.equal(ticket.railModel,invalidation?'':'CR400BF-S');
    assert.equal(diagnostics.hidden, ['closed', 'changed'].includes(invalidation));
    if(!invalidation){form.querySelector('[data-rail-lookup]').click();assert.equal(count,2);resolve();await new Promise(done=>setTimeout(done,0));}
    if(invalidation==='closed')assert.equal(signal.aborted,true);
    cleanup();dom.window.close();
  }
});

test('a matching photo with a departure time or a complete QR trip triggers one automatic RailGo lookup', async () => {
  for (const scenario of ['valid', 'noTime', 'noDate', 'noTrain', 'noOrigin', 'noDestination', 'edited', 'slightlyEarlier', 'slightlyLater', 'conflict', 'manual', 'qrNoTime', 'qrNoDestination']) {
    const ticket = record({ departureTime: '06:30' });
    const scannedRail = scenario === 'manual' ? undefined : structuredClone(ticket);
    const missing = { noTime:'departureTime', noDate:'departureDate', noTrain:'service', noOrigin:'origin', noDestination:'destination', qrNoTime:'departureTime', qrNoDestination:'destination' }[scenario];
    if (missing) scannedRail[missing] = '';
    if (scenario === 'edited') ticket.departureTime = '06:31';
    if (scenario === 'qrNoTime') ticket.departureTime = '';
    const dom = new JSDOM('<form>' + railEditor(ticket) + '<button type="submit">保存</button></form>');
    const form = dom.window.document.querySelector('form');
    let count = 0;
    const dispose = bindRailLookup(form, {
      getRecord: () => ticket, canQuery: () => true,
      ...(scenario.startsWith('qr') ? { scannedRailQR: scannedRail } : { scannedRail }),
      apply: changes => Object.assign(ticket, changes),
      lookup: async query => {
        count++;
        return railDetails(payload({ timetable: [
          { station:'北京南', day:0, arrive:'', depart:({ slightlyEarlier: '06:28', slightlyLater: '06:31', conflict: '06:33' })[scenario] || '06:30' },
          { station:'上海虹桥', day:0, arrive:'11:24', depart:'' }
        ] }), query);
      }
    });
    form.dispatchEvent(new dom.window.Event('input', { bubbles:true }));
    await new Promise(done => setImmediate(done));
    const applied = ['valid', 'slightlyEarlier', 'slightlyLater', 'qrNoTime'].includes(scenario);
    assert.equal(count, applied || scenario === 'conflict' ? 1 : 0, scenario);
    assert.equal(ticket.railModel, applied ? 'CR400BF-S' : '', scenario);
    if (applied) assert.equal(ticket.departureTime, '06:30', scenario);
    if (scenario === 'conflict') assert.match(form.querySelector('[data-rail-status]').textContent, /发车时间与票面不同/);
    dispose();
    dom.window.close();
  }
});
