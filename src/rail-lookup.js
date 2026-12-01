import {calendarDate,sameDate} from './journey-date.js';
import { dayOffsetLabel } from './journey-days.js';
import { escape as e } from './html.js';
import { railQuery, railLookupDataDate, sameSegmentTimetable, sameRailValue, RAIL_LOOKUP_LABELS } from './rail-lookup-model.js';
import { mergeRailLookups, railLookupSource, railSourceName } from './rail-lookup-merge.js';
import { RAIL_UNIT_FIELDS } from './rail-details.js';
import { lookupRailDetails, RAIL_DETAILS_SOURCE } from './rail-data.js';
import { railRouteReferenceLabel } from './rail-route.js';
import { railJourneyMarkup, railReferenceNotice } from './rail-journey-ui.js';
import { closeRailDeparture, normalizeRailTrainsets, railJourneyMatches, railJourneyRange, sameRailStopTimes, RAIL_TIMETABLE_REFERENCES } from './rail-journey.js';
import { lookupRailTimetableReference } from './rail-timetable-reference.js';
import {fieldSourceBadge,fieldSourceLabel,railTimetableSource,RAILGO_REFERENCE_SOURCE} from './field-sources.js';
import { ticketFieldLocked } from './barcode-fields.js';
import { inferRailRoute } from './rail-route-inference.js';
import { RAIL_TIMETABLE_ROUTE } from './rail-route-snapshot.js';
import { queryRailElevation } from './rail-elevation.js';

const staleQueryMessage = '查询条件已改变，本次结果未填入';

export const railTrainsetField=record=>`<label class="field"><span>车组编号${fieldSourceBadge('railTrainsets',record)}</span><input name="railTrainsets" data-rail-trainsets value="${e(record.railTrainsets || '')}" placeholder="如 CR400BF-B-5099，多组用 / 分隔" /></label>`;

