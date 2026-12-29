import { gunzipSync, strFromU8 } from 'fflate';
import { AIRPORT_POINTS } from './data/airport-points.js';
import { CITY_POINTS } from './data/map-reference.js';
import { groupFlightTickets } from './flight-ticket-shared.js';
import { calendarDate, todayDate } from './journey-date.js';
import { flightsInDepartureOrder } from './journey-duration.js';
import { resolveCity } from './locations.js';
import { resolvePlace } from './places.js';
import { isJourneyRecord } from './record-kind.js';
import { railJourneyMatches, railJourneyRange } from './rail-journey.js';
import { railWgs84Point } from './rail-projection.js';
import { railRouteMatches } from './rail-route-snapshot.js';
import { isKtxTicket } from './rail-template.js';

let loading;
export function loadPlaceRegions() {
  loading ??= fetch('./place-footprints/regions.json.gz').then(async response => {
    if (!response.ok) throw new Error('行政区地图加载失败');
    const { province, city, taiwan } = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await response.arrayBuffer()))));
    return { province, city: [...taiwan, ...city] };
  }).catch(error => { loading = undefined; throw error; });
  return loading;
}

const boundsOf = points => points.reduce(([west, south, east, north], [x, y]) =>
  [Math.min(west, x), Math.min(south, y), Math.max(east, x), Math.max(north, y)], [Infinity, Infinity, -Infinity, -Infinity]);
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

function insideRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i];
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
  }
  return inside;
}

const contains = (point, [outer, ...holes]) => insideRing(point, outer) && !holes.some(ring => insideRing(point, ring));
const side = ([ax, ay], [bx, by], [x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);

function crosses(from, to, rings) {
  if (contains(from, rings) || contains(to, rings)) return true;
  // Count crossings of the border without counting a tangent touch as a visit.
  return rings.some(ring => ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return side(from, to, a) * side(from, to, b) < 0 && side(a, b, from) * side(a, b, to) < 0;
  }));
}

export function indexPlaceRegions(regions, cityRegions = regions) {
  const grid = new Map();
  const regionIds = new Set(regions.map(([id]) => id));
  const cityKey = name => name?.replace(/(?:特别行政区|省|市|县)$/, '');
  const names = new Map(), aliases = new Map();
  for (const [id, name] of [...regions, ...cityRegions]) {
    const key = cityKey(name), parent = id.startsWith('tw:') ? '710000' : id.slice(0, 2) + '0000';
    const region = regionIds.has(id) ? id : parent;
    if (!regionIds.has(region)) continue;
    names.set(name, region);
    if (!aliases.has(key)) aliases.set(key, region);
    else if (aliases.get(key) !== region) aliases.set(key, undefined);
  }
  function* keys([west, south, east, north]) {
    for (let y = Math.floor(south); y <= north; y++) {
      for (let x = Math.floor(west); x <= east; x++) yield x + ',' + y;
    }
  }
  for (const [id, , polygons] of regions) for (const rings of polygons) {
    const bounds = boundsOf(rings[0]), polygon = { id, bounds, rings };
    for (const key of keys(bounds)) {
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(polygon);
    }
  }
  function at(point) {
    if (!point) return;
    const [x, y] = point;
    const candidates = grid.get(Math.floor(x) + ',' + Math.floor(y)) || [];
    return candidates.find(({ bounds, rings }) => overlaps(bounds, [x, y, x, y]) && contains(point, rings))?.id;
  }
  function addLine(line, visited, passed) {
    for (let i = 1; i < line.length; i++) {
      const from = line[i - 1], to = line[i];
      if (Math.abs(from[0] - to[0]) > 180) continue;
      const bounds = boundsOf([from, to]);
      for (const key of keys(bounds)) for (const polygon of grid.get(key) || []) {
        if (!visited.has(polygon.id) && !passed.has(polygon.id) &&
            overlaps(polygon.bounds, bounds) && crosses(from, to, polygon.rings)) passed.add(polygon.id);
      }
    }
  }
  return { at, named: name => names.get(name) || aliases.get(cityKey(name)), addLine };
}

export function placeFootprintJourneys(records, today = todayDate()) {
  return records.filter(record => isJourneyRecord(record) && calendarDate(record.departureDate) <= today);
}

