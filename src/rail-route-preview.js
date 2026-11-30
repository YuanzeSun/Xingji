import { railRouteMatches } from './rail-route-snapshot.js';
import { bindRoutePreview, loadRouteMap, routePreviewMarkup } from './route-preview.js';

const config = {
  key: 'rail-route', label: '线路图', title: '铁路线路', lookup: '[data-rail-lookup]',
  load: () => import('./rail-route-map.js').then(({ mountRailRoute }) => mountRailRoute),
  routeFor: record => railRouteMatches(record) ? record.railRoute : undefined,
  variantFor: ({ departureDate, departureTime, arrivalDayOffset, arrivalTime }) =>
    JSON.stringify([departureDate, departureTime, arrivalDayOffset, arrivalTime])
};

export const railRouteEditorMarkup = () => routePreviewMarkup(config);
export const loadRailRouteMap = (container, record) => config.routeFor(record) ? loadRouteMap(container, record, config) : undefined;
export const bindRailRoutePreview = (form, getRecord, removeRoute) => bindRoutePreview(form, config, getRecord, removeRoute);
