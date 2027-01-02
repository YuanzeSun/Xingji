import { calendarDate } from './journey-date.js';
import { journeyDayOffset } from './journey-days.js';
import { ktxRange, ktxRideTimes, ktxService, normalizeKtxSchedule } from './ktx-rail.js';
import { ktxScheduleMarkup } from './rail-journey-ui.js';

const root = 'https://openapis.korail.com/samples/public/call/run/';

function queryFor(record) {
  const day = calendarDate(record.departureDate);
  const service = ktxService(record.service);
  const range = ktxRange(record);
  if (!service || day.length !== 10 || !range) throw new Error('请填写车次、完整乘车日期和乘坐区间。');
  return { day, service, from: range.from.korean, to: range.to.korean };
}

async function trainRows(endpoint, { day, service }, fetcher, signal) {
  const date = day.replaceAll('-', '');
  const number = service.slice(4).padStart(5, '0');
  const url = new URL(endpoint, root);
  url.search = new URLSearchParams({
    'cond[run_ymd::GTE]': date, 'cond[run_ymd::LTE]': date, 'cond[trn_no::EQ]': number,
    pageNo: '1', numOfRows: '50'
  });
  const response = await fetcher(url, { signal, credentials: 'omit', cache: 'no-store' });
  if (!response.ok) throw new Error('Korail 查询失败，请稍后重试。');
  const { response: payload } = await response.json();
  const body = payload?.body;
  if (!body) throw new Error('未能读取 Korail 返回的数据。');
  const item = body.items?.item;
  const rows = Array.isArray(item) ? item : item ? [item] : [];
  if (Number(body.totalCount) > rows.length) throw new Error('Korail 返回的列车资料不完整。');
  return rows.filter(row => row?.trn_no === number && row.run_ymd === date);
}

const dateTime = value => /^(\d{4}-\d\d-\d\d)[ T]((?:[01]\d|2[0-3]):[0-5]\d)(?=[:.]|$)/.exec(value || '');

async function plannedRun(query, fetcher, signal) {
  const rows = await trainRows('travelerTrainRunPlan', query, fetcher, signal);
  if (rows.length !== 1) return;
  const row = rows[0];
  const start = dateTime(row.trn_plan_dptre_dt), end = dateTime(row.trn_plan_arvl_dt);
  if (!start || !end || start[1] !== query.day) return;
  return {
    start: row.dptre_stn_nm, end: row.arvl_stn_nm, startCode: row.dptre_stn_cd, endCode: row.arvl_stn_cd,
    startTime: start[2], endTime: end[2], endDayOffset: journeyDayOffset(query.day, end[1], 'arrivalDayOffset', 'rail')
  };
}

async function stationList(query, fetcher, signal) {
  // RunInfo also contains observed times. Only take the station sequence and main line.
  const rows = await trainRows('travelerTrainRunInfo', query, fetcher, signal);
  if (!rows.length) return;
  const stops = rows.map(row => ({
    order: Number(row.trn_run_sn), name: row.stn_nm, code: row.stn_cd, type: row.stop_se_cd, line: row.mrnt_nm
  })).sort((a, b) => a.order - b.order);
  const first = stops[0], last = stops.at(-1);
  if (first.type !== '01' || last.type !== '05' || stops.some((stop, index) => stop.order !== index + 1)) {
    throw new Error('Korail 返回的经停站不完整。');
  }
  return {
    start: first.name, end: last.name, startCode: first.code, endCode: last.code,
    intermediateStops: stops.slice(1, -1).map(stop => stop.name), line: first.line
  };
}

export async function lookupKtxSchedule(record, { fetcher = globalThis.fetch, signal, now = Date.now() } = {}) {
  const query = queryFor(record);
  const today = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
  const [plan, stations] = await Promise.allSettled([
    plannedRun(query, fetcher, signal),
    query.day < today ? stationList(query, fetcher, signal) : undefined
  ]);
  if (!plan.value && !stations.value) {
    if (plan.reason || stations.reason) throw plan.reason || stations.reason;
    return;
  }
  if (plan.value && stations.value && ['start', 'end', 'startCode', 'endCode'].some(key =>
    plan.value[key] && stations.value[key] && plan.value[key] !== stations.value[key])) {
    throw new Error('Korail 计划与经停站的首末站不一致，未填入。');
  }
  const run = { service: query.service, day: query.day, ...plan.value, ...stations.value };
  const previous = normalizeKtxSchedule(record);
  const sameRun = previous && previous.start === run.start && previous.end === run.end;
  return normalizeKtxSchedule(record, sameRun ? { ...previous, ...run } : run);
}

export const ktxLookupMarkup = `<section class="rail-lookup full-field" aria-label="Korail 行程查询">
  <div class="rail-lookup-heading"><strong>Korail 行程</strong><button class="button secondary small" type="button" data-ktx-lookup>查询 Korail</button></div>
  <p class="rail-lookup-status" data-ktx-status role="status"></p>
  <div data-ktx-schedule></div>
</section>`;

export function bindKtxLookup(form, { getRecord, canQuery, apply, onPending }) {
  const button = form.querySelector('[data-ktx-lookup]'), status = form.querySelector('[data-ktx-status]');
  const preview = form.querySelector('[data-ktx-schedule]');
  let pending, displayed;
  const show = text => { status.textContent = text; };
  function refresh() {
    const record = getRecord();
    if (record.ktxSchedule === displayed) return;
    displayed = record.ktxSchedule;
    preview.innerHTML = ktxScheduleMarkup(record);
    show('');
  }
  refresh();
  form.addEventListener('input', refresh);
  async function run(controller) {
    const timer = setTimeout(() => controller.abort('timeout'), 12_000);
    try {
      const record = { ...getRecord() };
      const query = queryFor(record);
      show('正在查询 Korail…');
      const schedule = await lookupKtxSchedule(record, { signal: controller.signal });
      if (!form.isConnected || !canQuery()) return;
      const current = getRecord();
      if (JSON.stringify(queryFor(current)) !== JSON.stringify(query)) { show('行程已调整，请重新查询。'); return; }
      if (!schedule) { show('Korail 未找到当天符合乘坐区间的记录。'); return; }
      const updated = JSON.stringify(current.ktxSchedule) !== JSON.stringify(schedule);
      if (updated) {
        apply({ ktxSchedule: schedule, ...ktxRideTimes(current, schedule) }, {
          kind: 'korail', label: `Korail 列车全程 · ${query.day}`, at: new Date().toISOString()
        });
      }
      const messages = [];
      if (!schedule.intermediateStops) messages.push('暂未获取完整经停站');
      if (!schedule.startTime) messages.push('暂未获取计划时刻');
      else if (query.from !== schedule.start || query.to !== schedule.end) messages.push('Korail 仅提供始发和终到站的计划时刻');
      if (!updated) messages.push('列车资料无变化');
      show(messages.join(' · '));
    } catch (error) {
      if (!form.isConnected || controller.signal.aborted && controller.signal.reason !== 'timeout') return;
      show(controller.signal.aborted ? 'Korail 查询超时，请重试。' : error instanceof TypeError ? '无法连接 Korail，请稍后重试。' : error.message);
    } finally {
      clearTimeout(timer);
      pending = undefined;
      button.disabled = !canQuery();
    }
  }
  function query() {
    if (pending || !canQuery()) return;
    const controller = pending = new AbortController();
    button.disabled = true;
    onPending(run(controller));
  }
  button.addEventListener('click', query);
  return () => {
    form.removeEventListener('input', refresh);
    button.removeEventListener('click', query);
    pending?.abort();
  };
}
