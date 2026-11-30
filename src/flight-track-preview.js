import { flightTrackRequest } from './flight-track.js';
import { bindRoutePreview, loadRouteMap, routePreviewMarkup } from './route-preview.js';

const config = {
  key: 'flight-track', label: '航迹', title: '飞行航迹', mapClass: 'rail-route flight-track',
  lookup: '[data-flight-lookup]',
  load: () => import('./flight-track-ui.js').then(({ mountFlightTrack }) => mountFlightTrack),
  routeFor(record) {
    if (!record.flightTrack) return;
    try {
      if (record.flightTrack.flightStr === flightTrackRequest(record)) return record.flightTrack;
    } catch { /* An incomplete flight has no matching track to preview. */ }
  },
  variantFor: record => record.flightStop?.airport
};

export const flightTrackEditorMarkup = () => routePreviewMarkup(config);
export const loadFlightTrackMap = (container, record) => loadRouteMap(container, record, config);
export const bindFlightTrackPreview = (form, getRecord, removeTrack) => bindRoutePreview(form, config, getRecord, removeTrack);
