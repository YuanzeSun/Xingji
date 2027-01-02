import { calendarDate } from './journey-date.js';
import { ktxRange, ktxRideTimes, ktxService, normalizeKtxSchedule } from './ktx-rail.js';
import { ktxScheduleMarkup } from './rail-journey-ui.js';

function queryFor(record) {
  const day = calendarDate(record.departureDate);
  const service = ktxService(record.service);
  const range = ktxRange(record);
  if (!service || day.length !== 10 || !range) throw new Error('请填写车次、完整乘车日期和乘坐区间。');
  return { day, service, from: range.from.korean, to: range.to.korean };
}

async function trainRows({ day, service }, fetcher, signal) {
  const date = day.replaceAll('-', '');
  const number = service.slice(4).padStart(5, '0');
  const url = new URL('https://openapis.korail.com/samples/public/call/run/travelerTrainRunInfo');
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

export async function lookupKtxSchedule(record, { fetcher = globalThis.fetch, signal, now = Date.now() } = {}) {
  const query = queryFor(record);
  const today = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
  if (query.day >= today) throw new Error('Korail 实际运行记录最早次日可查。');
  const rows = await trainRows(query, fetcher, signal);
  if (!rows.length) return;
  rows.sort((a, b) => Number(a.trn_run_sn) - Number(b.trn_run_sn));
  if (rows[0].stop_se_cd !== '01' || rows.at(-1).stop_se_cd !== '05' ||
      rows.some((row, index) => Number(row.trn_run_sn) !== index + 1)) {
    throw new Error('Korail 返回的经停站不完整。');
  }
  const stops = rows.map(row => ({
    name: row.stn_nm, arrival: row.trn_arvl_dt?.slice(0, 16), departure: row.trn_dptre_dt?.slice(0, 16)
  }));
  return normalizeKtxSchedule(record, { service: query.service, day: query.day, line: rows[0].mrnt_nm, stops });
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
      if (JSON.stringify(current.ktxSchedule) !== JSON.stringify(schedule)) {
        const times = ktxRideTimes(current, schedule);
        if ((current.departureTime && !times.departureTime) || (current.arrivalTime && !times.arrivalTime)) {
          show('Korail 本次返回的区间时刻不完整，已保留原记录。');
          return;
        }
        apply({ ktxSchedule: schedule, ...times }, {
          kind: 'korail', label: `Korail 实际运行 · ${query.day}`, at: new Date().toISOString()
        });
        show(times.departureTime && times.arrivalTime ? '' : 'Korail 未提供完整的区间到发时间。');
      } else show('列车资料无变化');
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
