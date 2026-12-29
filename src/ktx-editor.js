import { escape as e } from './html.js';
import { markFieldSources } from './field-sources.js';
import { buildKtxRoute, ktxMileage, ktxRange, ktxService, ktxTimetable, KTX_MODEL } from './ktx-rail.js';

export const ktxEditorMarkup = `<div class="full-field" data-ktx-stops></div>
  <button class="button secondary small" type="button" data-ktx-restore-route hidden>生成线路图</button>`;

export function bindKtxEditor(form, draft, { automatic, onRouteChange }) {
  const area = form.querySelector('[data-ktx-stops]');
  const restore = form.querySelector('[data-ktx-restore-route]');
  let stationKey, routeKey;
  let stops = new Map((draft.railJourney?.stops?.slice(1, -1) || []).map(stop =>
    [stop.station, { arrival: stop.arrivalTime, departure: stop.departureTime }]));

  function readStops() {
    return new Map([...area.querySelectorAll('[data-ktx-stop]')].flatMap(row => {
      const arrival = row.querySelector('[data-ktx-arrival]').value;
      const departure = row.querySelector('[data-ktx-departure]').value;
      return row.querySelector('[type=checkbox]').checked || arrival || departure
        ? [[row.dataset.ktxStop, { arrival, departure }]] : [];
    }));
  }

  function refresh(generate = false) {
    const range = ktxRange(draft);
    const stations = range ? range.from.name + '/' + range.to.name : '';
    if (stationKey !== stations) {
      if (stationKey !== undefined) stops = readStops();
      stationKey = stations;
      const open = area.querySelector('details')?.open;
      area.innerHTML = range?.between.length ? `<details class="editor-extra"${open || stops.size ? ' open' : ''}>
        <summary>经停站（选填）</summary><div class="form-grid">${range.between.map(({ name }) => {
          const stop = stops.get(name);
          return `<div class="full-field ktx-stop-row" data-ktx-stop="${e(name)}">
            <label class="checkbox-row"><input type="checkbox"${stop ? ' checked' : ''} />${e(name)}</label>
            <label class="field"><span>到达</span><input type="time" data-ktx-arrival aria-label="${e(name)}到达时间" value="${e(stop?.arrival)}" /></label>
            <label class="field"><span>出发</span><input type="time" data-ktx-departure aria-label="${e(name)}出发时间" value="${e(stop?.departure)}" /></label>
          </div>`;
        }).join('')}</div></details>` : '';
    }
    stops = readStops();
    const key = range && ktxService(draft.service) ? stations + '/' + ktxService(draft.service) : '';
    const changed = routeKey !== undefined && key !== routeKey;
    routeKey = key;
    if (changed || !key) draft.railRoute = '';
    if (key && (generate || changed || (draft.railRoute && draft.railRoute.stops.slice(1, -1).map(stop => stop.name).join('/') !== [...stops.keys()].join('/')))) {
      draft.railRoute = buildKtxRoute(draft, range, stops);
    }
    draft.railModel = KTX_MODEL;
    draft.railMileage = range ? ktxMileage(range) : '';
    form.elements.railMileage.value = draft.railMileage;
    markFieldSources(draft, ['railModel'], 'default');
    markFieldSources(draft, ['railRoute', 'railMileage'], 'generated');
    restore.hidden = !key || Boolean(draft.railRoute);
  }

  restore.addEventListener('click', () => { refresh(true); onRouteChange(); });
  refresh(automatic);
  return {
    refresh,
    commit() {
      const range = ktxRange(draft);
      draft.railJourney = range ? ktxTimetable(draft, range, readStops()) : '';
      if (draft.railJourney) markFieldSources(draft, ['railJourney'], 'manual');
      else delete draft.fieldSources.railJourney;
    }
  };
}
