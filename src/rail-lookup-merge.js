import { sameDate } from './journey-date.js';
import { hasFieldValue, railTimetableSource, RAILGO_REFERENCE_SOURCE } from './field-sources.js';
import { railCompletion, railLookupDataDate, sameRailValue, sameSegmentTimetable } from './rail-lookup-model.js';
import { railRouteNeedsSave } from './rail-route-snapshot.js';
import { normalizeRailTrainsets, railJourneyMatches, sameRailStopTimes, RAIL_TIMETABLE_REFERENCES } from './rail-journey.js';
import { RAIL_UNIT_FIELDS } from './rail-details.js';
import { ticketFieldLocked } from './barcode-fields.js';

export const railSourceName = kind => RAIL_TIMETABLE_REFERENCES[kind]?.name ||
  (kind === RAILGO_REFERENCE_SOURCE ? 'RailGo 参考' : 'RailGo');

const arrivalFields = ['arrivalDayOffset', 'arrivalTime'];
const fieldsFor = field => field === 'arrivalTime' ? arrivalFields : [field];

function sameChoice(field, first, second, departureTime) {
  if (field === 'railJourney') return sameSegmentTimetable(first.railJourney, second.railJourney, departureTime);
  return fieldsFor(field).every(key => sameRailValue(key, first[key], second[key]));
}

function proposedFields(record, { result, startDate, kind }) {
  if (kind === RAILGO_REFERENCE_SOURCE) return Object.fromEntries(RAIL_UNIT_FIELDS
    .filter(field => !ticketFieldLocked(record, field) && hasFieldValue(result[field])).map(field => [field, result[field]]));
  if (!result.railJourney) {
    return railRouteNeedsSave(record, result.railRoute) ? { railRoute: result.railRoute } : {};
  }
  const conflicts = [];
  const proposed = railCompletion(record, result, startDate, conflicts);
  for (const { field, proposed: value, companion } of conflicts) Object.assign(proposed, { [field]: value }, companion);
  return proposed;
}

export function mergeRailLookups(record, results) {
  const journeys = results.map(({ result }) => result.railJourney);
  const references = [record.railJourney, ...journeys]
    .filter(journey => journey?.timetableReference && railJourneyMatches(record, journey));
  const datasets = [...results];
  for (const { result: { undatedUnits } } of results) {
    if (undatedUnits && references.some(journey => sameRailStopTimes(journey, undatedUnits.railJourney))) {
      datasets.push({ kind: RAILGO_REFERENCE_SOURCE, result: undatedUnits.units });
    }
  }
  const proposals = new Map();
  // When values agree, keep the provenance of the first source in this order.
  const ordered = datasets.toSorted((a, b) =>
    Number(Boolean(a.result.railJourney?.query.referenceFor)) - Number(Boolean(b.result.railJourney?.query.referenceFor)));
  for (const dataset of ordered) {
    const proposed = proposedFields(record, dataset);
    for (const [key, value] of Object.entries(proposed)) {
      if (!hasFieldValue(value)) continue;
      const field = arrivalFields.includes(key) ? 'arrivalTime' : key;
      const choices = proposals.get(field) || [];
      if (choices.at(-1)?.dataset === dataset) choices.at(-1).values[key] = value;
      else choices.push({ dataset, values: { [key]: value } });
      proposals.set(field, choices);
    }
  }
  const accepted = [], conflicts = [];
  for (const [field, choices] of proposals) {
    const current = Object.fromEntries(fieldsFor(field).map(key => [key, record[key]]));
    const populated = Object.values(current).some(hasFieldValue);
    const distinct = [];
    for (const choice of choices) {
      const values = { ...current, ...choice.values };
      const existing = distinct.find(other => sameChoice(field, other.display, values, record.departureTime));
      if (existing) existing.datasets.push(choice.dataset);
      else distinct.push({ ...choice, display: values, datasets: [choice.dataset] });
    }
    const alternatives = populated && field !== 'railRoute'
      ? distinct.filter(choice => !sameChoice(field, current, choice.display, record.departureTime))
      : distinct;
    if (!alternatives.length) {
      // Same-source timetable refresh can still add the latest coach or trainset details.
      if (field === 'railJourney' && distinct.length) accepted.push(distinct[0]);
      continue;
    }
    const fillsMissing = alternatives.length === 1 &&
      Object.keys(alternatives[0].values).every(key => !hasFieldValue(record[key]));
    if (field === 'railRoute' || fillsMissing) accepted.push(alternatives[0]);
    else conflicts.push({ field, current, choices: alternatives, populated });
  }
  return { datasets, accepted, conflicts };
}

