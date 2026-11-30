import {calendarDate,sameDate} from './journey-date.js';
import { dayOffsetLabel } from './journey-days.js';
import { escape as e } from './html.js';
import { railQuery, railLookupDataDate, RAIL_LOOKUP_LABELS } from './rail-lookup-model.js';
import { mergeRailLookups, railLookupSource, railSourceName } from './rail-lookup-merge.js';
import { RAIL_UNIT_FIELDS } from './rail-details.js';
import { lookupRailDetails, RAIL_DETAILS_SOURCE } from './rail-data.js';
import { railRouteReferenceLabel } from './rail-route.js';
import { railJourneyMarkup, railReferenceNotice } from './rail-journey-ui.js';
import { normalizeRailTrainsets, railJourneyMatches, railJourneyRange, RAIL_TIMETABLE_REFERENCES } from './rail-journey.js';
import { lookupRailTimetableReference } from './rail-timetable-reference.js';
import {fieldSourceBadge,fieldSourceLabel,railTimetableSource} from './field-sources.js';
import { ticketFieldLocked } from './barcode-fields.js';

const staleQueryMessage = '查询条件已改变，本次结果未填入';

export const railTrainsetField=record=>`<label class="field"><span>车组编号${fieldSourceBadge('railTrainsets',record)}</span><input name="railTrainsets" data-rail-trainsets value="${e(record.railTrainsets || '')}" placeholder="如 CR400BF-B-5099，多组用 / 分隔" /></label>`;

function railResponseMarkup({ trainNum, date, httpStatus, payload }) {
  const day = date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const row = payload?.data;
  const fields = {
    success: payload?.success, code: payload?.code, msg: payload?.msg, message: payload?.message,
    number: row?.number, numberFull: row?.numberFull, rundays: row?.rundays,
    bureau: row?.bureau, bureauShortName: row?.bureauShortName, runner: row?.runner, carOwner: row?.carOwner,
    'timetable[].station': Array.isArray(row?.timetable) ? row.timetable.map(stop => stop?.station) : undefined
  };
  const raw = Object.entries(fields).filter(([, value]) => value !== undefined)
    .map(([key, value]) => key + ': ' + JSON.stringify(value)).join('\n');
  const title = e([trainNum, '查询日期 ' + day, 'HTTP ' + httpStatus].join(' · '));
  return '<p>' + title + '</p>' +
    (raw ? '<pre tabindex="0" aria-label="' + title + '">' + e(raw) + '</pre>' : '');
}

export function railLookupMarkup(record) {
  const journey = railJourneyMatches(record) ? record.railJourney : null;
  const savedStart = journey && !journey.timetableReference ? calendarDate(journey.query.startDate) : '';
  const startOverride = savedStart === calendarDate(record.departureDate) ? '' : savedStart;
  const reference = railReferenceNotice(record);
  const providerOptions = `<div data-rail-providers role="group" aria-label="其他铁路资料来源">${Object.entries(RAIL_TIMETABLE_REFERENCES).map(([key, { name }]) => `<button class="button secondary small" type="button" data-rail-provider="${key}">查 ${name}</button>`).join('')}</div>`;
  return `
    <section class="rail-lookup" aria-label="铁路资料补全">
      <div class="rail-lookup-heading">
        <span>铁路行程补全</span>
        <button class="button secondary small" type="button" data-rail-lookup>${journey ? '重新查询' : '查询并补全'}</button>
      </div>
      <p class="rail-lookup-status" data-rail-status role="status" aria-live="polite"></p>
      <p class="rail-query-hint" data-rail-query-hint hidden><button type="button" aria-controls="rail-lookup-diagnostics">查看 RailGo 原始返回</button><button type="button" data-rail-retry-date hidden></button></p>
      <div data-rail-review hidden></div>
      <div class="code-consistency" data-rail-reference role="status" aria-live="polite" ${reference ? '' : 'hidden'}>${reference}</div>
      <details class="rail-query-date">
        <summary>查询选项</summary>
        <label class="field"><span>RailGo 查询日期</span><input type="date" data-date-control data-rail-query-date value="${e(startOverride)}" min="1800-01-01" max="2200-12-31"/></label>
        ${providerOptions}
      </details>
      <details id="rail-lookup-diagnostics" class="rail-lookup-diagnostics" data-rail-diagnostics hidden>
        <summary>查看 RailGo 原始返回</summary><div data-rail-responses></div>
        <a href="${RAIL_DETAILS_SOURCE}" target="_blank" rel="noopener noreferrer">RailGo 接口说明</a>
      </details>
    </section>`;
}