function lookupFailure(kind, error) {
  const name = railSourceName(kind);
  const message = error?.name === 'TimeoutError' ? '查询超时' : error?.message || '查询失败';
  return message.startsWith(name) ? message : `${name} · ${message}`;
}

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
      <div class="rail-query-links">
        <button class="text-button rail-query-link" type="button" data-rail-show-timetable aria-controls="rail-lookup-result" hidden>查看时刻表</button>
        <button class="text-button rail-query-link" type="button" data-rail-retry-date hidden></button>
      </div>
      <div data-rail-review hidden></div>
      <div class="code-consistency" data-rail-reference role="status" aria-live="polite" ${reference ? '' : 'hidden'}>${reference}</div>
      <details class="rail-query-date">
        <summary>查询选项</summary>
        <label class="field"><span>RailGo 查询日期</span><input type="date" data-date-control data-rail-query-date value="${e(startOverride)}" min="1800-01-01" max="2200-12-31"/></label>
        ${providerOptions}
      </details>
      <details class="rail-lookup-diagnostics" data-rail-diagnostics hidden>
        <summary>查看 RailGo 原始返回</summary><div data-rail-responses></div>
        <a href="${RAIL_DETAILS_SOURCE}" target="_blank" rel="noopener noreferrer">RailGo 接口说明</a>
      </details>
      <div class="rail-inference-row"><button class="button secondary small" type="button" data-rail-infer disabled>推算铁路线</button></div>
    </section>`;
}

export function railTimetableMarkup(record) {
  return `<section id="rail-lookup-result" class="rail-lookup-result" data-rail-result aria-labelledby="rail-lookup-result-heading" ${railJourneyMatches(record) ? '' : 'hidden'}>
      <h3 id="rail-lookup-result-heading" tabindex="-1">列车时刻表</h3>
      <div data-rail-journey-preview>${railJourneyMarkup(record)}</div>
    </section>`;
}
export function bindRailLookup(form, { getRecord, canQuery, apply, lookup = lookupRailDetails, lookupReference = lookupRailTimetableReference,
  inferRoute = inferRailRoute,
  pickRoute, loadElevation = queryRailElevation, scannedRail, scannedRailQR, railPointsTrip, onPending }) {
  const section = form.querySelector('.rail-lookup');
  if (!section) return () => {};
  const button = section.querySelector('[data-rail-lookup]'), date = section.querySelector('[data-rail-query-date]'), status = section.querySelector('[data-rail-status]');
  const infer = section.querySelector('[data-rail-infer]');
  const resultBox = form.querySelector('[data-rail-result]'), preview = resultBox.querySelector('[data-rail-journey-preview]');
  const showTimetable = section.querySelector('[data-rail-show-timetable]'), resultHeading = resultBox.querySelector('h3');
  const removeRoute = form.querySelector('[data-remove-rail-route]');
  const referenceBox = section.querySelector('[data-rail-reference]');
  const diagnostics = section.querySelector('[data-rail-diagnostics]'), responses = section.querySelector('[data-rail-responses]');
  const retry = section.querySelector('[data-rail-retry-date]');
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
    retry.hidden = true;
    responses.replaceChildren();
  };
  const showFeedback = messages => { status.textContent = messages.filter(Boolean).join('\n'); };
  const renderResult = () => {
    const record = getRecord();
    const markup = railJourneyMarkup(record);
    if (markup !== renderedJourney) {
      preview.innerHTML = markup;
      renderedJourney = markup;
    }
    resultBox.hidden = !markup;
    showTimetable.hidden = resultBox.hidden;
    const reference=railReferenceNotice(record);
    if (referenceBox.innerHTML!==reference) referenceBox.innerHTML=reference;
    referenceBox.hidden=!reference;
  };
  const refresh = () => {
    const record = getRecord(), matched = railJourneyMatches(record);
    const ready = canStart();
    retry.disabled = !ready;
    infer.disabled = !ready || !matched || Boolean(record.railRoute);
    if (removeRoute) removeRoute.disabled = Boolean(request || review);
    button.disabled = true;
    for (const provider of providers) {
      provider.disabled = true;
      const { name } = RAIL_TIMETABLE_REFERENCES[provider.dataset.railProvider];
      provider.textContent = matched ? `用 ${name} 核查` : `查 ${name}`;
    }
    if (!request) button.textContent = matched ? '重新查询' : '查询并补全';
    if (!ready) return;
    try { railQuery(record); } catch { return; }
    for (const provider of providers) provider.disabled = false;
    try { railQuery(record, date.value || undefined); button.disabled = false; } catch {}
  };
  const bureauNotice = dataset => {
    const { result } = dataset;
    if (result.bureauInferred && result.reportedBureaus.some(name => name !== result.railBureau)) {
      return `${railLookupSource(dataset).name} 返回${result.reportedBureaus.join('、')}，按${result.railRunner}推断为${result.railBureau}。`;
    }
    return '';
  };
  const timetableText = journey => railJourneyRange(journey).stops.map(stop =>
    [stop.station, stop.arrivalTime && `${calendarDate(stop.arrivalDate)} ${stop.arrivalTime} 到`,
      stop.departureTime && `${calendarDate(stop.departureDate)} ${stop.departureTime} 开`].filter(Boolean).join(' ')).join('\n');
  const choiceLabel = (dataset, field) => {
    const { name, date } = railLookupSource(dataset);
    const { railJourney } = dataset.result;
    return [name, railJourney ? railLookupDataDate(railJourney, field) : date].filter(Boolean).join(' · ');
  };
  const reviewText = (field, fields) => {
    if (field === 'railJourney') return timetableText(fields.railJourney);
    if (field !== 'arrivalTime') return fields[field];
    const day = fields.arrivalDayOffset;
    return [day === '' || day == null ? '' : dayOffsetLabel(day), fields.arrivalTime].filter(Boolean).join(' · ');
  };

  function finishLookup(datasets, choices, failed = []) {
    const record = getRecord();
    const previousElevation = record.railRoute?.elevation;
    const saved = railJourneyMatches(record) ? record.railJourney : null;
    const grouped = new Map();
    for (const { dataset, values } of choices) grouped.set(dataset, { ...grouped.get(dataset), ...values });
    const timetableChoice = choices.find(choice => choice.values.railJourney);
    const stockChoice = choices.find(choice => choice.values.railTrainsets);
    const mileageChoice = choices.find(choice => choice.values.railMileage);
    const timetable = timetableChoice?.values.railJourney || saved;
    const timetableChanged = timetableChoice && (!saved || !sameSegmentTimetable(saved, timetable, record.departureTime));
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
    const mileage = mileageChoice?.values.railMileage || record.railMileage;
    let distanceSource;
    if (mileage && timetable && (mileageChoice || !timetable.distanceQueriedAt)) {
      distanceSource = (mileageChoice ? [mileageChoice.dataset] : datasets).find(({ result }) =>
        result.railJourney?.distanceQueriedAt && sameRailValue('railMileage', mileage, result.railMileage) &&
        sameRailStopTimes(timetable, result.railJourney) &&
        (!timetable.distanceQueriedAt || timetable.stops.some((stop, index) => stop.distanceKm !== result.railJourney.stops[index].distanceKm)));
      if (distanceSource) {
        const owner = timetableChoice?.dataset || stockChoice?.dataset || distanceSource;
        const changes = grouped.get(owner);
        const distance = distanceSource.result.railJourney;
        grouped.set(owner, { ...changes, railJourney: { ...(changes?.railJourney || timetable),
          distanceQueriedAt: distance.distanceQueriedAt,
          stops: timetable.stops.map((stop, index) => ({ ...stop, distanceKm: distance.stops[index].distanceKm }))
        } });
      }
    }
    const summaries = [];
    for (const [dataset, changes] of grouped) {
      const { kind, date: dataDate, name } = railLookupSource(dataset);
      const { result } = dataset;
      const fieldDates = Object.fromEntries(RAIL_UNIT_FIELDS.map(key => [key, result.railJourney && railLookupDataDate(result.railJourney, key)]));
      const unitsDate = RAIL_UNIT_FIELDS.some(key => changes[key]) && result.railJourney?.timetableReference?.unitsDate;
      const label = dataDate ? `${name}（资料日期 ${dataDate}${unitsDate ? '，担当单位 ' + calendarDate(unitsDate) : ''}）` : name;
      applyResult(changes, { kind, label, dataDate, fieldDates });
      const updated = Object.keys(changes)
        .filter(key => key !== 'railJourney' || timetableChanged)
        .map(key => key === 'railRoute' ? '铁路线路' : RAIL_LOOKUP_LABELS[key]);
      if (changes.railRoute?.elevation && changes.railRoute.elevation !== previousElevation) updated.push('沿线地表海拔');
      if (updated.length) summaries.push(`${label} · 已补全或更新 ${updated.join('、')}`);
    }
    if (distanceSource) {
      const { name, date } = railLookupSource(distanceSource);
      summaries.push(`${name}（资料日期 ${date}） · 已补全各站里程`);
    }
    renderResult();
    const route = choices.find(choice => choice.values.railRoute)?.values.railRoute;
    const notices = datasets.flatMap(dataset => [bureauNotice(dataset),
      dataset.result.railElevationUnavailable && '沿线海拔未查询到',
      dataset.result.partial && '部分附加资料暂不可用']);
    const names = [...new Set((route?.lineLabels || []).map(item => item.name))];
    showFeedback([...summaries,
      railRouteReferenceLabel(route), names.length && '线路：' + names.join('、'), ...notices, ...failed]);
  }

  function reviewResults(datasets, trigger, failed = []) {
    const record = getRecord();
    const references = [record.railJourney, ...datasets.map(({ result }) => result.railJourney)]
      .filter(journey => journey?.timetableReference && railJourneyMatches(record, journey));
    for (const { result } of [...datasets]) {
      const undated = result.undatedUnits;
      if (undated && references.some(journey => sameRailStopTimes(journey, undated.railJourney))) {
        datasets.push({ kind: RAILGO_REFERENCE_SOURCE, result: undated.units });
      }
    }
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
    showFeedback(['请核对差异。', ...datasets.map(bureauNotice), ...failed]);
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
    } else showFeedback(['已取消，保留原有资料。']);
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
  function startRequest(timeout, load) {
    if (!canStart()) return;
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]);
    refresh();
    const pending = load(signal).finally(() => {
      request = undefined;
      if (isMounted()) refresh();
    });
    onPending?.(pending);
  }

  async function query(automatic, trigger, signal) {
    const provider = trigger.dataset.railProvider;
    const includeRailGo = !provider;
    const trip = tripStamp(), selectedDate = date.value;
    const record = getRecord();
    const { departureTime, railRoute, railJourney, railModel } = record;
    const startDate = includeRailGo && !automatic ? selectedDate || undefined : undefined;
    const kinds = provider ? [provider] : ['rail-lookup'];
    if (includeRailGo && !automatic && trigger !== retry) kinds.push(...Object.keys(RAIL_TIMETABLE_REFERENCES));
    const isCurrent = () => canApply(trip) && (!includeRailGo || selectedDate === date.value) &&
      getRecord().departureTime === departureTime;
    try {
      showFeedback([provider ? `正在查询 ${railSourceName(provider)}…` : '正在查询时刻、担当单位与列车资料…']);
      const railGoQuery = includeRailGo ? railQuery(record, startDate) : null;
      let referenceQuery;
      if (includeRailGo) {
        clearDiagnostics();
        button.textContent = '正在查询…';
      }
      const load = async kind => {
        if (kind !== 'rail-lookup') {
          referenceQuery ??= railQuery(record);
          return lookupReference(kind, referenceQuery, departureTime, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
            requireDepartureMatch: ticketFieldLocked(record, 'departureTime')
          });
        }
        return lookup(railGoQuery, {
          railRoute, railJourney, railModel, allowReference: !!startDate, signal,
          onTimetableResponse(response) {
            if (!isMounted() || trip !== tripStamp()) return;
            diagnosticsTrip = trip;
            responses.innerHTML = railResponseMarkup(response);
          }
        });
      };
      const settled = await Promise.allSettled(kinds.map(load));
      if (!isMounted()) return;
      if (!isCurrent()) {
        status.textContent = staleQueryMessage;
        return;
      }
      const datasets = [], failed = [];
      for (const [index, item] of settled.entries()) {
        const kind = kinds[index];
        if (item.status === 'rejected') {
          failed.push(lookupFailure(kind, item.reason));
          continue;
        }
        const result = item.value;
        if (automatic && result.railJourney && automaticRecord?.departureTime && !closeRailDeparture(automaticRecord.departureTime, result.departureTime)) {
          failed.push('RailGo 发车时间与票面不同，请核对后手动查询');
          continue;
        }
        if (result.timetableError) failed.push(lookupFailure(kind, { message: result.timetableError }));
        datasets.push({ result, startDate: kind === 'rail-lookup' ? startDate : undefined });
      }
      if (includeRailGo && diagnosticsTrip === trip) {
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
    }
  }
  const startQuery = (automatic = false, trigger = button) =>
    startRequest(40000, signal => query(automatic, trigger, signal));
  async function calculate(signal) {
    const record = getRecord(), journey = record.railJourney, trip = tripStamp();
    const isCurrent = () => canApply(trip) && getRecord().railJourney === journey && !getRecord().railRoute;
    infer.textContent = '正在推算…';
    showFeedback(['正在按时刻表匹配铁路线路…']);
    try {
      const candidates = await inferRoute(record, { signal });
      if (!isMounted()) return;
      if (!isCurrent()) {
        showFeedback([staleQueryMessage]);
        return;
      }
      const selected = await pickRoute(record, candidates);
      if (!isMounted()) return;
      if (!selected) { showFeedback(['已取消，未填入推算线路。']); return; }
      if (!isCurrent()) { showFeedback([staleQueryMessage]); return; }
      const { route } = selected;
      const elevation = await loadElevation(route.segments, { signal: request.signal }).catch(() => undefined);
      if (!isMounted()) return;
      if (!isCurrent()) { showFeedback([staleQueryMessage]); return; }
      applyResult({ railRoute: elevation ? { ...route, elevation } : route }, { kind: RAIL_TIMETABLE_ROUTE, label: '按时刻表推算' });
      showFeedback(['已推算参考线路，保存后生效。']);
    } catch (error) {
      if (isMounted()) showFeedback([trip === tripStamp() ? '未能推算铁路线 · ' +
        (error.name === 'TimeoutError' ? '查询超时' : error.message) : staleQueryMessage]);
    } finally {
      if (isMounted()) infer.textContent = '推算铁路线';
    }
  }
  const inferOnClick = () => {
    if (!infer.disabled) startRequest(45000, calculate);
  };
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
        showFeedback(['录入内容已改变，请重新查询。']);
      }
      const dateField=event.target.closest('[data-journey-date]')?.dataset.journeyDate;
      filled.delete(dateField || event.target.name);
      const current = tripStamp();
      if (dateField === 'departureDate') date.value = '';
      if (event.target === date) retry.hidden = true;
      if (diagnosticsTrip && diagnosticsTrip !== current) clearDiagnostics();
      if (appliedTrip && appliedTrip !== current) {
        if (!request) showFeedback([staleQueryMessage]);
        const changes={railJourney:'',railRoute:''};
        for (const [field,value] of filled) if (JSON.stringify(getRecord()[field])===JSON.stringify(value)) changes[field]='';
        filled.clear(); appliedTrip = ''; applying=true;
        try { apply(changes,null); } finally { applying=false; }
      }
    }
    renderResult();refresh();
  };
  const jumpToTimetable = () => {
    resultHeading.focus({ preventScroll: true });
    resultHeading.scrollIntoView?.({ block: 'center' });
  };
  showTimetable.addEventListener('click', jumpToTimetable);
  infer.addEventListener('click', inferOnClick);
  form.addEventListener('rail-route-removed', refresh);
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
    showTimetable.removeEventListener('click', jumpToTimetable);
    infer.removeEventListener('click', inferOnClick);
    form.removeEventListener('rail-route-removed', refresh);
    retry.removeEventListener('click', querySuggestedDate);
    for (const provider of providers) provider.removeEventListener('click', queryHistorical);
    button.removeEventListener('click', queryOnClick);
    form.removeEventListener('input', input);
    form.removeEventListener('change', input);
  };
}
