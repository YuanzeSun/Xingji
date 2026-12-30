import { calendarDate } from './journey-date.js';
import { isDayOffset, journeyDayOffset } from './journey-days.js';
import { ktxRange, ktxService, ktxStation } from './ktx-rail.js';

const root = 'https://openapis.korail.com/samples/public/call/run/';

function queryFor(record) {
  const day = calendarDate(record.departureDate);
  const service = ktxService(record.service);
  const range = ktxRange(record);
  if (!service || day.length !== 10 || !range) throw new Error('请填写车次、完整乘车日期和乘坐区间。');
  return { day, number: service.slice(4).padStart(5, '0'), from: range.from.korean, to: range.to.korean };
}

async function trainRows(endpoint, { day, number }, fetcher, signal) {
  const date = day.replaceAll('-', '');
  const url = new URL(endpoint, root);
  url.search = new URLSearchParams({
    'cond[run_ymd::GTE]': date, 'cond[run_ymd::LTE]': date, 'cond[trn_no::EQ]': number,
    pageNo: '1', numOfRows: '50'
  });
  const response = await fetcher(url, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Korail 查询失败，请稍后重试。');
  const { response: payload } = await response.json();
  const pages = payload?.body;
  if (!pages) throw new Error('未能读取 Korail 返回的数据。');
  const item = pages.items?.item;
  const rows = Array.isArray(item) ? item : item ? [item] : [];
  return rows.filter(row => row?.trn_no === number && row.run_ymd === date);
}

const dateTime = value => /^(\d{4}-\d\d-\d\d)[ T]((?:[01]\d|2[0-3]):[0-5]\d)(?=[:.]|$)/.exec(value || '');

function times(departure, arrival, query, kind) {
  const start = dateTime(departure), end = dateTime(arrival);
  if (!start || !end || start[1] !== query.day || `${end[1]} ${end[2]}` < `${start[1]} ${start[2]}`) return;
  const arrivalDayOffset = journeyDayOffset(query.day, end[1], 'arrivalDayOffset', 'rail');
  if (arrivalDayOffset === '') return;
  return { kind, day: query.day, departureTime: start[2], arrivalTime: end[2], arrivalDayOffset };
}

export async function lookupKtxTimes(record, { fetcher = globalThis.fetch, signal, now = Date.now() } = {}) {
  const query = queryFor(record);
  const today = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
  if (query.day < today) {
    const rows = await trainRows('travelerTrainRunInfo', query, fetcher, signal);
    const matches = station => rows.filter(row => ktxStation(row.stn_nm)?.korean === station);
    const starts = matches(query.from), ends = matches(query.to);
    if (starts.length === 1 && ends.length === 1 && Number(starts[0].trn_run_sn) < Number(ends[0].trn_run_sn)) {
      const actual = times(starts[0].trn_dptre_dt, ends[0].trn_arvl_dt, query, '实际到发');
      if (actual) return actual;
    }
  }
  const rows = await trainRows('travelerTrainRunPlan', query, fetcher, signal);
  const matches = rows.filter(row => ktxStation(row.dptre_stn_nm)?.korean === query.from && ktxStation(row.arvl_stn_nm)?.korean === query.to);
  if (matches.length === 1) return times(matches[0].trn_plan_dptre_dt, matches[0].trn_plan_arvl_dt, query, '计划时刻');
}

export const ktxLookupMarkup = `<section class="rail-lookup full-field" aria-label="Korail 时刻查询">
  <div class="rail-lookup-heading"><strong>Korail 时刻</strong><button class="button secondary small" type="button" data-ktx-lookup>查询 Korail</button></div>
  <p class="rail-lookup-status" data-ktx-status role="status"></p>
</section>`;

export function bindKtxLookup(form, { getRecord, canQuery, apply, onPending }) {
  const button = form.querySelector('[data-ktx-lookup]'), status = form.querySelector('[data-ktx-status]');
  let pending;
  const show = text => { status.textContent = text; };
  async function run(controller) {
    const timer = setTimeout(() => controller.abort('timeout'), 12_000);
    try {
      const record = getRecord();
      const initial = JSON.stringify(queryFor(record));
      show('正在查询 Korail…');
      const result = await lookupKtxTimes(record, { signal: controller.signal });
      if (!form.isConnected || !canQuery()) return;
      if (JSON.stringify(queryFor(getRecord())) !== initial) { show('行程已调整，请重新查询。'); return; }
      if (!result) { show('Korail 未找到当天符合乘坐区间的记录。'); return; }
      const current = getRecord(), changes = {}, labels = [];
      if (!current.departureTime) { changes.departureTime = result.departureTime; labels.push('出发时间'); }
      const hasArrivalDay = isDayOffset(current.arrivalDayOffset, 'arrivalDayOffset', 'rail');
      if ((!current.arrivalTime || current.arrivalTime === result.arrivalTime) &&
          (!hasArrivalDay || current.arrivalDayOffset === result.arrivalDayOffset)) {
        if (!hasArrivalDay) { changes.arrivalDayOffset = result.arrivalDayOffset; labels.push('到达日期'); }
        if (!current.arrivalTime) { changes.arrivalTime = result.arrivalTime; labels.push('到达时间'); }
      }
      const departure = current.departureTime || changes.departureTime;
      const arrival = current.arrivalTime || changes.arrivalTime;
      const invalid = (changes.arrivalDayOffset ?? current.arrivalDayOffset) === 0 && arrival && departure && arrival < departure;
      const label = `Korail ${result.kind} · ${result.day}`;
      const found = `${label} · ${result.departureTime} → ${result.arrivalDayOffset ? '+' + result.arrivalDayOffset + ' 天 ' : ''}${result.arrivalTime}`;
      if (labels.length && !invalid) apply(changes, { kind: 'korail', label, at: new Date().toISOString() });
      show(found + (invalid ? ' · 与已填时刻存在冲突' : labels.length ? ' · 已补全' + labels.join('、') : ' · 已有时刻保留'));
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
    button.removeEventListener('click', query);
    pending?.abort();
  };
}
