import { flightTrackRequest } from './flight-track.js';

export function loadFlightTrackMap(container, record) {
  let disposed = false, unmount;
  import('./flight-track-ui.js').then(({ mountFlightTrack }) => {
    if (!disposed && container.isConnected) unmount = mountFlightTrack(container, record);
  }).catch(() => {
    if (!disposed && container.isConnected) container.textContent = '航迹未能加载，请刷新后再试。';
  });
  return () => { disposed = true; unmount?.(); };
}

export function flightTrackEditorMarkup() {
  return `<section class="full-field flight-track-editor" data-flight-track-editor aria-label="飞行航迹" hidden>
    <div class="button-row">
      <button class="button secondary small" type="button" data-preview-flight-track aria-expanded="false" aria-controls="flight-track-preview">预览航迹</button>
      <button class="button secondary small" type="button" data-remove-flight-track>删除航迹</button>
    </div>
    <div id="flight-track-preview" class="rail-route flight-track" hidden></div>
  </section>`;
}

export function bindFlightTrackPreview(form, getRecord, removeTrack) {
  const section = form.querySelector('[data-flight-track-editor]');
  const preview = section.querySelector('[data-preview-flight-track]');
  const remove = section.querySelector('[data-remove-flight-track]');
  const map = section.querySelector('#flight-track-preview');
  let unmount, displayedTrack, displayedStop;

  function closePreview() {
    unmount?.();
    unmount = displayedTrack = displayedStop = undefined;
    map.replaceChildren();
    map.hidden = true;
    preview.textContent = '预览航迹';
    preview.setAttribute('aria-expanded', 'false');
  }
  function refresh() {
    const record = getRecord();
    let track;
    try {
      if (record.flightTrack && record.flightTrack.flightStr === flightTrackRequest(record)) track = record.flightTrack;
    } catch { /* An incomplete flight has no matching track to preview. */ }
    section.hidden = !track;
    if (!track) {
      if (!map.hidden) closePreview();
      return;
    }
    const stop = record.flightStop?.airport;
    if (map.hidden || (track === displayedTrack && stop === displayedStop)) return;
    unmount?.();
    displayedTrack = track;
    displayedStop = stop;
    map.textContent = '正在加载航迹…';
    unmount = loadFlightTrackMap(map, record);
  }
  preview.addEventListener('click', () => {
    if (!map.hidden) { closePreview(); return; }
    map.hidden = false;
    preview.textContent = '收起航迹';
    preview.setAttribute('aria-expanded', 'true');
    refresh();
  });
  remove.addEventListener('click', () => {
    if (!removeTrack()) return;
    refresh();
    form.querySelector('[data-flight-lookup]')?.focus({ preventScroll: true });
  });
  refresh();
  return { refresh, dispose: closePreview };
}