function sameFlightPlace(a, b) {
  return a.code && b.code && (a.code === b.code || (a.city && a.city === b.city && a.country === b.country));
}

function connectsFlights(inbound, outbound) {
  return sameFlightPlace(inbound.destination, outbound.origin) && !sameFlightPlace(inbound.origin, outbound.destination);
}

function flightTransferEndpoints(records) {
  const transfers = { origin: new Set(), destination: new Set() };
  const { numbered } = groupFlightTickets(records);
  const mark = (inbound, outbound) => {
    transfers.destination.add(inbound.record);
    transfers.origin.add(outbound.record);
  };
  for (const group of numbered.values()) {
    if (group.length < 2) continue;
    const legs = flightsInDepartureOrder(group).map(record => ({
      record, date: calendarDate(record.departureDate), origin: resolvePlace(record, 'origin'),
      destination: resolvePlace(record, 'destination')
    }));
    for (let i = 1; i < legs.length; i++) {
      if (connectsFlights(legs[i - 1], legs[i])) mark(legs[i - 1], legs[i]);
    }
    // A missing departure time can leave same-day flights in either order.
    for (const inbound of legs) {
      if (inbound.date.length !== 10 || transfers.destination.has(inbound.record)) continue;
      const onward = legs.filter(outbound => outbound !== inbound && outbound.date === inbound.date &&
        (!inbound.record.departureTime || !outbound.record.departureTime) &&
        !transfers.origin.has(outbound.record) && connectsFlights(inbound, outbound));
      if (onward.length === 1) mark(inbound, onward[0]);
    }
  }
  return transfers;
}

export function collectPlaceFootprints(records, regions, includeTransit, today = todayDate(), year = 'all') {
  const visited = new Set(), passed = new Set(), ticketsByRegion = new Map();
  const journeys = placeFootprintJourneys(records, today);
  const transfers = flightTransferEndpoints(journeys);
  const add = (set, point, city) => {
    const id = regions.named(city) || regions.at(point);
    if (id) set.add(id);
  };
  const territory = { HK: '香港', MO: '澳门', TW: '台湾' };
  const addAirport = (set, place) => {
    if (place.country === 'CN' || Object.hasOwn(territory, place.country)) {
      add(set, AIRPORT_POINTS[place.code], place.city || territory[place.country]);
    }
  };
  for (const record of journeys) {
    if (year !== 'all' && !calendarDate(record.departureDate).startsWith(year)) continue;
    const endpoints = new Set(), transit = new Set();
    if (record.type === 'flight') {
      for (const side of ['origin', 'destination']) {
        const transfer = transfers[side].has(record);
        if (!transfer || includeTransit) addAirport(transfer ? transit : endpoints, resolvePlace(record, side));
      }
      if (includeTransit) {
        if (record.flightStop) addAirport(transit, resolvePlace({ type: 'flight', origin: record.flightStop.airport }, 'origin'));
        for (const line of record.flightTrack?.segments || []) regions.addLine(line, endpoints, transit);
      }
    } else if (!isKtxTicket(record)) {
      const route = railRouteMatches(record) ? record.railRoute : null;
      for (const side of ['origin', 'destination']) {
        const { city } = resolveCity(record, side);
        const coordinates = (side === 'origin' ? route?.stops[0] : route?.stops.at(-1))?.coordinates;
        add(endpoints, coordinates ? railWgs84Point(coordinates) : CITY_POINTS[city], city);
      }
      if (includeTransit) {
        for (const line of route?.segments || []) regions.addLine(line.map(railWgs84Point), endpoints, transit);
        if (railJourneyMatches(record)) {
          for (const { station } of railJourneyRange(record.railJourney).stops.slice(1, -1)) {
            const { city } = resolveCity({ type: 'rail', origin: station }, 'origin');
            add(transit, CITY_POINTS[city], city);
          }
        }
      }
    }
    for (const id of endpoints) visited.add(id);
    for (const id of transit) passed.add(id);
    for (const id of new Set([...endpoints, ...transit])) {
      if (!ticketsByRegion.has(id)) ticketsByRegion.set(id, []);
      ticketsByRegion.get(id).push(record);
    }
  }
  for (const id of visited) passed.delete(id);
  return { visited, passed, ticketsByRegion };
}