export function railTimetableMarkup(record) {
  return `<section class="rail-lookup-result" data-rail-result aria-labelledby="rail-lookup-result-heading" ${railJourneyMatches(record) ? '' : 'hidden'}>
      <h3 id="rail-lookup-result-heading">列车时刻表</h3>
      <div data-rail-journey-preview>${railJourneyMarkup(record)}</div>
    </section>`;
}
export function bindRailLookup(form, { getRecord, canQuery, apply, lookup = lookupRailDetails, lookupReference = lookupRailTimetableReference, scannedRail, scannedRailQR, railPointsTrip, onPending }) {
  const section = form.querySelector('.rail-lookup');
  if (!section) return () => {};
  const button = section.querySelector('[data-rail-lookup]'), date = section.querySelector('[data-rail-query-date]'), status = section.querySelector('[data-rail-status]');
  const resultBox = form.querySelector('[data-rail-result]'), preview = resultBox.querySelector('[data-rail-journey-preview]');
  const removeRoute = form.querySelector('[data-remove-rail-route]');
  const referenceBox = section.querySelector('[data-rail-reference]');
  const diagnostics = section.querySelector('[data-rail-diagnostics]'), responses = section.querySelector('[data-rail-responses]');
  const hint = section.querySelector('[data-rail-query-hint]');
  const showRaw = hint.querySelector('[aria-controls]'), retry = hint.querySelector('[data-rail-retry-date]');
  const providers = [...section.querySelectorAll('[data-rail-provider]')];
  const reviewBox = section.querySelector('[data-rail-review]');
  let disposed = false, request, appliedTrip = '', applying = false;
  let diagnosticsTrip = '', renderedJourney, review;
  const automaticRecord = scannedRailQR || scannedRail || railPointsTrip;
  const filled = new Map(Object.entries(getRecord().lookupValues || {}));
  const tripStamp = () => {
    const record = getRecord();
    return JSON.stringify(['type','template','service','departureDate','origin','originCode','destination','destinationCode'].map(field => record[field] || ''));
  };
  const isMounted = () => !disposed && form.isConnected;
  const canStart = () => !request && !review && !disposed && canQuery();
  const canApply = trip => canQuery() && !form.querySelector('[type="submit"]')?.disabled && trip === tripStamp();
  if (filled.size || railJourneyMatches(getRecord())) appliedTrip = tripStamp();
  const clearDiagnostics = () => {
    diagnosticsTrip = '';
    diagnostics.hidden = true;
    diagnostics.open = false;
    hint.hidden = true;
    retry.hidden = true;
    responses.replaceChildren();
  };
  const renderResult = () => {
    const record = getRecord();
    const markup = railJourneyMarkup(record);
    if (markup !== renderedJourney) {
      preview.innerHTML = markup;
      renderedJourney = markup;
    }
    resultBox.hidden = !markup;
    const reference=railReferenceNotice(record);
    if (referenceBox.innerHTML!==reference) referenceBox.innerHTML=reference;
    referenceBox.hidden=!reference;
  };
  const refresh = () => {
    const record = getRecord(), matched = railJourneyMatches(record);
    retry.disabled = !canStart();
    if (removeRoute) removeRoute.disabled = Boolean(request || review);
    button.disabled = true;
    for (const provider of providers) {
      provider.disabled = true;
      const { name } = RAIL_TIMETABLE_REFERENCES[provider.dataset.railProvider];
      provider.textContent = matched ? `用 ${name} 核查` : `查 ${name}`;
    }
    if (!request) button.textContent = matched ? '重新查询' : '查询并补全';
    if (!canStart()) return;
    try { railQuery(record); } catch { return; }
    for (const provider of providers) provider.disabled = false;
    try { railQuery(record, date.value || undefined); button.disabled = false; } catch {}
  };
  function beginRequest(message, timeout) {
    request = new AbortController();
    refresh();
    status.textContent = message;
    return AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]);
  }
  function finishRequest() {
    request = undefined;
    if (isMounted()) refresh();
  }
  const bureauNotice = ({ result, name }) => result.bureauInferred && result.reportedBureaus.some(name => name !== result.railBureau)
    ? `${name} 返回${result.reportedBureaus.join('、')}，按${result.railRunner}推断为${result.railBureau}。` : '';
  const timetableText = journey => railJourneyRange(journey).stops.map(stop =>
    [stop.station, stop.arrivalTime && `${calendarDate(stop.arrivalDate)} ${stop.arrivalTime} 到`,
      stop.departureTime && `${calendarDate(stop.departureDate)} ${stop.departureTime} 开`].filter(Boolean).join(' ')).join('\n');
  const displayValue = (field, value) => field === 'railJourney' ? timetableText(value) :
    field === 'arrivalDayOffset' ? dayOffsetLabel(value) : value;

  const describe = dataset => ({ ...dataset, ...railLookupSource(dataset) });
  const choiceLabel = (dataset, field) => {
    const { name, date, result } = describe(dataset);
    return name + ' · ' + (result.railJourney ? railLookupDataDate(result.railJourney, field) : date);
  };
  const reviewText = (field, fields) => field === 'arrivalTime'
    ? [fields.arrivalDayOffset === '' || fields.arrivalDayOffset == null ? '' : dayOffsetLabel(fields.arrivalDayOffset), fields.arrivalTime].filter(Boolean).join(' · ')
    : displayValue(field, fields[field]);

  function finishLookup(datasets, choices, failed = []) {
    const record = getRecord();
    const previousElevation = record.railRoute?.elevation;
    const saved = railJourneyMatches(record) ? record.railJourney : null;
    const grouped = new Map();
    for (const { dataset, values } of choices) grouped.set(dataset, { ...grouped.get(dataset), ...values });
    const timetableChoice = choices.find(choice => choice.values.railJourney);
    const stockChoice = choices.find(choice => choice.values.railTrainsets);
    const timetable = timetableChoice?.values.railJourney || saved;
    if (timetable && (timetableChoice || stockChoice)) {
      const matchingDate = journey => journey && sameDate(journey.query.startDate, timetable.query.startDate);
      const candidates = [saved, ...datasets.map(({ result }) => result.railJourney)].filter(matchingDate);
      const stock = stockChoice?.dataset.result.railJourney;
      const selectedIds = stockChoice?.values.railTrainsets || normalizeRailTrainsets(record.railTrainsets);
      const selectedStock = [stock, ...candidates].find(journey => matchingDate(journey) &&
        journey.trainsets.map(stock => stock.id).join(' / ') === selectedIds);
      const coaches = timetable.coaches || candidates.find(journey => journey.coaches)?.coaches;
      const trainsets = selectedStock?.trainsets || [];
      if (timetableChoice || trainsets !== timetable.trainsets || coaches !== timetable.coaches) {
        const owner = timetableChoice?.dataset || stockChoice.dataset;
        grouped.get(owner).railJourney = { ...timetable, trainsets, coupling: selectedStock?.coupling || false, coaches: coaches || '' };
      }
    }
    const summaries = [];
    for (const [dataset, changes] of grouped) {
      const { kind, date: dataDate, name, result } = describe(dataset);
      const fieldDates = Object.fromEntries(RAIL_UNIT_FIELDS.map(key => [key, result.railJourney && railLookupDataDate(result.railJourney, key)]));
      const unitsDate = RAIL_UNIT_FIELDS.some(key => changes[key]) && result.railJourney?.timetableReference?.unitsDate;
      const label = `${name}（资料日期 ${dataDate}${unitsDate ? '，担当单位 ' + calendarDate(unitsDate) : ''}）`;
      applyResult(changes, { kind, label, dataDate, fieldDates });
      const updated = Object.keys(changes).map(key => key === 'railRoute' ? '铁路线路' : RAIL_LOOKUP_LABELS[key]);
      if (changes.railRoute?.elevation && changes.railRoute.elevation !== previousElevation) updated.push('沿线地表海拔');
      summaries.push(`${label} · 已补全或更新 ${updated.join('、')}`);
    }
    renderResult();
    const route = choices.find(choice => choice.values.railRoute)?.values.railRoute;
    const notices = datasets.flatMap(dataset => [bureauNotice(describe(dataset)),
      dataset.result.railElevationUnavailable && '沿线海拔未查询到',
      dataset.result.partial && '部分附加资料暂不可用']);
    const names = [...new Set((route?.lineLabels || []).map(item => item.name))];
    status.textContent = [...(summaries.length ? summaries : ['已核查，保留已有资料']),
      railRouteReferenceLabel(route), names.length && '线路：' + names.join('、'), ...notices, ...failed].filter(Boolean).join('\n');
  }

  function reviewResults(datasets, trigger, failed = []) {
    const record = getRecord();
    const { accepted, conflicts } = mergeRailLookups(record, datasets);
    if (!conflicts.length) { finishLookup(datasets, accepted, failed); return; }
    review = { datasets, accepted, conflicts, trigger, failed };
    reviewBox.innerHTML = `<h3 tabindex="-1">核对查询差异</h3>${conflicts.map(({ field, current, choices, populated }, index) => {
      const existing = field === 'railJourney' && populated
        ? railSourceName(railTimetableSource(current.railJourney)) + ' · ' + railLookupDataDate(current.railJourney)
        : fieldSourceLabel(record, field);
      const inferred = field === 'railBureau' && choices.length === 1 && choices[0].dataset.result.bureauInferred;
      return `<fieldset class="conflict"><legend>${field === 'arrivalTime' ? '到达日期与时间' : RAIL_LOOKUP_LABELS[field]}</legend>
        <label><input type="radio" name="rail-review-${index}" value="keep"${inferred ? '' : ' checked'} /><span><small>${populated ? '保留当前 · ' + e(existing) : '暂不填入'}</small><span>${populated ? e(reviewText(field, current)) : ''}</span></span></label>
        ${choices.map(({ display, datasets: sources }, option) => `<label><input type="radio" name="rail-review-${index}" value="${option === 0 ? 'use' : 'use-' + option}"${inferred ? ' checked' : ''} /><span><small>${e(sources.map(source => choiceLabel(source, field)).join(' / '))}${inferred ? ' · 按' + e(sources[0].result.railRunner) + '推断' : ''}</small><span>${e(reviewText(field, display))}</span></span></label>`).join('')}</fieldset>`;
    }).join('')}<div class="button-row"><button class="button secondary small" type="button" data-rail-review-cancel>取消查询结果</button><button class="button primary small" type="button" data-rail-review-apply>应用所选</button></div>`;
    reviewBox.hidden = false;
    reviewBox.querySelector('h3').focus();
    status.textContent = ['请核对差异。', ...datasets.map(dataset => bureauNotice(describe(dataset))), ...failed].filter(Boolean).join('\n');
  }

  function clearReview() {
    const current = review;
    review = undefined;
    reviewBox.hidden = true;
    reviewBox.replaceChildren();
    return current;
  }

  const chooseReview = event => {
    const button = event.target.closest('[data-rail-review-cancel],[data-rail-review-apply]');
    if (!button || !review || !canQuery()) return;
    const selected = review.conflicts.flatMap(({ choices }, index) => {
      const choice = reviewBox.querySelector(`[name="rail-review-${index}"]:checked`).value;
      return choice === 'keep' ? [] : [choices[choice === 'use' ? 0 : Number(choice.slice(4))]];
    });
    const { datasets, accepted, trigger, failed } = clearReview();
    if (button.hasAttribute('data-rail-review-apply')) {
      finishLookup(datasets, [...accepted, ...selected], failed);
    } else status.textContent = '已取消，保留原有资料。';
    refresh();
    (trigger === retry ? date : trigger).focus({ preventScroll: true });
  };
  const applyResult = (changes, source) => {
    if (!Object.keys(changes).length) return;
    applying = true;
    try { apply(changes, { ...source, at: new Date().toISOString() }); }
    finally { applying = false; }
    for (const field of Object.keys(changes)) if (!['railJourney','railRoute'].includes(field)) filled.set(field, getRecord()[field]);
    appliedTrip = tripStamp();
  };
  async function loadReference(provider, record, signal) {
    return lookupReference(provider, railQuery(record), record.departureTime, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      requireDepartureMatch: ticketFieldLocked(record, 'departureTime')
    });
  }
  async function query(automatic, trigger) {
    const provider = trigger.dataset.railProvider;
    const includeRailGo = !provider;
    const trip = tripStamp(), selectedDate = date.value;
    const record = getRecord();
    const { departureTime, railRoute, railJourney } = record;
    const isCurrent = () => canApply(trip) && (!includeRailGo || selectedDate === date.value) &&
      getRecord().departureTime === departureTime;
    try {
      const signal = beginRequest(provider ? `正在查询 ${railSourceName(provider)}…` : '正在查询时刻、担当单位与列车资料…', 40000);
      const startDate = includeRailGo && !automatic ? selectedDate || undefined : undefined;
      const sources = provider ? [provider] : automatic || trigger === retry ? [] : Object.keys(RAIL_TIMETABLE_REFERENCES);
      const jobs = sources.map(kind => ({ kind, load: () => loadReference(kind, record, signal) }));
      if (includeRailGo) {
        const input = railQuery(record, startDate);
        clearDiagnostics();
        button.textContent = '正在查询…';
        const load = () => lookup(input, {
          railRoute, railJourney, allowReference: !!startDate, signal,
          onTimetableResponse(response) {
            if (!isMounted() || trip !== tripStamp()) return;
            diagnosticsTrip = trip;
            responses.innerHTML = railResponseMarkup(response);
          }
        });
        jobs.unshift({ kind: 'rail-lookup', load, startDate });
      }
      const settled = await Promise.allSettled(jobs.map(async job => job.load()));
      if (!isMounted()) return;
      if (!isCurrent()) {
        status.textContent = staleQueryMessage;
        return;
      }
      const datasets = [], failed = [];
      for (const [index, item] of settled.entries()) {
        const job = jobs[index];
        const name = railSourceName(job.kind);
        if (item.status === 'rejected') {
          const reason = item.reason;
          failed.push(`${name} · ${reason?.name === 'TimeoutError' ? '查询超时' : reason?.message || '查询失败'}`);
          continue;
        }
        const result = item.value;
        if (automatic && result.railJourney && automaticRecord?.departureTime && result.departureTime !== automaticRecord.departureTime) {
          failed.push('RailGo 发车时间与票面不同，请核对后手动查询');
          continue;
        }
        if (result.timetableError) failed.push(`RailGo 时刻表未填入 · ${result.timetableError}`);
        datasets.push({ result, startDate: job.startDate });
      }
      if (includeRailGo && (settled[0].status === 'rejected' || settled[0].value?.timetableError)) {
        hint.hidden = diagnosticsTrip !== trip;
        const retryDate = (settled[0].reason || settled[0].value)?.retryDate;
        if (retryDate && (!selectedDate || automatic)) {
          retry.hidden = false;
          retry.dataset.date = retryDate;
          retry.textContent = `改查 ${retryDate}`;
        }
      }
      if (datasets.length) reviewResults(datasets, trigger, failed);
      else status.textContent = failed.join('\n') || '未查到可用的铁路资料。';
    } catch (error) {
      if (isMounted()) {
        status.textContent = isCurrent() ? error.message : staleQueryMessage;
      }
    } finally {
      if (includeRailGo && isMounted()) {
        if (diagnosticsTrip === tripStamp()) diagnostics.hidden = false;
        else if (diagnosticsTrip) clearDiagnostics();
      }
      finishRequest();
    }
  }
  function startQuery(automatic = false, trigger = button) {
    if (!canStart()) return;
    const pending = query(automatic, trigger);
    onPending?.(pending);
  }
  const queryOnClick = () => startQuery();
  const querySuggestedDate = () => {
    if (retry.hidden || !canStart()) return;
    date.value = retry.dataset.date;
    date.closest('details').open = true;
    startQuery(false, retry);
    date.focus({ preventScroll: true });
  };
  const queryHistorical = event => startQuery(false, event.currentTarget);
  const input=event=>{
    if (event.target.closest('[data-rail-review]')) return;
    if (!applying && !disposed) {
      if (review) {
        clearReview();
        status.textContent = '录入内容已改变，请重新查询。';
      }
      const dateField=event.target.closest('[data-journey-date]')?.dataset.journeyDate;
      filled.delete(dateField || event.target.name);
      const current = tripStamp();
      if (dateField === 'departureDate') date.value = '';
      if (event.target === date) retry.hidden = true;
      if (diagnosticsTrip && diagnosticsTrip !== current) clearDiagnostics();
      if (appliedTrip && appliedTrip !== current) {
        const changes={railJourney:'',railRoute:''};
        for (const [field,value] of filled) if (JSON.stringify(getRecord()[field])===JSON.stringify(value)) changes[field]='';
        filled.clear(); appliedTrip = ''; applying=true;
        try { apply(changes,null); } finally { applying=false; }
      }
    }
    renderResult();refresh();
  };
  const openDiagnostics = () => {
    if (diagnostics.hidden) return;
    diagnostics.open = true;
    diagnostics.querySelector('summary').focus();
    diagnostics.scrollIntoView?.({ block: 'nearest' });
  };
  showRaw.addEventListener('click', openDiagnostics);
  retry.addEventListener('click', querySuggestedDate);
  reviewBox.addEventListener('click', chooseReview);
  for (const provider of providers) provider.addEventListener('click', queryHistorical);
  button.addEventListener('click',queryOnClick); form.addEventListener('input',input); form.addEventListener('change',input); renderResult();refresh();
  const sameTime = automaticRecord?.departureTime ? automaticRecord.departureTime === getRecord().departureTime : !!(scannedRailQR || railPointsTrip);
  if (!button.disabled && sameTime) {
    let sameTrip = false;
    try {
      sameTrip = JSON.stringify(railQuery(automaticRecord)) === JSON.stringify(railQuery(getRecord()));
    } catch { /* Leave incomplete imports for review. */ }
    if (sameTrip) startQuery(true);
  }
  return () => {
    disposed = true;
    request?.abort();
    clearDiagnostics();
    clearReview();
    showRaw.removeEventListener('click', openDiagnostics);
    retry.removeEventListener('click', querySuggestedDate);
    for (const provider of providers) provider.removeEventListener('click', queryHistorical);
    button.removeEventListener('click', queryOnClick);
    form.removeEventListener('input', input);
    form.removeEventListener('change', input);
  };
}
