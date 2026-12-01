import { flightTrackRequest } from './flight-track.js';
import { railRouteMatches } from './rail-route-snapshot.js';

const previews = {
  flight: {
    key: 'flight-track', label: '航迹', title: '飞行航迹', mapClass: 'rail-route flight-track',
    load: () => import('./flight-track-ui.js').then(({ mountFlightTrack }) => mountFlightTrack),
    routeFor(record) {
      if (!record.flightTrack) return;
      try {
        if (record.flightTrack.flightStr === flightTrackRequest(record)) return record.flightTrack;
      } catch { /* An incomplete flight has no matching track to preview. */ }
    },
    variantFor: record => record.flightStop?.airport
  },
  rail: {
    key: 'rail-route', label: '线路图', title: '铁路线路', mapClass: 'rail-route',
    load: () => import('./rail-route-map.js').then(({ mountRailRoute }) => mountRailRoute),
    routeFor: record => railRouteMatches(record) ? record.railRoute : undefined,
    variantFor: ({ departureDate, departureTime, arrivalDayOffset, arrivalTime }) =>
      JSON.stringify([departureDate, departureTime, arrivalDayOffset, arrivalTime])
  }
};

export function routePreviewMarkup(type) {
  const { key, label, title, mapClass } = previews[type];
  const toggle = type === 'flight' ? `<button class="button secondary small" type="button" data-preview-${key} aria-expanded="false" aria-controls="${key}-preview">预览${label}</button>` : '';
  return `<section class="full-field route-preview-editor" data-${key}-editor aria-label="${title}" hidden>
    <div class="button-row">${toggle}
      <button class="button secondary small route-preview-remove" type="button" data-remove-${key}>删除${label}</button>
    </div>
    <div id="${key}-preview" class="${mapClass}" hidden></div>
  </section>`;
}

export function loadRouteMap(container, record, options) {
  if (record.type === 'rail' && !railRouteMatches(record)) return;
  const { load, label } = previews[record.type];
  let disposed = false, unmount;
  load().then(mount => {
    if (!disposed && container.isConnected) unmount = mount(container, record, options);
  }).catch(() => {
    if (!disposed && container.isConnected) container.textContent = `${label}未能加载，请刷新后再试。`;
  });
  return () => { disposed = true; unmount?.(); };
}

export function bindRoutePreview(form, type, getRecord, removeRoute) {
  const { key, label, routeFor, variantFor } = previews[type];
  const section = form.querySelector(`[data-${key}-editor]`);
  if (!section) return;
  const button = section.querySelector(`[data-preview-${key}]`);
  const remove = section.querySelector(`[data-remove-${key}]`);
  const map = section.querySelector(`#${key}-preview`);
  let unmount, displayedRoute, displayedVariant;

  function closePreview() {
    unmount?.();
    unmount = displayedRoute = displayedVariant = undefined;
    map.replaceChildren();
    map.hidden = true;
    if (button) {
      button.textContent = '预览' + label;
      button.setAttribute('aria-expanded', 'false');
    }
  }
  function refresh() {
    const record = getRecord(), route = routeFor(record);
    section.hidden = !route;
    if (!route) {
      if (!map.hidden) closePreview();
      return;
    }
    if (!button) map.hidden = false;
    if (map.hidden) return;
    const variant = variantFor(record);
    if (route === displayedRoute && variant === displayedVariant) return;
    unmount?.();
    displayedRoute = route;
    displayedVariant = variant;
    map.textContent = `正在加载${label}…`;
    unmount = loadRouteMap(map, record);
  }
  function toggle() {
    if (!map.hidden) { closePreview(); return; }
    map.hidden = false;
    button.textContent = '收起' + label;
    button.setAttribute('aria-expanded', 'true');
    refresh();
  }
  function removeCurrent() {
    if (remove.disabled || !removeRoute()) return;
    refresh();
    const next = form.querySelector(`[data-${type}-lookup]:not(:disabled)`) || form.querySelector('[type="submit"]:not(:disabled)');
    next?.focus({ preventScroll: true });
  }
  button?.addEventListener('click', toggle);
  remove.addEventListener('click', removeCurrent);
  refresh();
  return {
    refresh,
    dispose() {
      button?.removeEventListener('click', toggle);
      remove.removeEventListener('click', removeCurrent);
      closePreview();
    }
  };
}