export function railLookupChanges(record, datasets, choices) {
  const grouped = new Map();
  for (const { dataset, values } of choices) grouped.set(dataset, { ...grouped.get(dataset), ...values });
  const saved = railJourneyMatches(record) ? record.railJourney : null;
  const timetableChoice = choices.find(choice => choice.values.railJourney);
  const stockChoice = choices.find(choice => choice.values.railTrainsets);
  const mileageChoice = choices.find(choice => choice.values.railMileage);
  const timetable = timetableChoice?.values.railJourney || saved;
  if (!timetable) return { grouped, timetableChanged: false };

  const timetableChanged = timetableChoice && (!saved || !sameSegmentTimetable(saved, timetable, record.departureTime));
  let journey = timetable;
  if (timetableChoice || stockChoice) {
    const matchingDate = candidate => candidate && sameDate(candidate.query.startDate, timetable.query.startDate);
    const candidates = [saved, ...datasets.map(({ result }) => result.railJourney)].filter(matchingDate);
    const stock = stockChoice?.dataset.result.railJourney;
    const selectedIds = stockChoice?.values.railTrainsets || normalizeRailTrainsets(record.railTrainsets);
    const selectedStock = [stock, ...candidates].find(candidate => matchingDate(candidate) &&
      candidate.trainsets.map(stock => stock.id).join(' / ') === selectedIds);
    const coaches = timetable.coaches || candidates.find(candidate => candidate.coaches)?.coaches;
    const trainsets = selectedStock?.trainsets || [];
    if (timetableChoice || trainsets !== timetable.trainsets || coaches !== timetable.coaches) {
      journey = { ...timetable, trainsets, coupling: selectedStock?.coupling || false, coaches: coaches || '' };
    }
  }

  const mileage = mileageChoice?.values.railMileage || record.railMileage;
  let distanceSource;
  if (mileage && (mileageChoice || !timetable.distanceQueriedAt)) {
    const distanceCandidates = mileageChoice ? [mileageChoice.dataset] : datasets;
    distanceSource = distanceCandidates.find(({ result }) => {
      const distance = result.railJourney;
      return distance?.distanceQueriedAt && sameRailValue('railMileage', mileage, result.railMileage) &&
        sameRailStopTimes(timetable, distance) && (!timetable.distanceQueriedAt ||
          timetable.stops.some((stop, index) => stop.distanceKm !== distance.stops[index].distanceKm));
    });
    if (distanceSource) {
      const distance = distanceSource.result.railJourney;
      journey = { ...journey, distanceQueriedAt: distance.distanceQueriedAt,
        stops: timetable.stops.map((stop, index) => ({ ...stop, distanceKm: distance.stops[index].distanceKm })) };
    }
  }
  if (journey !== timetable) {
    const owner = timetableChoice?.dataset || stockChoice?.dataset || distanceSource;
    grouped.set(owner, { ...grouped.get(owner), railJourney: journey });
  }
  return { grouped, timetableChanged, distanceSource };
}

export function railLookupSource(dataset, field) {
  const { result } = dataset;
  const journey = result.railJourney;
  const kind = journey ? railTimetableSource(journey) : dataset.kind || 'rail-lookup';
  const date = journey ? railLookupDataDate(journey, field) : '';
  const name = dataset.kind === RAILGO_REFERENCE_SOURCE ? 'RailGo 参考（开行日未确认）' : railSourceName(kind);
  return { kind, date, name };
}
