import {BOARDING_METADATA_LABELS,BOARDING_LOYALTY_FIELDS,BOARDING_BAGGAGE_FIELDS,hasOriginalBoardingCode} from './boarding-metadata.js';
import {boardingBaggageIndex,withBoardingBaggage} from './boarding-baggage.js';
import {FLIGHT_SHARED_FIELDS,flightTicketKey,prefillFlightTicket,sameTicketFlights} from './flight-ticket-shared.js';
import {takeField} from './record-merge-metadata.js';
import {boardingJourneyMarkup} from './boarding-details.js';
import {calendarDate,JOURNEY_DATE_FIELDS} from './journey-date.js';
import {ticketFieldLocked,refreshTicketFieldLocks} from './barcode-fields.js';
import {flightTimeWarnings, flightTimeZoneLabel} from './flight-times.js';
import {ACTUAL_FLIGHT_FIELDS, ACTUAL_FLIGHT_TIMES, DAY_OFFSET_FIELDS, FLIGHT_TIME_PAIRS, dayOffsetLabel, dayOffsets, isDayOffset} from './journey-days.js';
import {boardingGeneratorMarkup,refreshBoardingPassenger} from './boarding-code-generator.js';
import {fieldSourceBadge,hasFieldValue,isRailPointsRecord,markFieldSources,railImportFieldLocked,refreshFieldSources} from './field-sources.js';
import { bindIdentityInput, maskIdentity, printedIdentityHint } from './identity.js';
import {markManualFields,applyLookupValues,lookupContext,clearLookupValues,isLookupValue} from './lookup-values.js';
import { createArithmeticChallenge, arithmeticField, checkArithmeticAnswer } from './arithmetic-confirm.js';
import { archiveSelectionMarkup, reconcileSelection } from './archive-selection.js';
import { renderCodeData } from './barcode-data.js';
import { barcodePayloadMarkup } from './barcode-payload.js';
import { createRecord, validateRecord, deletionMarker, DEFAULT_RAIL_TEMPLATE, FIELDS, now, clone, formatDate } from './model.js';
import { PAPER_TICKET_NUMBERS, SUPPLEMENT_FIELDS, isElectronicRailReceipt, isKtxTicket, isRailReceiptTemplate, ticketTemplateChoices } from './rail-template.js';
import { buildKtxRoute, ktxMileage, ktxRange, ktxService, KTX_ZONE } from './ktx-rail.js';
import { bindKtxLookup, ktxLookupMarkup } from './ktx-lookup.js';
import { railRouteMatches } from './rail-route-snapshot.js';
import { hasRailQRCode, railTicketFaceCode } from './ticket-code.js';
import { fareLabel, POINTS_FARE_LABEL, RAIL_POINTS_FARE } from './ticket-fare.js';
import * as db from './db.js';
import { readSyncState, readResetState, activeBinding, sameArchiveBaseline, activateD1, bindRepository, signOutCloud, keepUnlinkedArchive, saveArchiveResetProgress, stageBackupRestore, stageTicket, stageTicketEdit, stageRecords, stageSettings, rejectPendingChange, discardRejectedChange, acknowledgeSync, adoptVerifiedArchive, replaceWithRemote } from './sync-state.js';
import { TicketImportReview } from './ticket-import-review.js';
import { sharedSettings, sameSettings, maskedKey, wasUnlinked } from './shared-settings.js';
import { watchAppUpdates } from './app-update.js';
import { isBrowserConnectorInstalled, supportsBrowserConnector } from './browser-connector.js';
import { archiveResetMarkup, prepareArchiveReset, createPairedReset, matchesResetPair, continuePairedReset } from './archive-reset.js';
import { ArchiveResetError, GitHubStore, synchronize } from './github.js';
import { D1Store, workerURL } from './d1.js';
import { fullBackup, readFullBackup } from './archive-backup.js';
import { bindArchivePair, backUpToGitHub, assertLinkTargets, hasCloudLink, pairedD1, pairedGitHub, publishCloudLink, sameGitHubAccount } from './archive-migration.js';
import { mapFlightResult, readRailInvoicePDF } from './importers.js';
import { railInvoiceDetails } from './rail-invoice.js';
import { ticketSVG, exportSVG, exportPNG } from './tickets.js';
import { ticketDetailsMarkup } from './ticket-details.js';
import { escape as e, selectOptions } from './html.js';
import { demoRecords } from './demo.js';
import { MARK_SHAPES, describeMarks } from './ticket-marks.js';
import { ticketCodeEditor, bindTicketCodeEditor } from './code-editor.js';
import { baggageTagScannerMarkup } from './baggage-tag-scanner.js';
import {ticketViewOptions,ticketViewControls,ticketViewEntries,visibleTicketCount,ticketCollection,appendTicketCollection,bindTicketViewControls} from './ticket-view.js';
import {mountTicketSpace} from './ticket-space.js';
import { requiredRecordFields, ticketRequiredMark, ticketFieldLabel, validateTicketForm, ticketFormFeedback } from './ticket-form.js';
import { seatClassField, bindSeatClassFields } from './seat-class-field.js';
import { seatField, bindSeatFields } from './seat-field.js';
import { bindDatePickers,dateControl,ticketDateField,bindTicketDates,readTicketDate,barcodeDateDay,departureReferenceHint } from './date-field.js';
import { flightLookupMarkup, bindFlightLookup } from './flight-lookup.js';
import { normalizeAircraftRegistration, setAircraftRegistration } from './aircraft.js';
import { bindRoutePreview, loadRouteMap, routePreviewMarkup } from './route-preview.js';
import { flightStopText } from './flight-stop.js';
import { bindFlightStopEditor, flightStopField } from './flight-stop-editor.js';
import { railLookupMarkup, railTimetableMarkup, bindRailLookup, railTrainsetField } from './rail-lookup.js';
import { RAIL_POINTS_PAGE, railPointsRange, readRailPoints, railPointsRecords } from './rail-points.js';
import { railJourneyMarkup, railMileageComparisonMarkup, railMileageSummary, railReferenceNotice } from './rail-journey-ui.js';
import { railJourneyMatches, railService } from './rail-journey.js';
import { openRailCamera } from './rail-camera.js';
import { parseScanText, railPhotoChanges } from './scan-engine.js';
import { normalizePlaces, resolvePlace } from './places.js';
import { flightEntryDraft, flightEntryRecord } from './flight-entry.js';
import { flightCarrierCode } from './flight-number.js';
import { airlineNameForCode } from './airline-codes.js';
import { bindAirportPicker } from './airport-picker.js';
import { bindStationPicker } from './station-picker.js';
import { isRefundReceipt, isJourneyRecord, flightLookupService, ticketService } from './record-kind.js';
import { bindUppercaseInputs } from './uppercase-input.js';
import { applyFlightMembership, applyProfileDefaults, applyTicketIdentity, matchingMembershipProgram, profileMembershipNumber } from './personal-profile.js';
import { personalProfilePanel, collectPersonalProfile, bindPersonalProfileForm, personalProfileSummary } from './personal-profile-form.js';
import { journeyCities } from './locations.js';
import { DEFAULT_SEARCH, searchOptions, searchTickets, clearSearchField } from './search.js';
import { searchPanel, searchChips, resultSummary, cityContextHTML, bindSearchHelp } from './search-panel.js';


const icons = {
  ticket: '<path d="M4 5h16v5a2 2 0 0 0 0 4v5H4v-5a2 2 0 0 0 0-4z"/><path d="M15 5v2m0 3v2m0 3v2m0 1v1"/>',
  train: '<rect x="5" y="3" width="14" height="16" rx="4"/><path d="M5 11h14M12 3v8M8 22l2-3m6 3-2-3M8 15h1m6 0h1"/>',
  plane: '<path d="m22 2-7 20-4-9-9-4zM22 2 11 13"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  cloud: '<path d="M6 17a4 4 0 1 1 1-8 6 6 0 0 1 11-2 5 5 0 0 1 0 10M9 17l3-3 3 3m-3-3v8"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 4v3"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 2M5 16a8 8 0 0 0 13 2"/>',
  trash: '<path d="M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-11v1"/>',
  map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/>',
  chart: '<path d="M4 3v17h17M7 14l4-5 4 3 5-7"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2.4 5.6L8 16l2.4-5.6L16 8Z"/>'
};
const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.ticket}</svg>`;
const labels = { ...BOARDING_METADATA_LABELS, flightStop: '经停机场', ...SUPPLEMENT_FIELDS, railPlatform:'上车站台', type: '交通方式', template: '票面样式', origin: '出发站 / 机场', destination: '到达站 / 机场', originCity: '出发城市', destinationCity: '到达城市', originCode: '出发站拼音 / 机场码', destinationCode: '到达站拼音 / 机场码', service: '车次 / 航班号', departureDate: '出发日期', departureTime: '出发时间', arrivalDayOffset: '到达日期', arrivalTime: '到达时间', departureZone: '出发地时区', arrivalZone: '到达地时区', passenger: '旅客姓名', identity: '证件号（身份证 / 护照）', carriage: '车厢', seat: '座位 / 铺位', seatClass: '席别 / 舱位', price: '票价（元）', orderNumber: '订单号', ticketNumber: '票号', saleCode: '底部售票码', issuer: '售票站', gate: '检票口 / 登机口', departureTerminal: '出发航站楼', arrivalTerminal: '到达航站楼', boardingTime: '登机时间', aircraft: '机型', railBureau: '担当路局', railModel: '车型', railTrainsets:'车组编号', railInvoice:'电子报销凭证资料', railPowerSupply:'供电制式', railMileage:'铁路里程（km）', flightTrack: '飞行航迹', flightDistance:'航程距离（km）', railRunner: '担当客运段', railCarOwner: '车辆归属单位', railJourney: '铁路行程资料', ktxSchedule: 'Korail 列车全程', aircraftRegistration: '飞机编号', pnr: '订座编号 PNR', provenance: '票面性质', deleted: '删除状态', ticketMarks: '票面标识', ticketCode: '条码', boardingCode: '机票条码' };
const imports = { task: null, backup: null, railPoints: null };
let importView = 0;
const state = { records: [], base: [], settings: sharedSettings(), settingsBase: sharedSettings(), flightKeyDraft: null, settingsError: '', page: 'archive', profileDraft: null, profileBase: null, profileDirty: false, profileError: '', filters: searchOptions(), filterOpen: false, mapView: { layers: ['airway', 'railway'], year: 'all' }, limit: 48, showDemo: false, config: null, syncMeta: { verified: false, pending: false, head: '', revision: 0 }, connectionStatus: 'checking', saving: false, syncing: false, lastSync: null, syncMessage: '', resetRequest: null, resetting: false, flightYear: String(new Date().getFullYear()), flightResultYear: null, flightResult: null };
const samples = demoRecords();
const ticketView=ticketViewOptions();
const archiveIsSpace=()=>ticketView.mode==='space';
let ticketSpaceCleanup=null;
let mapCleanup = null, mapEpoch = 0;
let statisticsCleanup = null;
let playgroundCleanup = null;
let flightLookupCleanup = null, railLookupCleanup = null;
const statisticsView = {};
let routeMapCleanup = null;
let codeCleanup = null, railCameraCleanup = null, exportCleanup = null, searchTimer, renderedRecords = '', renderedSettings = '', composing = false, deferredRender = false;
let editor = null, syncTimer, syncPromise, syncAbort, authEpoch = 0, syncFailures = 0, localFileURL = null, installPrompt, modalFocus;
const root = document.querySelector('#app');
const modalRoot = document.querySelector('#modal-root');
const live = () => (state.showDemo ? samples : state.records).filter(r => !r.deleted);
async function setDemoMode(enabled) {
  if (enabled === state.showDemo) return;
  if (enabled && (editor?.imported || modalRoot.querySelector('[data-backup-restore]')) && !closeModal()) return;
  advanceImportView();
  archiveSelected.clear();
  await db.set('showDemo', enabled);
  state.showDemo = enabled;
}
let credentials = { github: '', d1: '' };
let backupRestoreOffer = null, githubBackupReceipt = null;
const token = () => credentials.github;
const d1Token = () => credentials.d1;
const cloudToken = () => state.d1 ? d1Token() : token();
const hasCloud = () => !!(state.d1?.id || state.config?.id);
const withCloudLock = action => navigator.locks?.request ? navigator.locks.request('xingji-archive-connection', action) : action();
const flightKey = () => state.settings.flightMcpKey;
function toast(message, error = false) {
  const target = document.querySelector('#toast-root');
  if (!target) return;
  const el = document.createElement('div'); el.className = `toast ${error ? 'error' : ''}`; el.setAttribute('role', error ? 'alert' : 'status'); el.innerHTML = icon(error ? 'info' : 'check') + `<span>${e(message)}</span>`;
  target.append(el); setTimeout(() => el.remove(), error ? 8000 : 4200);
}
function fail(error) { console.error(error?.message || error); toast(error?.message || '操作未完成，请重试', true); }
function download(data, name, type = 'application/json;charset=utf-8') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function fileName(r) { return `${calendarDate(r.departureDate) || '未定日期'}_${ticketService(r) || '票据'}_${r.origin}-${r.destination}`.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_'); }
const channel = window.BroadcastChannel ? new window.BroadcastChannel('xingji-cloud-state') : null;
const canVerifyArchiveWrite = () => !!(!state.showDemo && !state.resetting && !state.archiveResetProgress &&
  hasCloud() && state.syncMeta.verified && cloudToken() && !state.connecting);
const canWrite = () => canVerifyArchiveWrite() && navigator.onLine &&
  (state.syncMeta.pending ? !!state.syncMeta.rejection && state.connectionStatus === 'rejected' && !state.syncing
    : state.connectionStatus === 'online');
const canRetryEditorSave = () => !!editor && canVerifyArchiveWrite() && !state.syncMeta.pending && !state.resetRequest &&
  isArchiveContext(editor.context) &&
  (state.connectionStatus === 'offline' || (state.connectionStatus === 'online' && !navigator.onLine));

const canMigrateFields = () => hasCloud() && cloudToken() && navigator.onLine && !state.showDemo && !state.saving &&
  !state.syncing && !state.connecting && !state.resetting && !state.archiveResetProgress && !state.githubBackingUp && !state.syncMeta.pending;

function useSnapshot(snapshot) {
  const context = archiveContext();
  if (snapshot.credentials) {
    credentials = snapshot.credentials;
    githubBackupReceipt = snapshot.githubBackupReceipt;
  }
  state.records = snapshot.records; state.base = snapshot.base; state.settings = snapshot.settings; state.settingsBase = snapshot.settingsBase; state.config = snapshot.config; state.d1 = snapshot.d1; state.syncMeta = snapshot.meta; state.lastSync = snapshot.lastSync;
  const resetStarted = !state.archiveResetProgress && snapshot.archiveResetProgress;
  state.archiveResetProgress = snapshot.archiveResetProgress;
  if (resetStarted) invalidateCloudSession();
  if (!isArchiveContext(context)) clearImportedWork();
  if (backupRestoreOffer && (!isArchiveContext(backupRestoreOffer) ||
      (!state.syncMeta.pending && !missingBackupConnection(backupRestoreOffer.connections)))) backupRestoreOffer = null;
}
const announce = (changes = {}) => channel?.postMessage(changes);
function freezeForm(form, pendingLabel) {
  const button = form.querySelector('[type="submit"]'), originalLabel = button?.innerHTML;
  if (pendingLabel) {
    form.dataset.pending = 'true'; form.setAttribute('aria-busy', 'true');
    if (button) button.innerHTML = icon('refresh', 'spin') + pendingLabel;
  }
  const controls = [...form.querySelectorAll('input,select,textarea,button')].map(input => [input, input.disabled]);
  controls.forEach(([input]) => { input.disabled = true; });
  return () => {
    controls.forEach(([input, disabled]) => { input.disabled = disabled; });
    if (pendingLabel) {
      delete form.dataset.pending; form.removeAttribute('aria-busy');
      if (button) button.innerHTML = originalLabel;
    }
  };
}

async function verifyBeforeWrite(message) {
  if (state.syncMeta.rejection && canWrite()) return;
  if (!await doSync() || !canWrite()) throw new Error(message);
}
async function persist(records, { backupSettings, ticket, original, decision, sharedEdits } = {}) {
  if (state.saving || !(canWrite() || (ticket && canRetryEditorSave()))) {
    throw new Error('当前不能修改票据，请先完成云端核对');
  }
  const expected = { records: clone(state.records), settings: clone(state.settings) };
  const context = archiveContext();
  state.saving = true;
  try {
    await verifyBeforeWrite('云端尚未核对成功，修改未提交。请保留当前输入，连接恢复后重试。');
    if (!isArchiveContext(context)) throw new Error('票库已变化，请重新打开后核对。');
    const staged = await withCloudLock(() => {
      if (original) return stageTicketEdit(original, ticket, context, sharedEdits);
      if (ticket) return stageTicket(ticket, context, decision, sharedEdits);
      if (backupSettings) return stageBackupRestore(records, expected.settings, backupSettings, context);
      return stageRecords(expected.records, records, context);
    });
    useSnapshot(staged);
    announce();
    await doSync();
    return staged;
  } finally { state.saving = false; render(); }
}
function savedMessage(message = '票据已同步') {
  if (state.syncMeta.rejection) return '本机修改已保留，云端拒绝了这次提交';
  return state.syncMeta.pending ? '已保存本机，等待云端确认' : message;
}
function queueSync(delay) {
  clearTimeout(syncTimer);
  if (state.resetting || state.archiveResetProgress || !state.syncMeta.pending || state.syncMeta.rejection || !cloudToken() || document.visibilityState === 'hidden') return;
  syncTimer = setTimeout(() => doSync(), delay);
  syncTimer.unref?.();
}
function syncLabel() {
  if (!hasCloud()) return '需要连接云端';
  if (state.archiveResetProgress) return '等待继续重置 · 只读';
  if (state.syncing) return '正在核对云端…';
  if (state.connectionStatus === 'conflict') return '有冲突待处理 · 只读';
  if (state.syncMeta.rejection) return '云端拒绝提交';
  if (state.syncMeta.pending) return '等待云端同步 · 只读';
  return canWrite() ? '已同步' : '缓存只读';
}
const bothClouds = () => !!(state.config?.id && state.d1?.id);
const firstBindingHelp = '首次绑定时，选择保留哪边的票库，并覆盖另一边。绑定后由 D1 日常同步，GitHub 可手动备份。';
function connectionForm() {
  const draft = state.connectionDraft, config = state.config || draft || {}, bound = !!state.config?.id;
  if (token()) {
    const exit = bothClouds() ? '' : '<div class="button-row"><button class="text-button" type="button" data-action="disconnect">退出 GitHub</button></div>';
    return `<p class="body-copy">${e(config.owner)}/${e(config.repo)}</p>${exit}`;
  }
  const label = bound ? '重新登录 GitHub' : state.d1 ? '绑定为备份仓库' : '连接并同步';
  return `<form id="github-form"><div class="form-grid"><label class="field"><span>GitHub用户名</span><input name="owner" value="${e(config.owner)}" ${bound ? 'readonly' : ''} required autocomplete="off" /></label><label class="field"><span>私有仓库名</span><input name="repo" value="${e(config.repo)}" ${bound ? 'readonly' : ''} required autocomplete="off" /></label></div><label class="field"><span>访问凭证</span><input type="password" name="token" value="${e(draft?.token ?? token())}" autocomplete="off" required /></label><div class="button-row"><button class="button primary" type="submit" ${state.syncing || state.connecting ? 'disabled' : ''}>${label}</button></div></form><div class="setup-help">${state.d1 && !bound ? `<p>${firstBindingHelp}</p>` : ''}<p>创建 GitHub 私有仓库并勾选添加 README。创建细粒度访问凭证时，仅授权该仓库，并将 Contents 设为 Read and write。</p><p><a href="https://github.com/new" target="_blank" rel="noopener noreferrer">创建私有仓库 ↗</a><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">创建访问凭证 ↗</a></p></div>`;
}
function captureConnectionDraft(form) {
  state.connectionDraft = { ...state.connectionDraft, owner: form.elements.owner.value, repo: form.elements.repo.value, token: form.elements.token.value };
}
function d1ConnectionPanel({ grouped = false } = {}) {
  const draft = state.d1Draft, bound = !!state.d1;
  const heading = grouped ? 'h3' : 'h2';
  const help = bothClouds()
    ? '两边绑定后，新增和修改都保存到 D1。点击「立即备份到 GitHub」才会用 D1 的当前数据更新 GitHub。换设备时，登录任一账号都会打开同一份 D1 票库。'
    : !bound && state.config ? firstBindingHelp
    : !bound ? '部署行迹 Worker 后，填写 Worker 地址和访问凭证。' : '';
  const exit = bothClouds() ? '' : '<div class="button-row"><button class="text-button" type="button" data-action="disconnect-d1">退出 D1</button></div>';
  const controls = d1Token()
    ? `<p class="body-copy">${e(state.d1?.url)}</p>${exit}`
    : `<form id="d1-form"><label class="field"><span>Worker 地址</span><input type="url" name="url" placeholder="https://your-archive.workers.dev" value="${e(state.d1?.url ?? draft?.url)}" ${bound ? 'readonly' : ''} required autocomplete="off" /></label><label class="field"><span>访问凭证</span><input type="password" name="token" value="${e(draft?.token)}" required autocomplete="off" /></label><p class="form-error" role="alert">${e(state.d1Error)}</p><div class="button-row"><button class="button primary" type="submit" ${state.syncing || state.connecting ? 'disabled' : ''}>${bound ? '重新登录 D1' : '连接 D1'}</button></div></form>`;
  return `<section class="${grouped ? 'settings-provider' : 'panel'}"><div class="panel-heading"><span class="panel-icon">${icon('database')}</span><div><${heading}>Cloudflare D1</${heading}><p data-d1-cloud-label>${bound ? e(syncLabel()) : '可作为主票库'}</p></div></div>${controls}<div class="setup-help">${help ? `<p>${help}</p>` : ''}<p><a href="https://github.com/YuanzeSun/Xingji/blob/main/docs/cloudflare-d1.md" target="_blank" rel="noopener noreferrer">D1 部署 ↗</a></p></div></section>`;
}
function githubBackupPair(d1, config) {
  return JSON.stringify([activeBinding({ d1 }), config.id, config.branch]);
}
function githubBackupLabel() {
  const receipt = githubBackupReceipt;
  if (!receipt || !state.d1 || !state.config || receipt.pair !== githubBackupPair(state.d1, state.config) ||
      receipt.generation !== (state.syncMeta.generation || '')) return '';
  const date = new Date(receipt.at).toLocaleString('zh-CN', { hour12: false });
  const updatedSinceBackup = state.lastSync > receipt.at && receipt.head !== state.syncMeta.head;
  return '本机上次确认备份 · ' + date + (updatedSinceBackup ? ' · D1 已更新，可再次备份' : '');
}
function githubExtras() {
  if (!state.d1 || !state.config) return '';
  return `<p data-github-backup-status class="import-status" role="status">${e(githubBackupLabel())}</p><div class="button-row"><button class="button secondary" data-action="backup-github" ${!canWrite() || state.syncMeta.pending || !token() || state.saving || state.githubBackingUp ? 'disabled' : ''}>${state.githubBackingUp ? '正在备份…' : '立即备份到 GitHub'}</button></div>`;
}
function cloudActions() {
  if (!hasCloud()) return '';
  const exit = bothClouds() ? '<button class="button danger" type="button" data-action="disconnect-all">退出登录</button>' : '';
  const help = exit ? '<p class="import-status">退出登录会同时退出两个账号并清除本机缓存，云端票据和关联仍会保留。要分开使用，请在「重置仓库」勾选「同时解除关联」。这会清空两边的票据，并让你选择本机继续使用哪边。</p>' : '';
  return `<div class="button-row">${exit}<button class="button danger" data-action="reset-repository">${state.archiveResetProgress ? '继续重置' : '重置仓库'}</button></div>${help}`;
}
const webVersion = typeof XINGJI_WEB_VERSION === 'string' ? XINGJI_WEB_VERSION : '开发版';
const versionMarkup = () => `<span class="web-version" data-web-version title="Web 版本">${e(webVersion)}</span>`;
function authorCredit(className) {
  return `<span class="author-credit ${className}"><a href="https://github.com/YuanzeSun" target="_blank" rel="noopener noreferrer">by @YuanzeSun</a></span>`;
}
function pageFooter(lead = '<span>行迹</span>') {
  return `<footer class="page-footer">${lead}${authorCredit('footer-credit')}</footer>`;
}
function demoToggle() {
  return `<label class="demo-toggle"><input type="checkbox" role="switch" id="demo-toggle" ${state.showDemo ? 'checked' : ''} />示例模式</label>`;
}
function guestDemoNotice() {
  if(!state.showDemo || (hasCloud() && state.syncMeta.verified))return '';
  return `<section class="guest-demo-notice" aria-label="示例模式提示"><div>${icon('info')}<p>正在体验<strong>示例模式</strong>，登录后即可开始记录自己的旅程。</p></div><button type="button" class="button primary" data-action="exit-demo">退出示例并登录${icon('arrow')}</button></section>`;
}
function connectionPage() {
  return `<main class="cloud-setup"><div class="cloud-setup-brand">${icon('ticket')} 行迹 ${versionMarkup()}</div><section class="guest-demo-entry" aria-labelledby="guest-demo-title"><div class="guest-demo-heading">${icon('ticket')}<strong id="guest-demo-title">体验示例模式</strong></div><p>直接浏览示例票据与行程。</p><button type="button" class="button primary" data-action="enter-demo">进入示例模式${icon('arrow')}</button></section>${d1ConnectionPanel()}<section class="panel"><h1>连接 GitHub</h1><p class="cloud-setup-description">GitHub 和 D1 都可单独使用。若两个账号已绑定，登录任一账号即可恢复两个连接，并从 D1 读取主票库。</p>${connectionForm()}<p class="form-error" role="alert">${e(state.githubError || (!state.d1 && state.syncMessage) || '')}</p>${githubExtras()}${state.records.some(r => !r.deleted) ? '<button class="text-button" data-action="backup">导出本机票据</button>' : ''}</section>${hasCloud() ? archiveMigrationPanel() : ''}${cloudActions()}${pageFooter()}</main>`;
}
function connectionNotice() {
  if (!state.showDemo && state.archiveResetProgress) return '<div class="connection-notice" role="status"><div><strong>上次仓库重置尚未完成</strong></div><button class="button secondary small" data-action="resume-archive-reset">继续重置</button></div>';
  if (state.showDemo || canWrite() && !state.syncMeta.pending) return '';
  if (state.syncMeta.rejection && !state.d1Replacement && !state.resetRequest && state.connectionStatus !== 'conflict') {
    const disabled = state.syncing || state.saving ? 'disabled' : '';
    return `<div class="connection-notice rejected-change" role="status"><div><strong>云端拒绝了这次提交</strong>
    <span>${e(state.syncMeta.rejection)}</span><span>本机已保留修改，可修正后保存，或撤回待同步修改。</span></div>
    <div class="button-row"><button class="button secondary small" data-action="backup">导出当前备份</button>
    <button class="button secondary small" data-action="discard-rejected-change" ${disabled}>撤回待同步修改</button>
    <button class="button secondary small" data-action="sync" ${disabled}>重试同步</button></div></div>`;
  }
  const label = state.connectionStatus === 'conflict' ? '云端与本机有修改需要选择' : state.syncMeta.pending ? '本机修改等待云端确认，当前仅可查看缓存' : state.syncing ? '正在核对云端，当前仅可查看缓存' : '当前仅可查看本地缓存';
  const time = state.lastSync ? '上次同步：' + new Date(state.lastSync).toLocaleString('zh-CN', { hour12: false }) : '';
  const reset = state.d1Replacement ? '<button class="button danger small" data-action="adopt-d1">采用 D1 新票库</button>' : state.resetRequest ? '<button class="button danger small" data-action="reset-archive">重置票库</button>' : '';
  return `<div class="connection-notice" role="status"><div><strong>${label}</strong>${time ? `<span>${e(time)}</span>` : ''}${state.syncMessage ? `<span>${e(state.syncMessage)}</span>` : ''}</div>${reset}<button class="button secondary small" data-action="${state.connectionStatus === 'conflict' ? 'review-conflicts' : 'sync'}">${state.connectionStatus === 'conflict' ? '处理冲突' : '重新连接'}</button></div>`;
}
function applyAccessPolicy() {
  for (const button of document.querySelectorAll('[data-action="new"],[data-action="edit"],[data-action="delete"]')) button.disabled = !canWrite() || state.saving || state.showDemo;
  for (const button of document.querySelectorAll('[data-action="import-json"]')) button.disabled = !canWrite() || state.saving || !!imports.task;
  for (const button of root.querySelectorAll('[data-action="migrate-fields"]')) button.disabled = !canMigrateFields();
  const batchDelete = document.querySelector('[data-action="delete-selected"]'); if (batchDelete) batchDelete.disabled = !canWrite() || state.saving || state.showDemo;
  for (const input of document.querySelectorAll('[data-setting-control]')) input.disabled = !canWrite() || state.saving;
  const refresh = document.querySelector('[data-action="flight-refresh"]'); if (refresh) refresh.disabled = !flightKey() || imports.task?.kind === 'flight' || !navigator.onLine || (state.flightKeyDraft !== null && state.flightKeyDraft.trim() !== flightKey());
  const flightYear = document.querySelector('#flight-year'); if (flightYear) flightYear.disabled = imports.task?.kind === 'flight';
  for (const button of document.querySelectorAll('[data-action="rail-points"],[data-action="rail-points-trip"],#rail-points-form [type="submit"]')) {
    button.disabled = !canWrite() || state.saving || !!imports.task || !navigator.onLine;
  }
  if (!canWrite()) stopRailCamera();
  const form = document.querySelector('#editor-form');
  if (!form || form.dataset.pending) return;
  const writable = canWrite();
  const submit = form.querySelector('[type="submit"]');
  const canSave = writable || canRetryEditorSave();
  for (const input of form.querySelectorAll('input,select,textarea,button:not([data-action="close-modal"])')) {
    if (!(input === submit ? canSave : writable)) { if (!input.hasAttribute('data-readonly-disabled')) input.dataset.readonlyDisabled = String(input.disabled); input.disabled = true; }
    else if (input.hasAttribute('data-readonly-disabled')) { input.disabled = input.dataset.readonlyDisabled === 'true'; delete input.dataset.readonlyDisabled; }
  }
  if (editor) refreshRailReceipt(form, editor);
}
function nav() {
  const items = [['archive', 'ticket', '我的票据', '票夹'], ['map', 'map', '行程地图', '地图'], ['statistics', 'chart', '数据统计', '统计'], ['playground', 'compass', '游乐场', '游乐场'], ['data', 'database', '数据与同步', '同步']].filter(([id])=>!state.showDemo || id !== 'data');
  const count=live().length;
  return `<aside class="sidebar"><a class="brand" href="#archive" aria-label="行迹首页"><span class="brand-symbol">${icon('ticket')}</span><span class="brand-name">行迹<small>${versionMarkup()}</small></span></a><div class="nav-label">票据存档</div><nav aria-label="主要导航">${items.map(([id, i, text, short]) => `<button aria-label="${text}${id === 'archive' ? ' ' + count : ''}" data-action="navigate" data-page="${id}" class="nav-item ${state.page === id ? 'active' : ''}" ${state.page === id ? 'aria-current="page"' : ''}>${icon(i)}<span class="nav-desktop-text">${text}</span><span class="nav-mobile-text" aria-hidden="true">${short}</span>${id === 'archive' ? `<span class="nav-count">${count}</span>` : ''}</button>`).join('')}</nav><div class="sidebar-bottom"><div class="private-note">${state.showDemo ? '' : icon('lock')+'<span>'+(state.d1?'D1':'GitHub')+' 云同步</span>'}</div>${authorCredit('sidebar-credit')}</div></aside>`;
}
function header(title, subtitle, actions = '', archive = false) {
  const syncButton=className=>state.showDemo ? '' : `<button class="sync-button ${className}" data-action="sync" title="${e(syncLabel())}">${icon(state.syncing ? 'refresh' : 'cloud', state.syncing ? 'spin' : '')}<span>${e(syncLabel())}</span></button>`;
  return `<div class="mobile-brand"><a href="#archive">${icon('ticket')} 行迹 ${versionMarkup()}</a>${syncButton('')}</div><header class="page-header${archive ? ' archive-header' : ''}"><div><h1>${title}</h1>${subtitle ? '<p class="subtitle">' + subtitle + '</p>' : ''}</div><div class="header-actions">${syncButton('desktop-sync')}${demoToggle()}${actions}</div></header>`;
}
const archiveSelected = new Set();
function ticketArtwork(records, allRecords) {
  if (!records.some(record => record.type === 'flight')) return records;
  const index = boardingBaggageIndex(allRecords);
  return records.map(record => {
    const artwork = withBoardingBaggage(record, index);
    if (artwork.stackedFlights) artwork.stackedFlights = artwork.stackedFlights.map(leg => withBoardingBaggage(leg, index));
    return artwork;
  });
}
function selectedArchiveRecords() {
  const result = searchTickets(live(), state.filters);
  return reconcileSelection(archiveSelected, result.error ? [] : result.records);
}
function refreshArchiveSelection(result = searchTickets(live(), state.filters)) {
  const container = document.querySelector('#archive-selection');
  if (!container) return;
  if(archiveIsSpace()){container.replaceChildren();return;}
  container.innerHTML = archiveSelectionMarkup(result, archiveSelected, { canDelete:canWrite() && !state.showDemo && !state.saving });
  const all = container.querySelector('[data-archive-select-all]');
  all.indeterminate = archiveSelected.size > 0 && archiveSelected.size < result.records.length;
  for (const input of document.querySelectorAll('[data-archive-select]')) {
    input.checked = archiveSelected.has(input.dataset.archiveSelect);
    input.closest('.ticket-stack-leg,.ticket-card,.timeline-ticket').classList.toggle('is-selected', input.checked);
  }
}
function exportScope() {
  return { context: archiveContext(), view: importView, demo: state.showDemo };
}
async function currentExport(scope) {
  const sameView = () => root.isConnected && scope.view === importView && scope.demo === state.showDemo;
  return sameView() && (scope.demo || await currentArchive(scope.context)) && sameView();
}
async function exportArchiveSelection(format) {
  const scope = exportScope();
  const records = clone(ticketArtwork(selectedArchiveRecords(), live()));
  if (!records.length) return;
  const { exportDialog, bindExportDialog } = await import('./export-dialog.js');
  if (!await currentExport(scope) || modalRoot.querySelector('dialog')) return;
  openModal(modalHead(format === 'pdf' ? '导出纪念册' : '逐个导出', '已选择 ' + records.length + ' 张票据') + exportDialog(records, { format }));
  const dialog = modalRoot.querySelector('dialog');
  exportCleanup = bindExportDialog(dialog, records, { async download(data, name, signal) {
    if (!await currentExport(scope) || !dialog.isConnected || signal?.aborted) return false;
    download(data, name);
    return true;
  } });
}
async function exportSingleTicket(button, format) {
  const scope = exportScope(), record = findRecord(button.dataset.id);
  if (!record) return;
  button.disabled = true;
  toast(format === 'svg' ? '正在准备包含字体的票面…' : '正在生成高清票面…');
  try {
    const [artwork] = ticketArtwork([record], live());
    const data = await (format === 'svg' ? exportSVG(artwork) : exportPNG(artwork));
    if (await currentExport(scope) && button.isConnected) {
      download(data, fileName(record) + '.' + format, format === 'svg' ? 'image/svg+xml;charset=utf-8' : 'image/png');
    }
  } catch (error) {
    if (await currentExport(scope) && button.isConnected) throw error;
  } finally { button.disabled = false; }
}
function archivePage() {
  const rs = live(), cities = journeyCities(rs);
  const result = searchTickets(rs, state.filters);
  reconcileSelection(archiveSelected,result.error ? [] : result.records);
  const railCount = rs.filter(r => isJourneyRecord(r) && r.type === 'rail').length, flightCount = rs.filter(r => isJourneyRecord(r) && r.type === 'flight').length;
  const entry = state.showDemo ? '' : `<div class="archive-entry-actions"><button type="button" class="button primary" data-action="new" data-type="rail">${icon('train')}录入火车</button><button type="button" class="button primary" data-action="new" data-type="flight">${icon('plane')}录入机票</button></div>`;
  const intro = header('我的票据', '', entry, true);
  const demo = guestDemoNotice() || (state.showDemo ? `<div class="demo-banner">${icon('info')}<span><strong>示例数据</strong> · 虚构记录</span><button data-action="exit-demo">${hasCloud() && state.syncMeta.verified ? '返回我的票据' : '退出示例模式'} ${icon('arrow')}</button></div>` : '');
  const stats = `<section class="stats" aria-label="票夹概览"><div><span class="stat-label">${icon('ticket')}票据总数</span><strong>${rs.length}<small>张${state.showDemo ? '示例' : ''}</small></strong></div><div><span class="stat-label">${icon('train')}火车票</span><strong>${railCount}<small>程</small></strong></div><div><span class="stat-label">${icon('plane')}机票</span><strong>${flightCount}<small>程</small></strong></div><div><span class="stat-label">${icon('map')}涉及城市</span><strong>${cities.length}<small>城</small></strong></div></section>`;
  return intro + demo + stats + searchPanel(rs, state.filters, result, { open: state.filterOpen, cities }) + ticketViewControls(ticketView) + '<div id="archive-selection">' + (archiveIsSpace() ? '' : archiveSelectionMarkup(result, archiveSelected, { canDelete:canWrite() && !state.showDemo && !state.saving })) + '</div><section id="search-results" aria-label="票据总数">' + searchResults(rs, result) + '</section>' + pageFooter('<span id="archive-match-count">' + (state.showDemo ? '示例' : '私人') + '票夹 · ' + result.records.length + ' 张票据</span>');
}
function searchResults(rs, result) {
  const visible = result.records;
  if (result.error) return '<div class="empty-state"><h2>请调整筛选条件</h2><p>检查上方日期或票价范围后，结果会自动更新。</p></div>';
  const view = ticketView, entries = ticketViewEntries(visible, view);
  const rows = archiveIsSpace() ? entries : entries.slice(0, state.limit);
  const collection=ticketCollection(view.mode === 'grid' ? ticketArtwork(rows, rs) : rows,view,{icon,selected:archiveSelected,sort:state.filters.sort});
  if (visible.length) return collection + (!archiveIsSpace() && entries.length > state.limit ? `<div class="load-more"><button class="button secondary" data-action="load-more">继续翻看 · 已显示 ${visibleTicketCount(rows)} / ${visible.length} 张</button></div>` : '');
  const empty = rs.length ? '<h2>还没有匹配的票据</h2><p>试试减少条件，或查找其他路线、旅客与日期。</p>' : '<h2>暂无票据</h2>';
  return `<div class="empty-state">${icon('ticket')}${empty}</div>`;
}
function refreshSearch() {
  clearTimeout(searchTimer);
  searchTimer = null;
  if (state.page !== 'archive') return;
  ticketSpaceCleanup?.();ticketSpaceCleanup=null;
  const rs = live(), result = searchTickets(rs, state.filters);
  reconcileSelection(archiveSelected, result.error ? [] : result.records);
  document.querySelector('#search-results').innerHTML = searchResults(rs, result);
  document.querySelector('#search-chips').innerHTML = searchChips(state.filters);
  const cityContext = document.querySelector('#city-context'); if (cityContext) cityContext.innerHTML = cityContextHTML(rs, state.filters);
  document.querySelector('#search-result-count').textContent = resultSummary(result, rs.length);
  const error = document.querySelector('#search-error'); error.textContent = result.error; error.hidden = !result.error;
  refreshArchiveSelection(result);
  document.querySelector('#archive-match-count').textContent = (state.showDemo ? '示例' : '私人') + '票夹 · ' + result.records.length + ' 张票据';
  mountCollectionSpace();
}
function updateSearch(key, value, immediate = false) {
  if (!Object.hasOwn(DEFAULT_SEARCH, key)) return;
  state.filters = searchOptions({ ...state.filters, [key]: value }); state.limit = 48;
  const hasRoute = ['originCity', 'destinationCity', 'origin', 'destination'].some(key => state.filters[key]);
  if (!hasRoute) state.filters.bothDirections = false;
  const reverse = document.querySelector('#search-bothDirections'); if (reverse) { reverse.disabled = !hasRoute; reverse.checked = state.filters.bothDirections; }
  for (const field of ['minPrice', 'maxPrice', 'sort']) {
    if (field === key) continue;
    const control = document.querySelector('#search-' + field); if (control) control.value = state.filters[field];
  }
  clearTimeout(searchTimer); if (immediate) refreshSearch(); else searchTimer = setTimeout(refreshSearch, 140);
}

function newPersonalRecord(type) {
  const values = applyProfileDefaults({
    type, template: type === 'flight' ? 'air-boarding-pass' : DEFAULT_RAIL_TEMPLATE
  }, state.settings.profile);
  markFieldSources(values, ['type', 'template'], 'default');
  return createRecord(values);
}
function railReceiptControls() {
  return `<section class="editor-extra full-field rail-receipt-entry" data-rail-receipt-entry>
    <button type="button" class="button small secondary" data-rail-receipt>识别电子报销凭证录入</button>
    <input type="file" accept=".pdf,application/pdf" data-rail-receipt-file hidden />
    <p class="fine-print" data-rail-receipt-status role="status"></p>
  </section>`;
}

function refreshRailReceipt(form, activeEditor) {
  const button = form.querySelector('[data-rail-receipt]');
  if (!button) return;
  const locked = hasRailQRCode(activeEditor.draft) || isRailPointsRecord(activeEditor.draft);
  form.querySelector('[data-rail-receipt-file]').disabled = locked || !canWrite();
  button.disabled = locked || !!activeEditor.receiptPending || !!activeEditor.railPhotoPending || !canWrite();
}

function bindRailReceipt(form, activeEditor) {
  const button = form.querySelector('[data-rail-receipt]');
  if (!button) return;
  const file = form.querySelector('[data-rail-receipt-file]');
  const status = form.querySelector('[data-rail-receipt-status]');
  const { draft, context, imported, original } = activeEditor;
  const current = () => form.isConnected && editor === activeEditor && !form.dataset.pending &&
    canWrite() && isArchiveContext(context) && !hasRailQRCode(draft) && !isRailPointsRecord(draft);

  refreshRailReceipt(form, activeEditor);
  button.addEventListener('click', () => { if (current()) file.click(); });
  file.addEventListener('change', async () => {
    const selected = file.files?.[0];
    file.value = '';
    if (!selected || button.disabled || !current()) return;
    if (!/\.pdf$/i.test(selected.name)) {
      status.textContent = '请选择 PDF 格式的电子报销凭证';
      return;
    }
    if (selected.size > 50 * 1024 * 1024) {
      status.textContent = 'PDF 超过 50 MB';
      return;
    }
    const view = importView;
    const active = () => view === importView && current();
    activeEditor.receiptPending = true;
    stopRailCamera();
    refreshRailReceipt(form, activeEditor);
    status.textContent = '正在读取 PDF…';
    try {
      const { record, identityHint } = await readRailInvoicePDF(selected);
      if (!active()) return;
      if (activeEditor.editingSaved && isRefundReceipt(draft) !== isRefundReceipt(record)) {
        throw new Error('乘车凭证和退票费凭证需分别录入');
      }
      const changes = Object.fromEntries(Object.entries(record.fieldSources).filter(([key, kind]) =>
        kind === 'pdf' && FIELDS.includes(key) && !['type', 'template', 'provenance'].includes(key) && hasFieldValue(record[key])
      ).map(([key]) => [key, record[key]]));
      if (activeEditor.serviceFixed && changes.service) {
        if (railService(changes.service) !== railService(draft.service)) throw new Error('凭证车次与已保存车次不符，未填入');
        changes.service = draft.service;
      }
      for (const side of ['origin', 'destination']) {
        if (changes[side] && !Object.hasOwn(changes, side + 'Code')) changes[side + 'Code'] = '';
      }
      if (changes.railStanding) changes.seat = '';
      else if (changes.seat) changes.railStanding = false;
      const fields = Object.keys(changes);
      if (!fields.length) throw new Error('没有可填入的行程字段');
      const next = { ...draft, template: record.template, lookupValues: { ...draft.lookupValues } };
      if (lookupContext(draft) !== lookupContext({ ...next, ...changes })) clearLookupValues(next);
      Object.assign(next, changes);
      for (const key of fields) delete next.lookupValues[key];
      next.lockedFields = [...new Set([...next.lockedFields, ...fields])].sort();
      markFieldSources(next, fields, 'pdf');
      markFieldSources(next, JOURNEY_DATE_FIELDS.filter(key => changes[key]).map(key => key + 'Year'), 'pdf');
      applyTicketIdentity(next, identityHint, state.settings.profile, 'pdf');
      if (!draft.sources.some(item => item.kind === 'pdf' && item.label === '电子报销凭证')) next.sources = [...draft.sources, ...record.sources];
      const returnFocus = modalFocus;
      editRecord(next, { imported, preserve: true, original });
      modalFocus = returnFocus;
      const updatedForm = modalRoot.querySelector('#editor-form');
      updatedForm.querySelector('[data-rail-receipt-status]').textContent = '已填入，PDF 字段已锁定。';
      updatedForm.querySelector('[data-rail-receipt]').focus({ preventScroll: true });
    } catch (error) {
      if (active()) status.textContent = error.message || '读取 PDF 失败，请重试';
    } finally {
      activeEditor.receiptPending = false;
      if (form.isConnected) {
        if (status.textContent === '正在读取 PDF…') status.textContent = '';
        refreshRailReceipt(form, activeEditor);
      }
    }
  });
  form.addEventListener('submit', event => {
    if (!activeEditor.receiptPending) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

function railPhotoControls() {
  return `<details class="editor-extra full-field rail-photo-entry" data-rail-photo-entry>
    <summary>扫描票面（alpha） <span class="fine-print" data-rail-photo-lock hidden>已锁定</span></summary>
    <fieldset data-rail-photo-controls>
      <div class="code-actions">
        <button type="button" class="button small secondary" data-rail-photo>相机扫描</button>
        <button type="button" class="button small secondary" data-rail-photo-upload>上传图片</button>
        <input type="file" accept="image/*" data-rail-photo-file hidden />
      </div>
    </fieldset>
    <div data-rail-camera></div><p class="fine-print" role="status" data-rail-photo-status></p>
  </details>`;
}

function stopRailCamera() {
  railCameraCleanup?.();
  railCameraCleanup = null;
}

function refreshRailPhotoLock(form, draft) {
  const entry = form.querySelector('[data-rail-photo-entry]');
  if (!entry) return;
  const locked = hasRailQRCode(draft) || isRailPointsRecord(draft);
  entry.querySelector('[data-rail-photo-controls]').disabled = locked;
  entry.querySelector('[data-rail-photo-lock]').hidden = !locked;
  if (locked) entry.open = false;
}

function bindRailPhoto(form) {
  const shutter = form.querySelector('[data-rail-photo]');
  if (!shutter) return;
  const upload = form.querySelector('[data-rail-photo-upload]');
  const file = form.querySelector('[data-rail-photo-file]');
  const camera = form.querySelector('[data-rail-camera]');
  const entry = form.querySelector('[data-rail-photo-entry]');
  const status = form.querySelector('[data-rail-photo-status]');
  const activeEditor = editor;
  const current = () => editor === activeEditor && isArchiveContext(activeEditor.context) && canWrite() &&
    !form.dataset.pending && !activeEditor.receiptPending && !hasRailQRCode(activeEditor.draft) && !isRailPointsRecord(activeEditor.draft);
  refreshRailPhotoLock(form, activeEditor.draft);
  async function read(photo) {
    if (!current() || activeEditor.railPhotoPending) return;
    stopRailCamera();
    activeEditor.railPhotoPending = true;
    refreshRailReceipt(form, activeEditor);
    for (const control of form.querySelectorAll('[data-rail-photo-controls], [data-code-start], [data-code-upload], #code-photo')) control.disabled = true;
    status.textContent = '正在识别火车票…';
    let record, multiplePrintedTickets, identityHint;
    try {
      const { recognize } = await import('./ocr.js');
      if (!current()) return;
      const reading = await recognize(photo, progress => { if (current()) status.textContent = progress; });
      multiplePrintedTickets = reading.multiplePrintedTickets;
      const candidates = parseScanText(reading.text, '火车票照片', reading);
      if (candidates.length === 1 && !multiplePrintedTickets) {
        [record] = candidates;
        identityHint = printedIdentityHint(reading.text);
      }
    } catch { /* The photo is still available for manual entry. */ }
    finally {
      activeEditor.railPhotoPending = false;
      if (form.isConnected) refreshRailReceipt(form, activeEditor);
    }
    if (!current()) return;
    const { draft, original, imported } = activeEditor;
    if (activeEditor.serviceFixed && record?.service && railService(record.service) !== railService(draft.service)) {
      status.textContent = '票面车次与已保存车次不符，未填入';
      return;
    }
    const changes = railPhotoChanges(draft, record);
    if (activeEditor.serviceFixed) delete changes.service;
    const next = { ...draft, ...changes, sources: record ? [...draft.sources, ...record.sources] : draft.sources };
    if (changes.template) next.lockedFields = draft.lockedFields.filter(key => key !== 'template');
    markFieldSources(next, Object.keys(changes), 'ocr');
    if (!draft.identity || (!activeEditor.editingSaved && draft.fieldSources.identity === 'profile')) {
      applyTicketIdentity(next, identityHint, state.settings.profile, 'ocr');
    }
    if (changes.departureDate?.year) markFieldSources(next, ['departureDateYear'], 'ocr');
    if (lookupContext(draft) !== lookupContext(next)) clearLookupValues(next);
    editRecord(next, { imported, preserve: true, original, photo, scannedRail: record });
    const feedback = multiplePrintedTickets ? '请逐张拍摄火车票' : '已保留照片，请对照原图填写';
    toast(record ? '已填入识别结果，请核对' : feedback, !record);
  }

  shutter.onclick = () => {
    if (!current()) return;
    stopRailCamera();
    railCameraCleanup = openRailCamera(camera, read);
  };
  upload.onclick = () => { if (current()) file.click(); };
  file.onchange = () => { if (file.files[0] && current()) void read(file.files[0]); };
  entry.addEventListener('toggle', () => {
    if (!entry.open && editor === activeEditor) {
      stopRailCamera();
    }
  });
}

function journeyMapPage() {
  return header('行程地图', '') + (guestDemoNotice() || (state.showDemo ? '<div class="demo-banner">' + icon('info') + '<span><strong>示例数据</strong> · 虚构记录</span></div>' : '')) + '<div id="journey-map-root"><div class="map-loading" role="status">正在加载地图…</div></div>';
}
function statisticsPage() {
  return header('数据统计') + (guestDemoNotice() || (state.showDemo ? '<div class="demo-banner">' + icon('info') + '<span><strong>示例数据</strong> · 虚构记录</span></div>' : '')) + '<div id="statistics-root"><div class="map-loading" role="status">正在整理统计…</div></div>';
}
function playgroundPage() {
  return header('游乐场') + guestDemoNotice() + '<div id="rail-playground-root"><div class="map-loading" role="status">正在加载铁路底图…</div></div>';
}
let connectorInstalled = false, checkingConnector = false;
async function refreshConnectorStatus() {
  if (checkingConnector || !root.querySelector('[data-connector-installation]')) return;
  checkingConnector = true;
  try {
    connectorInstalled = await isBrowserConnectorInstalled();
    const status = root.querySelector('[data-connector-installation]');
    if (status) status.hidden = !connectorInstalled;
  } finally {
    checkingConnector = false;
  }
}
function flightSettingsPanel() {
  return `<section class="settings-provider desktop-flight-settings"><div class="panel-heading"><span class="panel-icon">${icon('plane')}</span><div><h3>飞常准历史行程</h3><p>按年手动查询</p></div></div><label class="field"><span>历史行程年份</span><input id="flight-year" type="number" inputmode="numeric" min="1900" max="${new Date().getFullYear()}" step="1" value="${e(state.flightYear)}" /></label><form id="flight-form"><label class="field"><span>个人MCP Key</span><input type="password" name="key" value="${e(state.flightKeyDraft ?? flightKey())}" autocomplete="off" data-setting-control /></label><p class="form-error" role="alert">${e(state.settingsError)}</p><div class="button-row flight-actions"><button class="button secondary" type="submit" data-setting-control>保存并同步</button><button class="button secondary" type="button" data-action="flight-refresh">${icon('refresh', imports.task?.kind === 'flight' ? 'spin' : '')}${imports.task?.kind === 'flight' ? '正在查询…' : '查询历史行程'}</button></div></form>${state.flightResult ? '<button class="text-button" data-action="flight-result">查看本次接口返回</button>' : ''}<a class="small-link" href="https://cmcp.variflight.com/tools/" target="_blank" rel="noopener noreferrer">平台文档与授权说明 ↗</a></section>`;
}
function railPointsPanel() {
  return `<section class="settings-provider"><div class="panel-heading"><span class="panel-icon">${icon('ticket')}</span><div><h3>12306 乘车记录</h3><p>铁路畅行会员</p></div></div><div class="button-row"><button type="button" class="button secondary" data-action="rail-points">从 12306 导入</button></div></section>`;
}
function travelServicesPanel() {
  if (!supportsBrowserConnector()) return '';
  return `<section class="panel" aria-labelledby="travel-services-title">
    <div class="panel-heading travel-services-heading"><div><h2 id="travel-services-title">行程服务</h2><p>连接扩展适用于电脑 Chrome 或 Edge</p></div><div class="button-row connector-controls"><a class="button secondary" href="./downloads/xingji-connector-extension.zip" download="行迹连接扩展.zip">下载行迹连接扩展</a><span class="status-pill connected" data-connector-installation role="status" ${connectorInstalled ? '' : 'hidden'}>已安装</span></div></div>
    <div class="settings-grid">${railPointsPanel()}${flightSettingsPanel()}</div>
  </section>`;
}
function archiveSyncPanel() {
  return `<section class="panel" aria-labelledby="archive-sync-title"><div class="panel-heading"><h2 id="archive-sync-title">票库同步</h2></div><div class="settings-grid">
    ${d1ConnectionPanel({ grouped: true })}
    <section class="settings-provider"><div class="panel-heading"><span class="panel-icon">${icon('cloud')}</span><div><h3>GitHub 私有仓库</h3><p data-cloud-label>${state.d1 ? '手动备份' : e(syncLabel())}</p></div><span class="status-pill ${state.config && token() ? 'connected' : ''}">${state.config ? '已配置' : '未连接'}</span></div>${connectionForm()}<p class="form-error" role="alert">${e(state.githubError)}</p>${githubExtras()}</section>
  </div></section>`;
}
function archiveMigrationPanel() {
  return `<section class="panel archive-migration-panel" aria-labelledby="archive-migration-title">
    <div class="panel-heading"><span class="panel-icon">${icon('database')}</span><div><h2 id="archive-migration-title">数据迁移</h2><p id="archive-migration-description">预览并迁移票据字段，清理废弃字段。</p></div></div>
    <button class="button secondary" type="button" data-action="migrate-fields" aria-describedby="archive-migration-description" ${canMigrateFields() ? '' : 'disabled'}>迁移数据</button>
  </section>`;
}
function dataPage() {
  const count = state.records.filter(r => !r.deleted).length;
  return header('数据与同步', '管理个人资料、同步与外部连接。') + `<div class="data-layout">
    <section class="panel install-panel"><div><h3>${icon('ticket')}随身票夹</h3><p>在浏览器菜单、地址栏或分享菜单中，选择「安装应用」「添加到主屏幕」或「添加到程序坞」。</p></div>${installPrompt ? '<button class="button secondary" data-action="install">安装行迹</button>' : ''}</section>
    ${personalProfilePanel(state.profileDraft || state.settings.profile,state.profileError)}
    ${archiveSyncPanel()}
    ${travelServicesPanel()}
    ${archiveMigrationPanel()}
    <section class="panel backup-panel"><div class="panel-heading"><span class="panel-icon">${icon('download')}</span><div><h2>备份与恢复</h2><p>${count} 张票据</p></div></div><div class="backup-actions"><button data-action="backup"><span>${icon('database')}</span><strong>导出 JSON 备份</strong><small>包含票据、个人资料和访问凭证</small>${icon('download')}</button><button type="button" data-action="import-json"><span>${icon('database')}</span><strong>导入 JSON 备份</strong><small>先恢复票库，再选择是否连接账号</small>${icon('upload')}</button></div><input id="import-json-file" type="file" accept=".json,application/json" hidden /><div id="import-status" class="import-status" role="status"></div><div data-restore-followup>${backupRestoreMarkup()}</div>${queuedBackupButton()}${cloudActions()}</section>
  </div>`;
}
function render() {
  if (composing) { deferredRender = true; return; }
  const active = document.activeElement, focused = root.contains(active) ? { id: active.id, name: active.name, form: active.form?.id, start: active.selectionStart, end: active.selectionEnd } : null;
  mapCleanup?.(); mapCleanup = null; mapEpoch++;
  statisticsCleanup?.(); statisticsCleanup = null;
  playgroundCleanup?.(); playgroundCleanup = null;
  ticketSpaceCleanup?.();ticketSpaceCleanup=null;
  clearTimeout(searchTimer);
  searchTimer = null;
  const scroll = window.scrollY;
  const pages = { archive: archivePage, map: journeyMapPage, statistics: statisticsPage, playground: playgroundPage, data: dataPage };
  if(!Object.hasOwn(pages, state.page) || (state.showDemo && state.page === 'data')){state.page='archive';history.replaceState(null,'','#archive');}
  if (!state.showDemo && (!hasCloud() || !state.syncMeta.verified)) { root.innerHTML = connectionPage(); bindPage(); }
  else { root.innerHTML = `${nav()}<main id="main"><div id="connection-state">${connectionNotice()}</div>${pages[state.page]()}${state.page === 'archive' ? '' : pageFooter()}</main>`;
  bindPage(); applyAccessPolicy(); renderedRecords = JSON.stringify(state.records); renderedSettings = JSON.stringify(state.settings); }
  if (focused) {
    const input = focused.id ? document.getElementById(focused.id) : [...root.querySelectorAll('[name]')].find(input => input.name === focused.name && input.form?.id === focused.form);
    input?.focus({ preventScroll: true }); if (input?.setSelectionRange && focused.start !== null && ['text', 'search', 'password', 'tel', 'url'].includes(input.type)) input.setSelectionRange(focused.start, focused.end);
  }
  window.scrollTo(0, scroll);
}
function renderSyncState() {
  if (!document.querySelector('#connection-state') || !hasCloud() || !state.syncMeta.verified || renderedRecords !== JSON.stringify(state.records) || (state.page === 'data' && renderedSettings !== JSON.stringify(state.settings))) { render(); return; }
  document.querySelector('#connection-state').innerHTML = connectionNotice();
  for (const button of document.querySelectorAll('.sync-button')) { button.innerHTML = icon(state.syncing ? 'refresh' : 'cloud', state.syncing ? 'spin' : '') + '<span>' + e(syncLabel()) + '</span>'; button.title = syncLabel(); }
  const cloudLabel = root.querySelector(state.d1 ? '[data-d1-cloud-label]' : '[data-cloud-label]'); if (cloudLabel) cloudLabel.textContent = syncLabel();
  for (const button of root.querySelectorAll('#github-form [type="submit"], #d1-form [type="submit"]')) button.disabled = state.syncing || state.connecting || state.saving || state.githubBackingUp;
  const backup = root.querySelector('[data-action="backup-github"]'); if (backup) backup.disabled = !canWrite() || state.syncMeta.pending || !token() || state.saving || state.githubBackingUp;
  const backupStatus = root.querySelector('[data-github-backup-status]');
  if (backupStatus) {
    const label = githubBackupLabel();
    if (backupStatus.textContent !== label) backupStatus.textContent = label;
  }
  const followup = root.querySelector('[data-restore-followup]');
  if (followup) {
    const markup = backupRestoreMarkup();
    if (followup.innerHTML !== markup) followup.innerHTML = markup;
  }
  applyAccessPolicy();
}
document.addEventListener('compositionstart', () => { composing = true; });
document.addEventListener('compositionend', () => { composing = false; if (deferredRender) { deferredRender = false; setTimeout(render, 0); } });
const pageScroll = new Map();
function visitPage(page, restoreScroll = false) {
  if (page !== state.page) {
    pageScroll.set(state.page, window.scrollY);
    delete statisticsView.missingReview;
    if (editor?.imported) closeModal();
    advanceImportView();
  }
  state.page = page;
  render();
  window.scrollTo(0, restoreScroll ? pageScroll.get(state.page) || 0 : 0);
  const title = root.querySelector('h1');
  if (title) {
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }
}
function navigate(page) {
  if (location.hash !== '#' + page) history.pushState(null, '', '#' + page);
  visitPage(page);
}
function followHistory() {
  const page = location.hash.slice(1) || 'archive';
  if (page !== state.page) visitPage(page, true);
}
function loadMoreTickets(button) {
  if (searchTimer) { refreshSearch(); return; }
  if (!button.isConnected || archiveIsSpace()) return;
  const container = root.querySelector('#search-results');
  const allRecords = live(), { records } = searchTickets(allRecords, state.filters);
  const entries = ticketViewEntries(records, ticketView);
  const next = entries.slice(state.limit, state.limit + 48);
  if (!container || !next.length) return;
  const hadFocus = document.activeElement === button;
  appendTicketCollection(container, ticketView.mode === 'grid' ? ticketArtwork(next, allRecords) : next, ticketView, { icon, selected: archiveSelected, sort: state.filters.sort });
  state.limit += next.length;
  if (state.limit >= entries.length) button.closest('.load-more').remove();
  else button.textContent = `继续翻看 · 已显示 ${visibleTicketCount(entries.slice(0, state.limit))} / ${records.length} 张`;
  if (hadFocus) {
    [...container.querySelectorAll('[data-action="view"]')]
      .find(item => item.dataset.id === next[0].id)?.focus({ preventScroll: true });
  }
}
function mountCollectionSpace() {
  const container=root.querySelector('[data-ticket-space]');if(!container)return;
  const allRecords = live(), result = searchTickets(allRecords,state.filters);
  ticketSpaceCleanup=mountTicketSpace(container,ticketArtwork(result.records, allRecords));
}
function bindPage() {
  void refreshConnectorStatus();
  if(state.page==='archive'){
    bindSearchHelp(root);
    bindTicketViewControls(root,{value:ticketView,change:mode=>{ticketView.mode=mode;render();root.querySelector(`[data-ticket-view="${mode}"]`)?.focus({preventScroll:true});}});
    mountCollectionSpace();
  }
  const statisticsRoot = root.querySelector('#statistics-root');
  if (statisticsRoot) import('./statistics.js').then(({ mountStatistics }) => {
    if (statisticsRoot.isConnected) statisticsCleanup = mountStatistics(statisticsRoot, live(), {
      options: statisticsView, canEdit: () => canWrite() && !state.saving,
      onEditMissing: review => {
        const record = findRecord(review.id);
        if (record && canWrite() && !state.saving) editRecord(record, { missingReview: review });
      }
    });
  }).catch(error => { if (statisticsRoot.isConnected) statisticsRoot.innerHTML = '<p class="form-error">' + e(error.message) + '</p>'; });
  const mapRoot = root.querySelector('#journey-map-root'), epoch = mapEpoch;
  if (mapRoot) import('./journey-map.js').then(({ mountJourneyMap }) => {
    if (mapRoot.isConnected && epoch === mapEpoch) mapCleanup = mountJourneyMap(mapRoot, live(), { icon, onViewTicket: viewRecord, options: state.mapView });
  }).catch(error => { if (mapRoot.isConnected) mapRoot.innerHTML = '<p class="form-error">' + e(error.message) + '</p>'; });
  const playgroundRoot = root.querySelector('#rail-playground-root');
  if (playgroundRoot) import('./rail-playground.js').then(({ mountRailPlayground }) => {
    if (playgroundRoot.isConnected) playgroundCleanup = mountRailPlayground(playgroundRoot, live());
  }).catch(error => { if (playgroundRoot.isConnected) playgroundRoot.innerHTML = '<p class="form-error">' + e(error.message) + '</p>'; });
  if (state.page === 'archive') refreshArchiveSelection();
  bindPlaceFields(root);
  bindDatePickers(root);
  for (const input of document.querySelectorAll('[data-search-field]')) {
    const commit = event => { if (event.isComposing) return; updateSearch(input.dataset.searchField, input.type === 'checkbox' ? input.checked : input.value, input.tagName === 'SELECT' || input.type === 'checkbox'); };
    input.addEventListener(input.tagName === 'SELECT' || input.type === 'checkbox' ? 'change' : 'input', commit);
    input.addEventListener('compositionend', commit);
  }
  document.querySelector('#advanced-search')?.addEventListener('toggle', event => { state.filterOpen = event.target.open; });
  const githubForm = root.querySelector('#github-form');
  if (githubForm) { githubForm.addEventListener('input', () => captureConnectionDraft(githubForm)); githubForm.addEventListener('change', () => captureConnectionDraft(githubForm)); githubForm.addEventListener('submit', connectGitHub); }
  const d1Form = root.querySelector('#d1-form');
  if (d1Form) {
    const capture = () => { state.d1Draft = { ...state.d1Draft, url: d1Form.elements.url.value, token: d1Form.elements.token.value }; };
    d1Form.addEventListener('input', capture);
    d1Form.addEventListener('change', capture);
    d1Form.addEventListener('submit', event => { event.preventDefault(); capture(); connectD1(d1Form); });
  }
  root.querySelector('#demo-toggle')?.addEventListener('change', async event => {
    event.target.disabled = true;
    try { await setDemoMode(event.target.checked); render(); }
    catch (error) { event.target.checked = state.showDemo; event.target.disabled = false; fail(error); }
  });
  root.querySelector('#flight-year')?.addEventListener('input', event => { state.flightYear = event.target.value; });
  const flightForm = document.querySelector('#flight-form');
  flightForm?.addEventListener('input', () => { state.flightKeyDraft = flightForm.elements.key.value; applyAccessPolicy(); });
  flightForm?.addEventListener('submit', saveFlightSettings);
  const updateProfileDraft = profile => {
    if (!state.profileDirty) state.profileBase = clone(state.settings);
    state.profileDraft = profile; state.profileDirty = true;
  };
  bindPersonalProfileForm(root.querySelector('#profile-form'), {
    profile: state.profileDraft || state.settings.profile,
    change: updateProfileDraft, restructure: profile => { updateProfileDraft(profile); render(); }, submit: savePersonalProfile
  });
  const picker = root.querySelector('#import-json-file');
  if (picker) {
    root.querySelector('[data-action="import-json"]').addEventListener('click', () => picker.click());
    picker.addEventListener('change', () => {
      const [file] = picker.files;
      picker.value = '';
      if (!file) return;
      if (!file.name.toLowerCase().endsWith('.json')) return importStatus('请选择 JSON 文件');
      void importBackup(file);
    });
  }
}
let modalCancel=null;
function requireArithmetic(title, description = '', confirmLabel = '确认删除'){
  const challenge=createArithmeticChallenge();
  return new Promise(resolve=>{
    openModal(modalHead(title, e(description))+ '<form class="detail-body" data-delete-challenge>'+arithmeticField(challenge)+'<div class="reset-actions"><button type="button" class="button secondary" data-action="close-modal">取消</button><button type="submit" class="button danger">'+e(confirmLabel)+'</button></div></form>');
    const form=modalRoot.querySelector('[data-delete-challenge]');let finished=false;
    const finish=accepted=>{if(finished)return;finished=true;modalCancel=null;form.removeEventListener('submit',submit);if(accepted)closeModal(true);resolve(accepted);};
    const submit=event=>{event.preventDefault();if(!checkArithmeticAnswer(challenge,form.elements['arithmetic-answer'].value)){form.querySelector('[data-arithmetic-error]').textContent='答案不正确，请重新计算';return;}finish(true);};
    modalCancel=()=>finish(false);form.addEventListener('submit',submit);form.elements['arithmetic-answer'].focus();
  });
}
function disposeModalBindings() {
  modalCancel?.();
  flightLookupCleanup?.(); flightLookupCleanup = null;
  railLookupCleanup?.(); railLookupCleanup = null;
  routeMapCleanup?.(); routeMapCleanup = null;
  exportCleanup?.(); exportCleanup = null;
  stopRailCamera();
  codeCleanup?.(); codeCleanup = null;
}
function openModal(html, wide = false) {
  disposeModalBindings();
  modalFocus = document.activeElement;
  modalRoot.innerHTML = `<dialog class="modal ${wide ? 'wide' : ''}">${html}</dialog>`;
  const dialog = modalRoot.querySelector('dialog');
  dialog.addEventListener('cancel', event => {
    // A file input also emits a bubbling cancel event when its picker is dismissed.
    if (event.target !== dialog) return;
    event.preventDefault();
    closeModal();
  });
  dialog.addEventListener('click', event => { if (event.target === dialog && (!editor?.dirty || editor.imported)) closeModal(); });
  dialog.showModal(); document.body.classList.add('modal-open');
  applyAccessPolicy();
}
function closeModal(force = false) {
  if ((state.resetting || modalRoot.querySelector('form[data-pending="true"]')) && !force) return false;
  if (editor?.dirty && !editor.imported && !force) {
    if (!confirm('还没有保存这次修改，确定放弃吗？')) return false;
  }
  const returning = editor;
  disposeModalBindings();
  modalRoot.querySelector('dialog')?.close(); modalRoot.innerHTML = ''; document.body.classList.remove('modal-open'); editor = null;
  setImportReference(null);
  modalFocus?.focus?.();
  if ((!force && resumeMissingTickets(returning?.missingReview, returning?.context)) ||
      (imports.backup && !state.showDemo && state.page === 'data')) render();
  return true;
}
function resumeMissingTickets(review, context) {
  if (!review || state.page !== 'statistics' || !isArchiveContext(context)) return false;
  statisticsView.missingReview = review;
  return true;
}
function setImportReference(image) {
  if (localFileURL) URL.revokeObjectURL(localFileURL);
  localFileURL = image ? URL.createObjectURL(image) : null;
}
const modalHead = (title, subtitle = '') => `<div class="modal-heading"><div><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div><button class="icon-button" data-action="close-modal" aria-label="关闭对话框">${icon('close')}</button></div>`;
function openEditorReview(dialog, readChoice) {
  return new Promise(resolve => {
    const finish = value => {
      modalCancel = null;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    modalCancel = () => finish(null);
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      finish(null);
    });
    dialog.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      const choice = readChoice(button);
      if (choice !== undefined) finish(choice);
    });
    modalRoot.append(dialog);
    dialog.showModal();
  });
}
function reviewFlightTimes(warnings) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  dialog.setAttribute('aria-labelledby', 'flight-time-review-title');
  dialog.setAttribute('aria-describedby', 'flight-time-review-details');
  dialog.innerHTML = `<div class="modal-heading"><h2 id="flight-time-review-title">核对航班时间</h2></div>
    <div class="detail-body" id="flight-time-review-details"><ul>${warnings.map(warning => `<li>${e(warning)}</li>`).join('')}</ul></div>
    <div class="modal-footer"><button class="button secondary" type="button" autofocus>返回修改</button>
    <div class="spacer"></div><button class="button primary" type="button" data-confirm-flight-times>仍然保存</button></div>`;
  return openEditorReview(dialog, button => button.hasAttribute('data-confirm-flight-times') ? true : null);
}
function reviewRailRoutes(record, candidates) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal wide rail-route-review';
  dialog.setAttribute('aria-labelledby', 'rail-route-review-title');
  dialog.innerHTML = `<div class="modal-heading"><h2 id="rail-route-review-title">选择参考铁路线</h2></div>
    <div class="detail-body"><fieldset class="conflict"><legend>${e(record.origin)} → ${e(record.destination)}</legend>
      ${candidates.map(({ route, lengthKm, totalDeviationKm, mileageComparisons }, index) => {
        const names = [...new Set(route.lineLabels?.map(item => item.name))].join('、') || '未收录线路名称';
        const warning = mileageComparisons.some(segment => segment.mismatch);
        return `<div class="rail-route-candidate"><label><input type="radio" name="rail-route-choice" value="${index}"${index ? '' : ' checked'} />
          <span><strong>${e(names)}</strong><small>${railMileageSummary(lengthKm, totalDeviationKm)}${warning ? ' · 与时刻表里程差异较大' : ''}</small></span></label>
          ${railMileageComparisonMarkup(mileageComparisons)}</div>`;
      }).join('')}
    </fieldset><div class="rail-route" data-rail-choice-preview></div></div>
    <div class="modal-footer"><button class="button secondary" type="button">取消</button><div class="spacer"></div>
    <button class="button primary" type="button" data-use-rail-route></button></div>`;
  const selected = () => candidates[Number(dialog.querySelector('input:checked').value)];
  const preview = dialog.querySelector('[data-rail-choice-preview]');
  const confirm = dialog.querySelector('[data-use-rail-route]');
  let disposePreview;
  const showPreview = () => {
    const { route, mileageComparisons } = selected();
    confirm.textContent = mileageComparisons.some(segment => segment.mismatch) ? '仍采用所选线路' : '采用所选线路';
    disposePreview?.();
    preview.replaceChildren();
    disposePreview = loadRouteMap(preview, { ...record, railRoute: route });
  };
  dialog.addEventListener('change', showPreview);
  const review = openEditorReview(dialog, button => button.hasAttribute('data-use-rail-route') ? selected() :
    button.closest('.modal-footer') ? null : undefined);
  showPreview();
  return review.finally(() => disposePreview?.());
}
function reviewFlightBoarding(changes) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  dialog.setAttribute('aria-labelledby', 'flight-boarding-review-title');
  const choices = changes.map(({ key, previous, value, boardingDate }) => `<fieldset class="conflict">
    <legend>${e(ticketFieldLabel(key, 'flight'))}</legend>
    <div class="form-grid flight-boarding-options">
      <label><input type="radio" name="boarding-update-${key}" value="barcode" checked /><span><small>原登机牌</small>${e(previous)}</span></label>
      <label><input type="radio" name="boarding-update-${key}" value="variflight" /><span><small>飞常准</small>${e(boardingDate ? boardingDate + ' ' + value : value)}</span></label>
    </div>
  </fieldset>`).join('');
  dialog.innerHTML = `<div class="modal-heading"><h2 id="flight-boarding-review-title">核对登机信息</h2></div>
    <div class="conflicts">${choices}</div>
    <div class="modal-footer"><button type="button" class="button secondary" autofocus>取消</button>
    <div class="spacer"></div><button type="button" class="button primary" data-confirm-boarding-update>确认所选</button></div>`;
  return openEditorReview(dialog, button => button.hasAttribute('data-confirm-boarding-update')
    ? changes.map(({ key }) => key).filter(key => dialog.querySelector(`[name="boarding-update-${key}"]:checked`).value === 'variflight')
    : null);
}
function reviewDuplicateTicket(incoming, review) {
  const ticketLine = record => [ticketService(record), formatDate(record.departureDate), record.departureTime,
    `${record.origin || '出发地'} → ${record.destination || '到达地'}`, record.passenger].filter(Boolean).join(' · ');
  const fieldName = field => ({ railInvoice: '电子客票号', railStanding: '无座' })[field] ||
    ticketFieldLabel(field, incoming.type, labels[field] || '行程资料');
  const fieldValue = (field, record) => {
    const value = record[field];
    if (field === 'identity') return maskIdentity(value);
    if (field === 'price') return fareLabel(value, record.template) || '未填写';
    if (field === 'seat' && record.railStanding) return '无座';
    if (field === 'railInvoice') return record.railInvoice?.electronicTicketNumber || '';
    if (JOURNEY_DATE_FIELDS.includes(field)) return formatDate(value);
    if (DAY_OFFSET_FIELDS.includes(field)) return isDayOffset(value, field, record.type) ? dayOffsetLabel(value) : '未填写';
    if (value && typeof value === 'object' && !Array.isArray(value)) return '有资料';
    return value === true ? '是' : value || '未填写';
  };
  const dialog = document.createElement('dialog');
  dialog.className = 'modal duplicate-dialog';
  dialog.setAttribute('aria-labelledby', 'duplicate-title');
  dialog.innerHTML = `<div class="modal-heading"><h2 id="duplicate-title">核对重复票据</h2></div>
    <div class="detail-body duplicate-review">
      <section><h3>本次录入</h3><p>${e(ticketLine(incoming))}</p></section>
      ${review.matches.map(({ record, reason, conflicts, fields, result }) => `<section class="duplicate-match"><h3>票夹中的票据</h3><p>${e(ticketLine(record))}</p><p class="duplicate-reason">${e(reason)}</p>
        ${conflicts.length ? `<p>以下字段需要核对</p><ul>${conflicts.map(field => `<li>${e(fieldName(field))}：${e(fieldValue(field, record))} → ${e(fieldValue(field, incoming))}</li>`).join('')}</ul>`
          : fields.length ? `<p>确认后会补充以下资料</p><ul>${fields.map(field => `<li>${e(fieldName(field))}：${e(fieldValue(field, result))}</li>`).join('')}</ul><button class="button primary" type="button" data-duplicate-value="${e(record.id)}">补充这张票</button>`
            : `<p>已有票据包含这些资料。</p><button class="button secondary" type="button" data-duplicate-value="${e(record.id)}">使用已有票据</button>`}</section>`).join('')}
    </div><div class="modal-footer"><button class="button secondary" type="button" data-duplicate-cancel autofocus>取消录入</button><div class="spacer"></div>
    ${review.canSaveSeparately ? '<button class="button secondary" type="button" data-duplicate-value="">单独保存</button>' : ''}</div>`;
  return openEditorReview(dialog, button => {
    if (button.hasAttribute('data-duplicate-cancel')) return null;
    if (button.hasAttribute('data-duplicate-value')) return { id: button.dataset.duplicateValue, matches: review.matches };
  });
}
async function saveReviewedTicket(ticket, form, context, sharedEdits) {
  let decision;
  while (form.isConnected && isArchiveContext(context)) {
    try { return await persist([], { ticket, decision, sharedEdits }); }
    catch (error) {
      if (!(error instanceof TicketImportReview)) throw error;
      if (!form.isConnected || !isArchiveContext(context)) return null;
      decision = await reviewDuplicateTicket(ticket, error);
      if (!decision) {
        if (form.isConnected && isArchiveContext(context)) closeModal(true);
        return null;
      }
    }
  }
  return null;
}
function findRecord(id) { return live().find(r => r.id === id); }
function viewRecord(id) {
  const records = live();
  const record = records.find(item => item.id === id);
  if (!record) return;
  const demo = id.startsWith('demo-');
  const reference = railReferenceNotice(record);
  const [artwork] = ticketArtwork([record], records);
  const preview = ticketSVG(artwork);
  const hasRailCode = preview.includes('data-ticket-code=');
  const railCode = record.type === 'rail' && (record.ticketCode || (hasRailCode && railTicketFaceCode(record)));
  const services = record.type === 'rail'
    ? railJourneyMarkup(record, records) + (isJourneyRecord(record) ? '<section class="rail-route" data-rail-route hidden aria-label="铁路线路"></section>' : '')
    : boardingJourneyMarkup(record, records) + (record.flightTrack ? '<section class="rail-route flight-track" data-flight-track aria-label="飞行航迹"></section>' : '');
  const sources = record.sources.length ? `<details class="source-details">
    <summary>数据来源 · ${record.sources.length} 条</summary>
    ${record.sources.map(source => `<p>${e(source.label)}<span>${e(source.at.slice(0, 10))}</span></p>`).join('')}
  </details>` : '';
  const service = ticketService(record) || '班次待补充';
  const heading = `<span class="heading-service">${e(service)}</span><span class="heading-route">${e(record.origin || '出发地')} <span class="muted">→</span> ${e(record.destination || '到达地')}</span>`;
  openModal(modalHead(heading, demo ? '虚构示例' : '') + `
    <div class="detail-preview">${preview}</div>
    <div class="detail-body">
      ${reference ? `<div class="code-consistency" data-rail-reference>${reference}</div>` : ''}
      ${barcodePayloadMarkup(railCode)}
      ${ticketDetailsMarkup(record, labels, hasRailCode, records)}
      ${services}
      ${sources}
      <details class="source-details" data-ticket-json>
        <summary>票据 JSON</summary>
        <pre class="raw-result" tabindex="0" aria-label="票据 JSON"></pre>
      </details>
    </div>
    <div class="modal-footer">
      <button class="button secondary" data-action="export-png" data-id="${e(id)}">${icon('download')}PNG</button>
      <button class="button secondary" data-action="export-svg" data-id="${e(id)}">${icon('download')}SVG</button>
      <div class="spacer"></div>
      ${demo ? '' : `<button class="icon-button danger" data-action="delete" data-id="${e(id)}" aria-label="删除票据">${icon('trash')}</button>
        <button class="button primary" data-action="edit" data-id="${e(id)}">${icon('edit')}编辑票据</button>`}
    </div>`);
  const dialog = modalRoot.querySelector('dialog');
  dialog.classList.add('ticket-detail-modal');
  const payload = dialog.querySelector('[data-ticket-json]');
  const output = payload.querySelector('pre');
  payload.addEventListener('toggle', () => {
    if (payload.open && !output.firstChild) output.textContent = JSON.stringify(record, null, 2);
  });
  const routeMap = dialog.querySelector('[data-rail-route], [data-flight-track]');
  if (routeMap) routeMapCleanup = loadRouteMap(routeMap, record, { referenceAirways: true });
}
function field(key, r, options = {}) {
  if (key === 'seatClass') return seatClassField(r);
  const ktx = isKtxTicket(r);
  if (key === 'seat' && r.type === 'rail' && !ktx) return seatField(r);
  const required = requiredRecordFields(r).includes(key) || ['type', 'template'].includes(key);
  if(JOURNEY_DATE_FIELDS.includes(key))return ticketDateField(key,r,{label:ticketFieldLabel(key,r.type,labels[key]),required});
  const type = ['departureTime', 'arrivalTime', 'boardingTime', 'actualDepartureTime', 'actualArrivalTime'].includes(key) ? 'time' : 'text';
  const placeholders = { railBureau: '如：上海局', railModel: '如：25T、CR400BF-S', railPowerSupply:'如：DC600V、AC380V', railMileage:'如：1463', origin: r.type === 'rail' ? '如：北京南' : '如：PEK / 北京首都', destination: r.type === 'rail' ? '如：上海虹桥' : '如：HND / 东京羽田', service: r.type === 'rail' ? '如：G103' : '如：CA181', identity: '请输入完整证件号', aircraftRegistration: '如：B-1234' };
  const requiredAttrs = required ? 'required aria-required="true"' : '';
  const decimal = ['price', 'railMileage', 'flightDistance', 'railSupplementFee', 'railSupplementSurcharge', 'checkedBaggageWeight'].includes(key);
  const inputMode = decimal ? 'inputmode="decimal"' : key === 'checkedBaggageCount' ? 'inputmode="numeric"' : '';
  const noSuggestions = key === 'identity' ? 'autocomplete="off" spellcheck="false"' : '';
  const dayOffset = DAY_OFFSET_FIELDS.includes(key);
  const choices = dayOffset ? [['', '未选择'], ...dayOffsets(key, r.type).map(day => [day, dayOffsetLabel(day)])] : options.options;
  const hintText = dayOffset ? departureReferenceHint(calendarDate(r.departureDate), r.type)
    : options.hint ?? (r.type === 'flight' ? flightTimeZoneLabel(key) : '');
  const description = hintText ? `aria-describedby="${key}-hint"` : '';
  const asciiParentheses = key === 'aircraft' ? ' data-ascii-parentheses' : '';
  const placeholder = ktx ? ({ origin: '如：首尔 / Seoul', destination: '如：釜山 / Busan', service: '如：21', seat: '如：8A' })[key] : placeholders[key];
  const control = choices ? `<select name="${key}" ${requiredAttrs} ${description}${options.disabled ? ' disabled' : ''}>${selectOptions(choices, r[key])}</select>` : `<input name="${key}" ${requiredAttrs} type="${type}" value="${e(r[key])}" placeholder="${e(placeholder || '')}" ${inputMode} ${noSuggestions} ${description}${asciiParentheses} />`;
  const content = ['origin','destination'].includes(key) ? `<span class="airport-picker">${control}<span class="airport-suggestions" role="listbox" hidden></span></span>` : control;
  const label = key === 'price' && isRefundReceipt(r) ? '退票费（元）'
    : key === 'price' && ktx ? '票价（韩元）'
    : key === 'seat' && ktx ? '座位号'
    : key === 'issuer' && r.template === 'rail-supplement' ? '出票客运段'
    : ticketFieldLabel(key, r.type, labels[key]);
  const hint = hintText ? `<small class="field-hint" id="${key}-hint"${dayOffset ? ' data-departure-reference' : ''}>${e(hintText)}</small>` : '';
  return `<label class="field ${options.full ? 'full-field' : ''}"><span>${e(label)}${ticketRequiredMark(r, key, required)}${options.showSource === false ? '' : fieldSourceBadge(key, r)}</span>${content}${hint}</label>`;
}
function bindPlaceFields(container) {
  for (const input of container.querySelectorAll('[name="origin"], [name="destination"]')) {
    const form = input.closest('form'), side = input.name;
    let acceptedName = input.value, acceptedCode = form.elements[side + 'Code'].value;
    const refresh = canonical => {
      const type = form.elements.type.value;
      const place = resolvePlace({ type, template: form.elements.template.value, [side]: input.value, [side + 'Code']: input.value === acceptedName ? acceptedCode : '' }, side);
      form.elements[side + 'Code'].value = place.status === 'matched' ? (type === 'flight' || ktx ? place.code : place.pinyin) : '';
      if (canonical && (type === 'flight' || ktx) && place.status === 'matched') input.value = place.chineseFullName || place.name;
      acceptedName = input.value; acceptedCode = form.elements[side + 'Code'].value;
    };
    const flight=form.elements.type.value==='flight', ktx=isKtxTicket({ template: form.elements.template.value });
    const bindPicker=flight?bindAirportPicker:bindStationPicker;
    bindPicker(input, place => {
      input.value = place.chineseFullName || place.name;
      acceptedName = input.value; acceptedCode = flight || ktx ? place.code : place.pinyin;
      input.dispatchEvent(new input.ownerDocument.defaultView.Event('input', { bubbles: true }));
    }, { ktx });
    input.addEventListener('input', () => refresh(false));
    input.addEventListener('change', () => { refresh(true); input.dispatchEvent(new input.ownerDocument.defaultView.Event('input', { bubbles: true })); });
  }
}
function marksEditor(record) {
  return `<section class="editor-extra"><h3>票面标识${fieldSourceBadge('ticketMarks',record)}</h3><div id="mark-rows">${markRows(record.ticketMarks)}</div><button class="button small secondary" type="button" data-mark-add>＋ 添加标识</button></section>`;
}
function markRows(marks) {
  return marks.map((mark, i) => `<div class="ticket-mark-row"><div class="mark-main"><label class="field"><span>标识文字</span><input name="markText-${i}" value="${e(mark.text)}" placeholder="如：网" maxlength="2" /></label><label class="field"><span>外框</span><select name="markShape-${i}">${Object.entries(MARK_SHAPES).map(([value, label]) => `<option value="${value}" ${mark.shape === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><button type="button" class="icon-button danger" data-mark-remove="${i}" aria-label="删除第${i + 1}个标识">${icon('trash')}</button></div><div class="mark-adjust"><div class="form-grid"><label class="field"><span>横向偏移</span><input type="number" name="markX-${i}" value="${Number(mark.offsetX) || 0}" min="-100" max="100" step="1" /></label><label class="field"><span>纵向偏移</span><input type="number" name="markY-${i}" value="${Number(mark.offsetY) || 0}" min="-100" max="100" step="1" /></label></div></div></div>`).join('');
}
function collectMarks(form) {
  return [...form.querySelectorAll('.ticket-mark-row')].map((_, i) => ({ text: form.elements[`markText-${i}`].value.trim(), shape: form.elements[`markShape-${i}`].value, offsetX: Number(form.elements[`markX-${i}`].value), offsetY: Number(form.elements[`markY-${i}`].value) }));
}
function railTicketOptions(draft, { editingSaved, imported }) {
  const ktx = isKtxTicket(draft);
  if (ktx) {
    const options = editingSaved ? [[draft.template, 'KTX 青龙号']] : ticketTemplateChoices();
    return field('template', draft, { options, full: true, disabled: editingSaved });
  }
  const refund = isRefundReceipt(draft);
  const receipt = isRailReceiptTemplate(draft.template);
  const electronic = isElectronicRailReceipt(draft), electronicRefund = electronic && refund;
  const refundOption = receipt && !electronic
    ? `<label class="checkbox-row"><input type="checkbox" data-refund-receipt ${refund ? 'checked' : ''} />退票费凭证${fieldSourceBadge('template', draft)}</label>`
    : '';
  const standingOption = `<label class="checkbox-row"><input type="checkbox" data-rail-standing ${draft.railStanding ? 'checked' : ''} />无座${fieldSourceBadge('railStanding', draft)}</label>`;
  const issuerOption = receipt
    ? `<label class="checkbox-row"><input type="checkbox" data-rail-show-issuer ${draft.railShowIssuer === true ? 'checked' : ''} />票面显示售票站</label>`
    : '';
  return `<div class="rail-ticket-options full-field" role="group" aria-label="票面选项">
    ${field('template', { ...draft, template: refund && !electronic ? 'rail-receipt' : draft.template }, {
      options: electronicRefund ? [[draft.template, '电子退票费报销凭证']] : ticketTemplateChoices({
        includeKtx: !editingSaved && !imported && !draft.ticketCode && !draft.railInvoice && !isRailPointsRecord(draft)
      }), disabled: electronicRefund
    })}
    <div class="rail-ticket-flags">${refundOption}${standingOption}${issuerOption}</div>
  </div>`;
}

function editorSection(title, content) {
  return `<section class="editor-extra editor-section">
    <h3>${e(title)}</h3>
    <div class="form-grid">${content}</div>
  </section>`;
}

const canChooseMembership = record => !BOARDING_LOYALTY_FIELDS.some(key => ticketFieldLocked(record, key));

function refreshMembershipPicker(form, record) {
  const picker = form.querySelector('[data-profile-loyalty]');
  if (!picker) return;
  picker.hidden = !canChooseMembership(record);
  picker.querySelector('select').value = matchingMembershipProgram(state.settings.profile, record);
}

function boardingLoyaltyEditor(record) {
  const scanned = hasOriginalBoardingCode(record);
  const carrier = field('frequentFlyerCarrier', record, {
    hint: '按订座记录填计划代码，如凤凰知音 CA（国航、深航共用）、厦航白鹭 MF、汉莎 LH。'
  });
  const plans = (state.settings.profile?.memberships || []).map(({ program }) =>
    [program, [program, airlineNameForCode(program)].filter(Boolean).join(' · ')]);
  const selected = matchingMembershipProgram(state.settings.profile, record);
  const picker = plans.length ? `<div class="full-field" data-profile-loyalty ${canChooseMembership(record) ? '' : 'hidden'}>
    <label class="field"><span>已保存的常旅客计划</span><select><option value="" disabled ${selected ? '' : 'selected'}>选择计划</option>${selectOptions(plans, selected)}</select></label></div>` : '';
  return `<section class="editor-extra editor-section" data-boarding-fields="loyalty">
    <h3>${scanned ? '常旅客与代码共享' : '常旅客'}</h3>
    <div class="form-grid">${picker}${carrier}${field('frequentFlyerNumber', record)}${scanned ? field('marketingCarrier', record) : ''}</div>
  </section>`;
}

function flightNumberField(record) {
  return hasOriginalBoardingCode(record)
    ? field('marketingFlightNumber', record, { hint: '购票航班号与扫码识别的航班号不同时填写。' })
    : field('operatingFlightInput', record, { showSource: false });
}

function journeyTimePair(record, day) {
  return `<div class="journey-time-pair">${field(day, record)}${field(FLIGHT_TIME_PAIRS[day], record)}</div>`;
}

function flightEditorSections(record) {
  const fields = (...keys) => keys.map(key => field(key, record)).join('');
  const timePair = day => journeyTimePair(record, day);
  return [
    `<div data-boarding-journey>${boardingJourneyMarkup(record)}</div>`,
    editorSection('航班行程', fields('origin', 'departureTerminal', 'destination', 'arrivalTerminal', 'service') +
      `<div data-flight-number-field>${flightNumberField(record)}</div>` + flightStopField() +
      fields('departureDate') + flightLookupMarkup() + routePreviewMarkup('flight')),
    editorSection('计划起降', fields('departureTime') + timePair('arrivalDayOffset')),
    editorSection('旅客与登机', fields('passenger', 'identity', 'seat', 'seatClass', 'gate') + timePair('boardingDayOffset')),
    `<section class="editor-extra editor-section" data-boarding-fields="baggage">
      <h3>行李</h3><p class="flight-local-time" data-baggage-later-leg hidden>行李牌随首段登机牌展示。</p><p class="flight-local-time" data-flight-shared hidden>保存后，同票号航段的行李和票价会一起更新。</p>
      <div class="form-grid"><div class="full-field baggage-tag-entry">${fields('baggageTagNumbers')}${baggageTagScannerMarkup()}</div>
        ${fields('checkedBaggageCount', 'checkedBaggageWeight')}</div>
    </section>`,
    editorSection('飞机与票务', fields('aircraft', 'aircraftRegistration', 'flightDistance', 'pnr', 'ticketNumber', 'price')),
    editorSection('实际起降', Object.keys(ACTUAL_FLIGHT_TIMES).map(timePair).join('')),
    boardingLoyaltyEditor(record)
  ].join('');
}

function railEditorSections(record) {
  const fields = (...keys) => keys.map(key => field(key, record)).join('');
  if (isKtxTicket(record)) return [
    editorSection('乘车行程', fields('origin', 'destination', 'service', 'departureDate') + ktxLookupMarkup),
    editorSection('座席与站台', fields('carriage', 'seat', 'seatClass', 'railPlatform')),
    editorSection('票务', fields('price', 'ticketNumber'))
  ].join('');
  const lookup = !isRefundReceipt(record);
  const price = field('price', record);
  const fare = lookup ? `<div class="rail-fare-entry">${price}
    <label class="checkbox-row"><input type="checkbox" data-rail-points-fare />${POINTS_FARE_LABEL}</label>
  </div>` : price;
  const electronic = isElectronicRailReceipt(record);
  const invoiceRows = electronic ? [] : railInvoiceDetails(record.railInvoice);
  const receiptNumber = electronic
    ? `<label class="field"><span>电子客票号${fieldSourceBadge('railInvoice', record)}</span><input name="electronicTicketNumber" type="text" inputmode="numeric" maxlength="25" value="${e(record.railInvoice?.electronicTicketNumber || '')}"${ticketFieldLocked(record, 'railInvoice') ? ' readonly' : ''} /></label>`
    : fields(...PAPER_TICKET_NUMBERS);
  return [
    editorSection('乘车行程', fields('origin', 'destination', 'service', 'departureDate') +
      (lookup ? railLookupMarkup(record) + routePreviewMarkup('rail') : '') + fields('departureTime') + journeyTimePair(record, 'arrivalDayOffset')),
    editorSection('旅客与座席', fields('passenger', 'identity', 'carriage', 'seatClass',
      ...(record.railStanding ? [] : ['seat']), 'gate', 'railPlatform')),
    editorSection('列车资料', fields('railModel') + (lookup ? railTrainsetField(record) : '') +
      fields('railBureau', 'railRunner', 'railCarOwner', 'railPowerSupply', 'railMileage')),
    editorSection('票务与凭证', fare + fields('orderNumber') + receiptNumber + fields('issuer',
      ...(record.template === 'rail-supplement' ? Object.keys(SUPPLEMENT_FIELDS) : []))),
    invoiceRows.length ? `<details class="editor-extra"><summary>电子报销凭证资料</summary><dl class="detail-grid">${invoiceRows.map(([label, value]) => `<div><dt>${e(label)}</dt><dd>${e(value)}</dd></div>`).join('')}</dl></details>` : '',
    marksEditor(record)
  ].join('');
}

function focusMissingTicketField(form, record, metric) {
  if (metric === 'railLines' || (metric === 'railTravelTime' && isKtxTicket(record))) {
    const query = form.querySelector('[data-rail-lookup], [data-ktx-lookup]');
    query?.focus({ preventScroll: true });
    query?.closest('.rail-lookup')?.scrollIntoView?.({ block: 'center' });
    return;
  }
  const key = { railMileage: 'railMileage', flightMileage: 'flightDistance', railFare: 'price', flightFare: 'price' }[metric];
  const useActual = metric === 'flightTravelTime' && !record.departureTime && !record.arrivalTime &&
    (record.actualDepartureTime || record.actualArrivalTime);
  const times = useActual ? ACTUAL_FLIGHT_FIELDS : ['departureTime', 'arrivalDayOffset', 'arrivalTime'];
  const controls = (key ? [key] : times).map(name => form.elements[name]).filter(input => input && !input.disabled && !input.readOnly);
  const target = controls.find(input => !input.value) || controls[0];
  if (!target) return;
  target.closest('details')?.setAttribute('open', '');
  target.focus({ preventScroll: true });
  target.closest('.field')?.scrollIntoView?.({ block: 'center' });
}

function editRecord(record, {
  imported = false, preserve = false, original = clone(record), photo = preserve ? editor?.photo : null,
  scannedRail, scannedRailQR, railPointsTrip, missingReview = preserve ? editor?.missingReview : undefined
} = {}) {
  const context = preserve && editor ? editor.context : archiveContext();
  setImportReference(photo);
  const draft = normalizePlaces(flightEntryDraft(clone(record)));
  const passengerEdited = preserve ? !!editor?.passengerEdited : !!record.lockedFields?.includes('passenger');
  const editingSaved = state.records.some(record => record.id === draft.id);
  const typeFixed = imported || editingSaved;
  const serviceFixed = editingSaved && Boolean(ticketService(original));
  if (preserve && !typeFixed) Object.assign(draft, applyProfileDefaults(draft, state.settings.profile, { passengerEdited }));
  const flight = draft.type === 'flight';
  const ktx = isKtxTicket(draft);
  if (flight && !draft.frequentFlyerNumber) applyFlightMembership(draft, state.settings.profile);
  const sharedEdits = flight ? new Set() : undefined;
  editor = { original, draft, imported, editingSaved, serviceFixed, context, dirty: preserve, passengerEdited, photo, missingReview };
  const ticketEntry = field('type', draft, { full: true, options: [['rail', '火车票'], ['flight', '机票']] })
    + (flight
      ? '<input type="hidden" name="template" value="air-boarding-pass" />'
        + ticketCodeEditor(draft, { editingSaved })
      : (ktx ? '' : ticketCodeEditor(draft, { fromScan:!!localFileURL, editingSaved }) + railReceiptControls() + railPhotoControls()) +
        railTicketOptions(draft, { editingSaved, imported }));
  const barcodeHint = ktx || isElectronicRailReceipt(draft) ? '' : `<span><b class="required-mark barcode-required-mark" role="img" aria-label="蓝色星号">*</b> 生成${flight ? '条码' : '二维码'}必填</span>`;
  const requiredHint = `<span class="editor-required-hint"><span><b class="required-mark" role="img" aria-label="红色星号">*</b> 保存必填</span>${barcodeHint}</span>`;
  openModal(modalHead(imported ? '核对这张票据' : editingSaved ? '编辑票据' : '添加一张票据', requiredHint) + `
    <form id="editor-form" novalidate>
      <input type="hidden" name="originCode" value="${e(draft.originCode)}" />
      <input type="hidden" name="destinationCode" value="${e(draft.destinationCode)}" />
      <div class="editor-layout ${flight ? 'flight-editor-layout' : ''}">
        <div class="editor-fields">
          <div class="form-grid">${ticketEntry}</div>
          ${flight ? flightEditorSections(draft) : railEditorSections(draft)}
          ${flight ? boardingGeneratorMarkup(draft, { profile: state.settings.profile }) : ''}
        </div>
        <aside class="editor-visual">
          <div class="preview-label"><span>票面预览</span></div>
          <div id="editor-preview" class="editor-preview"></div>
          ${localFileURL ? `<details open class="scan-reference"><summary>扫描原图</summary><img src="${e(localFileURL)}" alt="本次录入票据，供校对使用" /></details>` : ''}
        </aside>
      </div>
      ${flight || ktx || isRefundReceipt(draft) ? '' : railTimetableMarkup(draft)}
      <div class="modal-footer editor-footer">
        <p class="editor-error" id="editor-error" role="alert" tabindex="-1" hidden></p>
        <button class="button secondary" type="button" data-action="close-modal">取消</button>
        <div class="spacer"></div>
        <button class="button primary" type="submit">${icon('check')}保存票据</button>
      </div>
    </form>`, true);
  // openModal replaces the DOM, but keeps the editor state deliberately.
  const form = document.querySelector('#editor-form');
  form.closest('dialog').classList.add('ticket-editor-modal');
  let displayedTicket, routePreview;
  function restoreUneditedSharedFields(record) {
    for (const key of FLIGHT_SHARED_FIELDS) if (!sharedEdits.has(key)) takeField(record, original, key, true);
    return record;
  }
  function refreshPreview() {
    if (!flight) {
      form.querySelector('#editor-preview').innerHTML = ticketSVG(draft);
      routePreview?.refresh();
      return;
    }
    const key = flightTicketKey(draft);
    const related = sameTicketFlights(draft, state.records).filter(record => record.id !== draft.id);
    if (displayedTicket !== key) {
      displayedTicket = key;
      Object.assign(draft, prefillFlightTicket(restoreUneditedSharedFields(draft), state.records, sharedEdits));
      for (const field of FLIGHT_SHARED_FIELDS) if (!sharedEdits.has(field)) form.elements[field].value = draft[field];
      refreshFieldSources(form, draft);
    }
    const previewRecord = flightEntryRecord(draft);
    const baggage = Object.fromEntries(BOARDING_BAGGAGE_FIELDS.map(field => [field, draft[field]]));
    const index = boardingBaggageIndex([previewRecord, ...related.map(record => ({ ...record, ...baggage }))]);
    form.querySelector('[data-baggage-later-leg]').hidden = !index.get(draft.id)?.laterLeg;
    form.querySelector('[data-flight-shared]').hidden = !related.length;
    form.querySelector('#editor-preview').innerHTML = ticketSVG(withBoardingBaggage(previewRecord, index));
  }
  refreshPreview();
  let pendingLookup, waitingForLookup = false;
  function trackLookup(pending) {
    pendingLookup = pending;
    void pending.then(() => { if (pendingLookup === pending) pendingLookup = undefined; });
  }
  bindRailReceipt(form, editor);
  bindRailPhoto(form);
  if (!ktx) bindIdentityInput(form.elements.identity);
  bindTicketDates(form,()=>draft);
  if (flight) refreshFieldSources(form,draft);
  form.elements.type.toggleAttribute('data-transport-fixed', typeFixed);
  form.elements.type.disabled = typeFixed;
  form.elements.service.toggleAttribute('data-service-fixed', serviceFixed);
  let lookupApplying=false;
  function updatePersonalFields(previousRecord) {
    if(!imported && !editingSaved)Object.assign(draft,applyProfileDefaults(draft,state.settings.profile,{passengerEdited:editor.passengerEdited,previousRecord}));
    form.elements.passenger.value=draft.passenger;
    form.elements.identity.value=draft.identity;
    if(draft.passenger!==previousRecord.passenger)refreshBoardingPassenger(form,draft,{profile:state.settings.profile,resetName:draft.boardingCodeSource!=='original'});
  }
  form.setAttribute('autocapitalize', 'characters');
  bindUppercaseInputs(form);
  const flightStopEditor = flight ? bindFlightStopEditor(form, draft, () => {
    editor.dirty = true;
    routePreview?.refresh();
  }) : null;
  routePreview = bindRoutePreview(form, draft.type, () => flight ? { ...draft, flightStop: flightStopEditor.preview() } : draft, () => {
    if (!canWrite() || state.saving || form.dataset.pending || !isArchiveContext(context)) return false;
    if (flight) {
      if (!draft.flightTrack) return false;
      const { flightStr } = draft.flightTrack;
      delete draft.flightTrack;
      delete draft.fieldSources.flightTrack;
      editor.dirty = true;
      form.dispatchEvent(new window.CustomEvent('flight-track-removed', { detail: flightStr }));
    } else {
      if (pendingLookup || !draft.railRoute) return false;
      draft.railRoute = '';
      delete draft.fieldSources.railRoute;
      editor.dirty = true;
      form.querySelector('[data-rail-status]').textContent = '已删除线路图，保存后生效。';
      form.dispatchEvent(new window.Event('rail-route-removed'));
    }
    return true;
  });
  routeMapCleanup = routePreview?.dispose;
  bindSeatClassFields(form);
  bindSeatFields(form);
  bindDatePickers(form);
  bindPlaceFields(form);
  function writeEditorFields(changes) {
    for (const [key, value] of Object.entries(changes)) {
      const input = form.elements[key];
      if (input) input.value = value;
    }
  }
  function clearEditorLookupValues() {
    writeEditorFields(clearLookupValues(draft));
    flightStopEditor?.refresh();
    if (flight) routePreview.refresh();
  }
  form.addEventListener('change',event=>{
    const input=event.target;
    if (input.matches('[data-profile-loyalty] select')) {
      const carrier = input.value;
      if (!canChooseMembership(draft)) return;
      const number = profileMembershipNumber(state.settings.profile, carrier);
      if (!number) return;
      form.elements.frequentFlyerCarrier.value = draft.frequentFlyerCarrier = carrier;
      form.elements.frequentFlyerNumber.value = draft.frequentFlyerNumber = number;
      markManualFields(draft, BOARDING_LOYALTY_FIELDS, 'profile');
      editor.dirty = true;
      refreshFieldSources(form, draft);
      return;
    }
    if(input.matches('[data-bcbp]') && !input.disabled)editor.dirty=true;
    if(input.matches('[data-refund-receipt]'))input.dispatchEvent(new window.Event('input',{bubbles:true}));
    if(input.tagName==='SELECT'&&FIELDS.includes(input.name)&&String(draft[input.name] ?? '')!==input.value)input.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  codeCleanup = bindTicketCodeEditor(form, draft, ({previousRecord={...draft},automatic=false,codeStatus='',railFields,rescan,scannedFields}={}) => {
    if(automatic){
      refreshFieldSources(form,draft);
      refreshPreview();
      return;
    }
    if (lookupContext(previousRecord)!==lookupContext(draft)) {
      if (rescan) delete draft.flightTrack;
      clearEditorLookupValues();
    }
    if (!flight && (railFields || draft.template !== previousRecord.template)) {
      const scannedRailQR = railFields ? { ...railFields, type:'rail' } : undefined;
      editRecord(draft, { imported, preserve: true, original, scannedRailQR });
      document.querySelector('#editor-form #code-status').textContent=codeStatus;
      return;
    }
    refreshRailReceipt(form, editor);
    if(!flight)refreshRailPhotoLock(form,draft);
    updatePersonalFields(previousRecord);
    editor.dirty=true;
    if (flight) {
      for (const field of scannedFields ?? []) if (FLIGHT_SHARED_FIELDS.includes(field)) sharedEdits.add(field);
      if (hasOriginalBoardingCode(draft) !== Boolean(form.elements.marketingFlightNumber)) {
        form.querySelector('[data-flight-number-field]').innerHTML = flightNumberField(draft);
        form.querySelector('[data-boarding-fields="loyalty"]').outerHTML = boardingLoyaltyEditor(draft);
      } else refreshMembershipPicker(form, draft);
    }
    refreshFieldSources(form,draft);
    refreshTicketFieldLocks(form,draft);
    const journey=form.querySelector('[data-boarding-journey]');
    if(journey)journey.innerHTML=boardingJourneyMarkup(draft);
    refreshPreview();
  }, {
    onCameraStart:stopRailCamera,
    profile:state.settings.profile, referenceURL:localFileURL, editingSaved,
    savedService: serviceFixed ? original.service : '',
    isCurrent:() => form.isConnected && !form.dataset.pending && canWrite() && isArchiveContext(context),
    autoRead:draft.type==='rail' && !!localFileURL && !draft.ticketCode
  });
  form.addEventListener('input', event => {
    if (event.target.matches('[data-rail-query-date]') || event.target.closest('[data-code-editor],[data-flight-stop-editor],[data-rail-review],[data-profile-loyalty]')) return;
    const target=event.target;
    const dateKey=target.closest('[data-journey-date]')?.dataset.journeyDate;
    const changedKey=target.name || (target.matches('[data-seat-preset]') ? 'seatClass'
      : target.matches('[data-seat-number],[data-berth]') ? 'seat'
      : target.matches('[data-rail-points-fare]') ? 'price'
      : target.matches('[data-rail-standing]') ? 'railStanding' : '');
    if (!lookupApplying && changedKey === 'type') {
      if (typeFixed || ticketFieldLocked(draft,'type')) { form.elements.type.value=draft.type; return; }
      if (['rail','flight'].includes(event.target.value) && event.target.value !== draft.type) {
        editRecord(newPersonalRecord(event.target.value));
        editor.dirty=true;
        return;
      }
    }
    if (!lookupApplying && ((serviceFixed && changedKey === 'service') || ticketFieldLocked(draft, changedKey) ||
        (dateKey && railImportFieldLocked(draft, dateKey)))) {
      refreshTicketFieldLocks(form,draft);return;
    }
    if (target.matches('[data-rail-standing]')) {
      if(ticketFieldLocked(draft,'seat')){refreshTicketFieldLocks(form,draft);return;}
      draft.railStanding = target.checked;
      if (draft.railStanding) draft.seat = '';
      markManualFields(draft, ['railStanding']);
      editRecord(draft, { imported, preserve: true, original });
      return;
    }
    const previousRecord={...draft}, previousQuery=lookupContext(draft);
    if (!lookupApplying && event.target.name === 'passenger') editor.passengerEdited = true;
    const data = new FormData(form);
    for (const [key, value] of data) {
      if ((serviceFixed && key === 'service') || !FIELDS.includes(key) || JOURNEY_DATE_FIELDS.includes(key) || ticketFieldLocked(draft, key)) continue;
      draft[key] = DAY_OFFSET_FIELDS.includes(key) && value !== '' ? Number(value) : value;
    }
    for(const key of JOURNEY_DATE_FIELDS)if(form.elements[key+'Year'])draft[key]=readTicketDate(form,key,draft);
    if (!flight && !ktx) {
      if (changedKey === 'electronicTicketNumber') {
        if (ticketFieldLocked(draft, 'railInvoice')) target.value = draft.railInvoice.electronicTicketNumber;
        else {
          const electronicTicketNumber = target.value.normalize('NFKC').trim();
          if (electronicTicketNumber) draft.railInvoice = { electronicTicketNumber };
          else delete draft.railInvoice;
          markManualFields(draft, ['railInvoice']);
        }
      }
      if(!ticketFieldLocked(draft,'railStanding') && !ticketFieldLocked(draft,'seat'))draft.railStanding = form.querySelector('[data-rail-standing]').checked;
      draft.ticketMarks = collectMarks(form).filter(mark => mark.text);
      if (target.matches('[data-rail-points-fare]')) draft.price = target.checked ? RAIL_POINTS_FARE : '';
      if (data.get('template') === 'rail-receipt' && form.querySelector('[data-refund-receipt]')?.checked) {
        draft.template = 'rail-refund-receipt';
        if (draft.price === RAIL_POINTS_FARE) draft.price = '';
      }
      if (isRailReceiptTemplate(draft.template) && form.querySelector('[data-rail-show-issuer]')?.checked) draft.railShowIssuer = true;
      else delete draft.railShowIssuer;
    }
    normalizePlaces(draft);
    if(!lookupApplying){
      const key=changedKey || (target.matches('[data-refund-receipt]') ? 'template' : '');
      if(event.target.closest('.ticket-mark-row'))markManualFields(draft,['ticketMarks']);
      if (dateKey) {
        if (!barcodeDateDay(previousRecord, dateKey)) markManualFields(draft, [dateKey]);
        const year = form.elements[dateKey + 'Year'];
        markFieldSources(draft, [year.name], 'manual');
      }
      else if(FIELDS.includes(key))markManualFields(draft,[key,...(['origin','destination'].includes(key) ? [key+'Code'] : [])]);
      if (key === 'boardingTime' && draft.boardingTime !== previousRecord.boardingTime && isLookupValue(draft, 'boardingDayOffset')) {
        writeEditorFields(applyLookupValues(draft, { boardingDayOffset: '' }, false));
      }
      if (flight && [...BOARDING_LOYALTY_FIELDS, 'service', 'operatingFlightInput', 'marketingFlightNumber'].includes(key)) {
        if (applyFlightMembership(draft, state.settings.profile, { planEdited: key === 'frequentFlyerCarrier' })) {
          for (const field of BOARDING_LOYALTY_FIELDS) form.elements[field].value = draft[field];
        }
        refreshMembershipPicker(form, draft);
      }
      if (sharedEdits && FLIGHT_SHARED_FIELDS.includes(key)) sharedEdits.add(key);
      if (previousQuery!==lookupContext(draft)) clearEditorLookupValues();
    }
    if (draft.railJourney && !railJourneyMatches(draft)) draft.railJourney='';
    editor.dirty = true;
    if (!flight && previousRecord.template !== draft.template) {
      const nextKtx = isKtxTicket(draft);
      if (ktx !== nextKtx) {
        clearEditorLookupValues();
        const resetFields = ['service', 'origin', 'destination', 'originCode', 'destinationCode', 'price', 'railRoute',
          'departureTime', 'arrivalDayOffset', 'arrivalTime',
          'railJourney', 'railMileage', 'railModel', 'railStanding', 'ticketMarks', 'passenger', 'identity', 'seatClass', 'issuer', 'saleCode',
          'railBureau', 'railRunner', 'railCarOwner', 'railTrainsets', 'railPowerSupply', 'railPlatform', 'orderNumber', 'ticketNumber'];
        draft.lockedFields = draft.lockedFields.filter(key => !resetFields.includes(key));
        for (const key of resetFields) {
          draft[key] = key === 'ticketMarks' ? [] : key === 'railStanding' ? false : '';
          delete draft.fieldSources[key];
        }
        editor.passengerEdited = false;
        draft.departureZone = draft.arrivalZone = nextKtx ? KTX_ZONE : 'Asia/Shanghai';
      }
      editRecord(draft, { imported, preserve: true, original });
      return;
    }
    if(flight)updatePersonalFields(previousRecord);
    refreshFieldSources(form,draft);
    refreshTicketFieldLocks(form,draft);
    refreshPreview();
  });
  form.addEventListener('click', event => {
    const add = event.target.closest('[data-mark-add]'), remove = event.target.closest('[data-mark-remove]');
    if (!add && !remove) return;
    const marks = collectMarks(form);
    if (add) {
      if (marks.length >= 4) return toast('每张票最多添加4个标识', true);
      marks.push({ text: '', shape: 'circle', offsetX: 0, offsetY: 0 });
    } else marks.splice(Number(remove.dataset.markRemove), 1);
    draft.ticketMarks = marks.filter(mark => mark.text);markManualFields(draft,['ticketMarks']); editor.dirty = true;
    form.querySelector('#mark-rows').innerHTML = markRows(marks);
    refreshFieldSources(form,draft);
    refreshPreview();
    if (add) form.elements[`markText-${marks.length - 1}`].focus();
  });
  const showError = ticketFormFeedback(form, () => draft);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.dataset.pending || waitingForLookup) return;
    if (pendingLookup) {
      waitingForLookup = true;
      const submit = form.querySelector('[type="submit"]'), originalLabel = submit.innerHTML;
      submit.textContent = '正在补全行程…';
      try { await pendingLookup; }
      finally {
        waitingForLookup = false;
        if (form.isConnected) submit.innerHTML = originalLabel;
      }
      if (!form.isConnected) return;
    }
    const railReview = form.querySelector('[data-rail-review]:not([hidden])');
    if (railReview) { railReview.querySelector('h3').focus(); return; }
    let release, saveError;
    let returnToEditor = false;
    try {
      if (!isArchiveContext(context)) throw new Error('票库已变化，请保留输入并重新打开票据。');
      const mainService = flight && !hasOriginalBoardingCode(original) ? draft.marketingFlightNumber || draft.service : draft.service;
      if (serviceFixed && mainService !== flightLookupService(original)) {
        throw new Error(flight ? '已保存的机票不能更改航班号' : '已保存的火车票不能更改车次');
      }
      for(const key of JOURNEY_DATE_FIELDS)if(form.elements[key+'Year']){
        try{draft[key]=readTicketDate(form,key,draft,{strict:true});}catch(error){error.fields??=[key];throw error;}
      }
      validateTicketForm(draft);
      if (ktx) {
        const range = ktxRange(draft), previousRoute = railRouteMatches(draft) ? draft.railRoute : null;
        draft.railRoute = range && ktxService(draft.service) ? buildKtxRoute(draft, range, previousRoute?.queriedAt) : '';
        draft.railMileage = range ? ktxMileage(range) : '';
        markFieldSources(draft, ['railRoute', 'railMileage'], 'generated');
      }
      flightStopEditor?.commit();
      const saveDraft = flight ? flightEntryRecord(restoreUneditedSharedFields({ ...draft })) : draft;
      if (flight) {
        if (draft.operatingFlightInput && !flightCarrierCode(draft.operatingFlightInput)) {
          throw Object.assign(new Error('请填写完整的实际承运航班号，如 CA1234。'), { fields: ['operatingFlightInput'] });
        }
        const registration = normalizeAircraftRegistration(saveDraft.aircraftRegistration, { requireBHyphen: true });
        if (saveDraft.aircraftRegistration.trim() && !registration) {
          throw Object.assign(new Error('飞机编号格式不正确，如 B-1234。'), { fields: ['aircraftRegistration'] });
        }
        setAircraftRegistration(saveDraft, registration);
      }
      const checked = validateRecord({ ...saveDraft, updatedAt: now(), sources: draft.sources.length ? draft.sources : [{ kind: 'manual', label: '录入', at: now() }] });
      const warnings = flightTimeWarnings(checked);
      release = freezeForm(form, warnings.length ? '核对时间…' : '保存中…');
      if (warnings.length) {
        if (!(await reviewFlightTimes(warnings))) { returnToEditor = true; return; }
        if (!form.isConnected || !isArchiveContext(context)) return;
        form.querySelector('[type="submit"]').innerHTML = icon('refresh', 'spin') + '保存中…';
      }
      let result;
      if (editingSaved && !imported) {
        await persist([], { ticket: checked, original, sharedEdits });
      } else {
        result = await saveReviewedTicket(checked, form, context, sharedEdits);
        if (!result) return;
      }
      if (!isArchiveContext(context) || !form.isConnected) return;
      closeModal(true);
      if (result) {
        if (imported) navigate('archive');
        toast(savedMessage(result.added || result.enriched ? `已新增 ${result.added} 张，补充 ${result.enriched} 张票据` : '票夹已有这张票据'));
      } else {
        resumeMissingTickets(missingReview, context);
        render();
        toast(savedMessage());
      }
    } catch (error) {
      saveError = error;
    } finally {
      if (release) {
        release();
        applyAccessPolicy();
      }
      if (returnToEditor && form.isConnected) form.querySelector('[type="submit"]').focus();
    }
    if (saveError) showError(saveError);
  });
  function applyEditorLookup(changes, source) {
    lookupApplying=true;
    try {
      changes = applyLookupValues(draft,changes,!!source,source);
      writeEditorFields(changes);
      if (!flight && Object.hasOwn(changes, 'railRoute')) routePreview.refresh();
      if (flight) {
        for (const side of ['origin', 'destination']) if (changes[side] || changes[side + 'Code']) {
          const input = form.elements[side];
          input.value = draft[side + 'Code'] || draft[side];
          input.dispatchEvent(new window.Event('input', { bubbles: true }));
          input.dispatchEvent(new window.Event('change', { bubbles: true }));
        }
        normalizePlaces(draft);
        if (changes.flightStop) flightStopEditor.refresh();
        routePreview.refresh();
      }
      if (!draft.sources.length) draft.sources.push({ kind: 'manual', label: '录入', at: now() });
      if (source && !draft.sources.some(item => item.kind === source.kind && item.label === source.label)) draft.sources.push(source);
      form.elements.service.dispatchEvent(new window.Event('input', { bubbles: true }));
    } finally {lookupApplying=false;}
  }
  if (flight) flightLookupCleanup = bindFlightLookup(form, {
    getRecord: () => flightStopEditor.edited ?
      { ...draft, flightStop: flightStopEditor.preview(), fieldSources: { ...draft.fieldSources, flightStop: 'manual' } } : draft,
    getKey: flightKey, canQuery: canWrite, desktop: supportsBrowserConnector, apply: applyEditorLookup,
    applyTrack: track => {
      draft.flightTrack = track;
      editor.dirty = true;
      routePreview.refresh();
    },
    reviewBoarding: reviewFlightBoarding, onPending: trackLookup
  });
  else if (ktx) railLookupCleanup = bindKtxLookup(form, {
    getRecord: () => draft, canQuery: canWrite, apply: applyEditorLookup, onPending: trackLookup
  });
  else railLookupCleanup = bindRailLookup(form, {
    getRecord: () => draft, canQuery: canWrite, scannedRail, scannedRailQR, railPointsTrip, apply: applyEditorLookup,
    pickRoute: reviewRailRoutes, onPending: trackLookup
  });
  applyAccessPolicy();
  if (missingReview && !preserve) focusMissingTicketField(form, draft, missingReview.metric);
}
function importStatus(message) { const el = document.querySelector('#import-status'); if (el) el.textContent = message; }
function archiveContext() {
  return { binding: activeBinding(state), generation: state.syncMeta.generation || '', epoch: authEpoch };
}
function advanceImportView() {
  importView++;
  if (imports.task?.kind !== 'backup') imports.task = null;
}
function startImport(kind) {
  if (!canWrite()) { toast('当前仅可查看缓存', true); return null; }
  if (imports.task) { toast('正在处理另一项请求，请稍候', true); return null; }
  return imports.task = { kind, context: archiveContext(), view: importView };
}
function finishImport(task) {
  if (imports.task !== task) return false;
  imports.task = null;
  return true;
}
function currentImport(task) {
  return root.isConnected && imports.task === task && isArchiveContext(task.context);
}
async function currentArchive(context) {
  const { github, d1, syncMeta, archiveResetProgress } = await db.atomic(['github', 'd1', 'syncMeta', 'archiveResetProgress']);
  return root.isConnected && !archiveResetProgress && isArchiveContext(context) &&
    activeBinding({ config: github, d1 }) === context.binding && (syncMeta?.generation || '') === context.generation;
}
async function acceptsImport(task) {
  return currentImport(task) && await currentArchive(task.context) && currentImport(task);
}
function mayOpenImport(task) {
  return canWrite() && (!task || task.view === importView) && !modalRoot.querySelector('dialog');
}
function clearImportedWork() {
  if (editor?.imported || modalRoot.querySelector('[data-backup-restore],#rail-points-form')) closeModal(true);
  imports.task = null;
  imports.backup = null;
  imports.railPoints = null;
}
async function importBackup(file) {
  const task = startImport('backup');
  if (!task) return;
  applyAccessPolicy();
  importStatus('正在读取备份…');
  try {
    if (file.size > 50 * 1024 * 1024) throw new Error('文件超过50MB');
    const content = JSON.parse(await file.text());
    if (!await acceptsImport(task)) return;
    if (imports.backup) throw new Error('已有一份备份等待确认，请先处理');
    imports.backup = { data: readFullBackup(content), context: task.context };
    if (mayOpenImport(task)) openQueuedBackup();
    else if (!state.showDemo && !modalRoot.querySelector('dialog')) render();
  } catch (error) {
    if (currentImport(task) && !state.showDemo) fail(error);
  } finally {
    if (finishImport(task)) {
      importStatus('');
      applyAccessPolicy();
    }
  }
}
function queuedBackupButton() {
  return imports.backup ? '<div class="button-row"><button class="button secondary" data-action="review-uploaded-backup">继续恢复已读取的备份</button></div>' : '';
}
function openQueuedBackup() {
  const queued = imports.backup;
  if (!queued || !isArchiveContext(queued.context) || !mayOpenImport()) return;
  reviewFullBackup(queued.data, queued.context);
}
function reviewFullBackup(backup, context) {
  const count = backup.records.filter(record => !record.deleted).length;
  openModal(modalHead('导入 JSON 备份', '备份将与当前票库合并，已删票据按新票导入。个人资料和飞常准 MCP 设置以备份为准。') +
    `<form class="detail-body" data-backup-restore><p>${count} 张票据</p><p class="form-error" role="alert"></p><div class="reset-actions"><button type="button" class="button secondary" data-action="discard-uploaded-backup">取消</button><button class="button primary" type="submit">恢复票库和设置</button></div></form>`);
  const form = modalRoot.querySelector('[data-backup-restore]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (state.saving || !isArchiveContext(context)) return;
    const release = freezeForm(form, '正在恢复…');
    try {
      await persist(backup.records, { backupSettings: backup.settings });
      if (!isArchiveContext(context)) return;
      imports.backup = null;
      state.profileDraft = null; state.profileBase = null; state.profileDirty = false; state.flightKeyDraft = null;
      closeModal(true);
      render();
      toast(savedMessage('已恢复票库和设置'));
      if (isArchiveContext(context)) {
        backupRestoreOffer = state.syncMeta.pending
          ? { ...context, revision: state.syncMeta.revision, connections: backup.connections } : null;
        if (!backupRestoreOffer) offerBackupConnection(backup.connections);
        renderSyncState();
      }
    } catch (error) { form.querySelector('.form-error').textContent = error.message; }
    finally { release(); }
  });
}
function isArchiveContext(context) {
  return context.epoch === authEpoch && context.binding === activeBinding(state) &&
    context.generation === (state.syncMeta.generation || '');
}
function missingBackupConnection(connections) {
  if (!state.d1 && state.config?.id && connections.d1) return 'd1';
  if (state.d1 && !state.config?.id && connections.github) return 'github';
  return '';
}
function backupRestoreMarkup() {
  if (!backupRestoreOffer) return '';
  const provider = missingBackupConnection(backupRestoreOffer.connections);
  if (state.syncMeta.pending) {
    return `<p class="import-status" role="status">备份已导入，等待同步。${provider ? '同步后可以添加备份中的连接。' : ''}</p>`;
  }
  if (!provider) return '';
  const name = provider === 'd1' ? 'Cloudflare D1' : 'GitHub';
  return `<div class="button-row"><button type="button" class="button secondary" data-action="continue-backup-restore">添加备份中的 ${name} 连接</button></div>`;
}
function continueBackupRestore() {
  const offer = backupRestoreOffer;
  if (!offer || state.syncMeta.pending || !isArchiveContext(offer)) return;
  backupRestoreOffer = null;
  offerBackupConnection(offer.connections);
  renderSyncState();
}
function offerBackupConnection(connections) {
  const missing = missingBackupConnection(connections);
  if (!missing) return;
  const name = missing === 'd1' ? 'Cloudflare D1' : 'GitHub';
  const target = connections[missing];
  const context = { binding: activeBinding(state), generation: state.syncMeta.generation || '', epoch: authEpoch };
  const label = missing === 'd1' ? target.url : target.owner + '/' + target.repo;
  openModal(modalHead('是否添加 ' + name + ' 连接', e(label)) +
    '<div class="detail-body"><div class="reset-actions"><button type="button" class="button secondary" data-action="close-modal">跳过</button><button type="button" class="button primary" data-connect-from-backup>继续连接</button></div></div>');
  modalRoot.querySelector('[data-connect-from-backup]').addEventListener('click', () => {
    if (!isArchiveContext(context) || state.syncMeta.pending || missingBackupConnection(connections) !== missing) { closeModal(true); return; }
    if (missing === 'd1') state.d1Draft = { ...target, target };
    else state.connectionDraft = { ...target, target };
    closeModal(true);
    navigate('data');
    const form = root.querySelector(missing === 'd1' ? '#d1-form' : '#github-form');
    form?.scrollIntoView?.({ block: 'center' });
    form?.querySelector(target.token ? '[type="submit"]' : '[name="token"]')?.focus();
  });
}
async function connectCloud(form, errorKey, action) {
  if (state.connecting || state.saving || state.githubBackingUp || state.resetting || state.archiveResetProgress) return false;
  state.connecting = true;
  state[errorKey] = '';
  const release = freezeForm(form, '连接中…');
  try {
    if (!navigator.onLine) throw new Error('请联网后连接云端票库');
    return await withCloudLock(action);
  } catch (error) { state[errorKey] = error.message; return false; }
  finally { state.connecting = false; release(); render(); }
}
async function chooseBindingSource(github, d1, d1Snapshot) {
  const [githubPreview, d1Preview] = await Promise.all([github.read(), d1Snapshot ?? d1.read()]);
  assertLinkTargets(github, d1, githubPreview, d1Preview);
  const previews = { githubSnapshot: githubPreview, d1Snapshot: d1Preview };
  if (hasCloudLink(github, d1, githubPreview, d1Preview)) return publishCloudLink(github, d1, previews);
  const count = snapshot => snapshot.records.filter(record => !record.deleted).length;
  const repo = github.config.owner + '/' + github.config.repo;
  const source = await new Promise(resolve => {
    openModal(modalHead('选择保留哪边的票库') +
      `<form id="archive-source-form" class="detail-body"><fieldset class="conflict"><legend>作为数据来源</legend>
        <label><input type="radio" name="archive-source" value="github" required /><span><strong>GitHub · ${count(githubPreview)} 张</strong><small>${e(repo)}</small></span></label>
        <label><input type="radio" name="archive-source" value="d1" required /><span><strong>Cloudflare D1 · ${count(d1Preview)} 张</strong><small>${e(d1.config.url)}</small></span></label>
      </fieldset><div class="reset-actions"><button type="button" class="button secondary" data-action="close-modal">取消</button><button type="submit" class="button primary">继续</button></div></form>`);
    const form = modalRoot.querySelector('#archive-source-form');
    modalCancel = () => resolve(null);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const choice = form.elements['archive-source'].value;
      if (!choice) return;
      modalCancel = null;
      closeModal(true);
      resolve(choice);
    });
  });
  if (!source) return null;
  const fromGitHub = source === 'github';
  const name = fromGitHub ? 'GitHub' : 'D1';
  const destination = fromGitHub ? 'D1' : 'GitHub';
  const details = fromGitHub ? d1.config.url : repo;
  if (!await requireArithmetic('确认覆盖 ' + destination,
    `用 ${name} 的票据、个人资料、MCP 和账号设置覆盖 ${details} 的行迹数据。两套连接凭证会保存在两边，并留在 Git 历史中。绑定后由 D1 日常同步，GitHub 可手动备份。`, '覆盖并绑定')) return null;
  return bindArchivePair(github, d1, source, previews);
}

async function restoreLinkedD1(captured, github, snapshot) {
  if (captured.d1 || !snapshot?.settings?.connections?.d1) return false;
  const link = pairedD1(snapshot, github.config);
  if (!link) throw new Error('GitHub 票库中的 D1 绑定与此仓库身份不符，请直接登录 D1。');
  if (captured.meta.pending) throw new Error('此 GitHub 仓库已绑定到 D1。请先导出本机待确认的修改，再重新登录。');
  const { token: credential, ...config } = link;
  let remote;
  try {
    if (!credential) throw new Error('缺少 D1 凭证');
    remote = await new D1Store(config, credential, fetch, { signal: github.signal }).read();
  } catch (error) {
    throw new Error('GitHub 已与 D1 绑定，但暂时无法连接 D1。' + error.message);
  }
  if (wasUnlinked(remote)) throw new Error('D1 关联已解除，请直接登录 D1。');
  assertLinkTargets(github, { config }, snapshot, remote);
  useSnapshot(await activateD1(captured, config, remote, {
    credential, github, cloudLinkReady: !!sameGitHubAccount(pairedGitHub(remote, config), github.config)
  }));
  state.connectionStatus = 'online';
  state.resetRequest = null;
  state.d1Replacement = null;
  state.pendingConflicts = [];
  announce();
  return true;
}

async function readPrimaryGitHub(captured, github) {
  const index = await github.readArchiveIndex();
  if (await restoreLinkedD1(captured, github, index.snapshot)) return null;
  return github.read(index);
}

async function restoreLinkedGitHub(d1, snapshot) {
  const link = pairedGitHub(snapshot, d1.config);
  if (!link) return null;
  const { token: secret, ...config } = link;
  const github = new GitHubStore(config, secret);
  try {
    if (!secret) throw new Error('缺少 GitHub 凭证');
    await github.verify();
    const { snapshot: repo } = await github.readArchiveIndex();
    assertLinkTargets(github, d1, repo, snapshot);
    return github;
  } catch (error) {
    state.githubError = 'D1 已连接，GitHub 备份需要重新登录。' + error.message;
    return { config, token: '' };
  }
}

async function recoverGitHubBackup(captured, d1, remote) {
  if (captured.config || state.config || !pairedGitHub(remote, d1.config)) return;
  const github = await restoreLinkedGitHub(d1, remote);
  useSnapshot(await bindRepository(github.config, captured.d1, github.token, true));
  announce();
}
async function completeExistingCloudLink() {
  if (!state.d1 || !state.config?.id || !d1Token() || !token() || state.syncMeta.pending || state.archiveResetProgress) return;
  try {
    const updated = await withCloudLock(async () => {
      const captured = await readSyncState();
      if (!state.d1 || !captured.d1 || !captured.config?.id || !token() || !d1Token() || captured.meta.pending || captured.archiveResetProgress ||
          state.saving || state.resetting || state.connecting || await db.get('cloudLinkReady', false)) return false;
      const github = new GitHubStore(clone(captured.config), token());
      const archive = await publishCloudLink(github, new D1Store(captured.d1, d1Token()));
      if (archive.head === captured.meta.head && archive.generation === (captured.meta.generation || '')) {
        await db.set('cloudLinkReady', true);
        return false;
      }
      useSnapshot(await activateD1(captured, captured.d1, archive, { cloudLinkReady: true }));
      state.connectionStatus = 'online';
      announce();
      return true;
    });
    if (updated) renderSyncState();
  } catch {
    // A device can keep using D1 when its backup cannot be reached.
  }
}
async function connectGitHub(event) {
  event.preventDefault();
  if (token()) return;
  const form = event.target;
  captureConnectionDraft(form);
  const { owner, repo, token: secretInput, target } = state.connectionDraft;
  const secret = secretInput.trim();
  const attached = await connectCloud(form, 'githubError', async () => {
    const captured = await readSyncState({ session: true });
    if (captured.credentials.github) return false;
    const verifiedTarget = target?.owner === owner.trim() && target?.repo === repo.trim() ? { id: target.id, branch: target.branch } : {};
    const config = { ...(captured.config || verifiedTarget), owner: owner.trim(), repo: repo.trim() };
    const github = new GitHubStore(config, secret);
    await github.verify();
    if (captured.d1 && !captured.config?.id) {
      if (!d1Token() || captured.meta.pending) throw new Error('请先连接并同步 D1 票库');
      const remote = await chooseBindingSource(github, new D1Store(captured.d1, d1Token()));
      if (!remote) return false;
      useSnapshot(await activateD1(captured, captured.d1, remote, { github, cloudLinkReady: true }));
      clearArchiveView();
      state.d1Replacement = null;
      state.connectionStatus = 'online';
      toast('已绑定两边票库，日常同步使用 D1');
    } else {
      if (!captured.d1) {
        const { snapshot } = await github.readArchiveIndex();
        if (await restoreLinkedD1(captured, github, snapshot)) {
          state.connectionDraft = null;
          toast('已连接 GitHub 和关联的 D1 票库');
          return true;
        }
      }
      useSnapshot(await bindRepository(config, captured.d1, secret, captured.d1 ? false : undefined));
    }
    state.connectionDraft = null;
    announce();
    return true;
  });
  if (attached && !state.d1) await doSync();
  else if (attached) await completeExistingCloudLink();
}
async function connectD1(form) {
  if (d1Token()) return;
  const { url, token: secretInput, target } = state.d1Draft;
  const secret = secretInput.trim();
  const attached = await connectCloud(form, 'd1Error', async () => {
    const captured = await readSyncState({ session: true });
    if (captured.credentials.d1) return false;
    const address = workerURL(url.trim());
    if (captured.d1 && captured.d1.url !== address) throw new Error('本机票库已绑定其他 D1 地址');
    if (!secret || /\s/.test(secret)) throw new Error('请填写部署 Worker 时设置的访问凭证');
    const config = { url: address, id: captured.d1?.id ?? (target?.url === address ? target.id : undefined) };
    const d1 = new D1Store(config, secret);
    let remote = await d1.read();
    config.id = remote.id;
    if (!captured.d1 && captured.config?.id) {
      if (captured.meta.pending) throw new Error('请先同步 GitHub 中的待提交修改，再切换到 D1');
      if (!token()) throw new Error('请先登录 GitHub，以读取要迁移的票库');
      const github = new GitHubStore(clone(captured.config), token());
      await github.verify();
      remote = await chooseBindingSource(github, d1, remote);
      if (!remote) return false;
    }
    if (captured.d1) {
      await db.setMany([['d1Token', secret], ['cloudLinkReady', false]]);
      credentials.d1 = secret;
    } else {
      const github = captured.config ? null : await restoreLinkedGitHub(d1, remote);
      const cloudLinkReady = !!(captured.config || github);
      useSnapshot(await activateD1(captured, config, remote, { credential: secret, github, cloudLinkReady }));
      clearArchiveView();
      state.d1Replacement = null;
    }
    state.d1Draft = null;
    state.resetRequest = null;
    state.pendingConflicts = [];
    state.connectionStatus = 'checking';
    announce();
    return true;
  });
  if (attached) { await doSync(); await completeExistingCloudLink(); render(); }
}
async function backupGitHub() {
  if (!state.d1 || !state.config?.id || !token() || !canWrite() || state.saving || state.githubBackingUp) return;
  const { d1, config } = state;
  state.githubBackingUp = true; render();
  try {
    const { changed } = await withCloudLock(async () => {
      const captured = await readSyncState();
      if (activeBinding(captured) !== activeBinding({ d1, config }) || !sameGitHubAccount(captured.config, config) || captured.meta.pending || captured.archiveResetProgress || !canWrite() || state.saving) throw new Error('云端状态已变化，请重新发起备份');
      const result = await backUpToGitHub(new D1Store(d1, d1Token()), new GitHubStore(clone(config), token()));
      githubBackupReceipt = { pair: githubBackupPair(d1, config), head: result.sourceHead, generation: result.generation || '', at: now() };
      try { await db.set('githubBackupReceipt', githubBackupReceipt); announce(); }
      catch { toast('备份已确认，本机未能记录备份时间', true); }
      return result;
    });
    toast(changed ? '已将 D1 票库备份到 GitHub' : 'GitHub 已有相同的备份');
  } catch (error) { fail(error); }
  finally { state.githubBackingUp = false; render(); }
}
function clearArchiveView() {
  pageScroll.clear();
  backupRestoreOffer = null;
  closeModal(true);
  clearImportedWork();
  archiveSelected.clear();
  Object.assign(state, {
    profileDraft: null, profileBase: null, profileDirty: false, profileError: '',
    flightKeyDraft: null, flightResult: null, flightResultYear: null, settingsError: '',
    filters: searchOptions(), syncMessage: '',
    pendingConflicts: [], resetRequest: null, d1Draft: null, d1Error: '', connectionStatus: 'auth'
  });
  resetPromptHead = '';
}
function invalidateCloudSession() {
  authEpoch++;
  clearImportedWork();
  syncAbort?.abort();
  clearTimeout(syncTimer);
  state.connectionStatus = 'auth';
  state.syncMessage = '';
}
function clearSignedOutArchive() {
  clearArchiveView();
  state.connectionDraft = null;
  state.githubError = '';
  state.showDemo = false;
  state.d1Replacement = null;
}
async function clearCloudSession() {
  useSnapshot(await signOutCloud());
  clearSignedOutArchive();
  announce({ clearView: true });
}
async function disconnectCloud() {
  if (state.connecting || state.saving || state.resetting || state.githubBackingUp) return;
  const paired = bothClouds();
  const pending = state.syncMeta.pending ? '待同步的修改也会从本机清除。' : '';
  if (!window.confirm((paired ? '退出 GitHub 和 D1？' : '退出登录？') + '本机会清除票库缓存。' + pending)) return;
  invalidateCloudSession();
  await withCloudLock(clearCloudSession);
  render();
  toast(paired ? '已退出两个账号并清除本机缓存' : '已退出，本机票库已清空');
}
async function doSync(resolutions = {}, { retryRejected = false } = {}) {
  if (state.resetting || state.archiveResetProgress) return false;
  if (syncPromise) return syncPromise;
  if (!hasCloud() || !cloudToken()) { state.connectionStatus = 'auth'; renderSyncState(); return false; }
  if (state.syncMeta.rejection && !retryRejected) {
    state.connectionStatus = 'rejected';
    renderSyncState();
    return false;
  }
  if (!navigator.onLine) {
    if (state.connectionStatus === 'checking') state.connectionStatus = state.syncMeta.verified ? 'online' : 'offline';
    renderSyncState();
    return false;
  }
  const epoch = authEpoch, binding = activeBinding(state);
  const run = async () => {
    state.syncing = true; state.syncMessage = ''; renderSyncState();
    let retryAt = 0, needsRetry = false, captured;
    try {
      if (epoch !== authEpoch) return false;
      syncAbort = new AbortController();
      captured = await readSyncState();
      if (captured.archiveResetProgress) { useSnapshot(captured); return false; }
      if (activeBinding(captured) !== binding) { useSnapshot(captured); needsRetry = true; return false; }
      if (captured.meta.rejection && !retryRejected) {
        useSnapshot(captured);
        state.connectionStatus = 'rejected';
        return false;
      }
      const { d1, meta } = captured;
      const signal = syncAbort.signal;
      const cached = meta.verified ? { id: d1?.id, records: captured.base, settings: captured.settingsBase, head: meta.head, generation: meta.generation || '' } : null;
      const store = d1 ? new D1Store(d1, d1Token(), fetch, { signal, cached }) : new GitHubStore(clone(captured.config), token(), fetch, { signal });
      const needsMerge = meta.pending || !meta.verified || Object.keys(resolutions).length > 0;
      let result;
      if (!d1) {
        await store.verify();
        if (!needsMerge && await store.head() === meta.head) {
          if (await restoreLinkedD1(captured, store, cached)) return true;
          result = { ...cached, conflicts: [] };
        }
      }
      if (!result) for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const remoteSnapshot = d1 ? await store.read() : await readPrimaryGitHub(captured, store);
          if (epoch !== authEpoch) return false;
          if (!remoteSnapshot) return true;
          if (d1) {
            const generationChanged = remoteSnapshot.generation !== (meta.generation || '');
            if (!generationChanged) await recoverGitHubBackup(captured, store, remoteSnapshot);
            if (!needsMerge) {
              if (generationChanged) throw new ArchiveResetError(remoteSnapshot, true);
              result = { ...remoteSnapshot, conflicts: [] };
              break;
            }
          }
          result = await synchronize(store, captured.base, captured.records, resolutions, {
            baseHead: meta.head, baseGeneration: meta.generation || '', baseSettings: captured.settingsBase,
            localSettings: captured.settings, remoteSnapshot, readOnly: !needsMerge
          });
          break;
        } catch (error) {
          if (attempt >= 2 || ![409, 422].includes(error.status)) throw error;
        }
      }
      if (result.conflicts.length) { state.pendingConflicts = result.conflicts; state.connectionStatus = 'conflict'; return false; }
      if (epoch !== authEpoch) return false;
      const refreshed = !needsMerge && result.head !== captured.meta.head && await adoptVerifiedArchive(captured, result);
      const accepted = refreshed ? { ...refreshed, changed: true } : await acknowledgeSync(captured, result);
      useSnapshot(accepted);
      needsRetry = !!accepted.retry; state.connectionStatus = accepted.retry ? 'checking' : navigator.onLine ? 'online' : 'offline'; state.pendingConflicts = []; state.resetRequest = null; state.d1Replacement = null; syncFailures = 0; if (accepted.changed) announce();
      return !accepted.retry;
    } catch (error) {
      if (epoch !== authEpoch) return false;
      if (captured?.meta.pending && error.writeRejected) {
        try {
          const rejected = await rejectPendingChange(captured, error.message);
          if (epoch !== authEpoch) return false;
          useSnapshot(rejected);
          if (rejected.meta.rejection) {
            state.connectionStatus = 'rejected';
            announce();
            return false;
          }
        } catch (storageError) { error = storageError; }
      }
      if (captured?.d1 && error.code === 'ARCHIVE_RESET') {
        if (captured.config && wasUnlinked(error.snapshot)) {
          if (captured.meta.pending || state.saving || editor?.dirty || state.profileDirty) {
            state.connectionStatus = 'auth';
            state.syncMessage = '两边的关联已解除。请先导出本机待确认的修改，再退出并重新登录。';
          } else {
            invalidateCloudSession();
            await clearCloudSession();
            toast('仓库关联已解除，请重新选择要登录的票库');
          }
          return false;
        }
        if (!captured.meta.pending) {
          try {
            await recoverGitHubBackup(captured, new D1Store(captured.d1, d1Token()), error.snapshot);
            useSnapshot(await activateD1(captured, captured.d1, error.snapshot));
            Object.assign(state, { connectionStatus: 'online', pendingConflicts: [], d1Replacement: null, syncMessage: '' });
            announce();
            return true;
          } catch (localError) { error = localError; }
        } else state.d1Replacement = error.snapshot.head;
      }
      state.connectionStatus = !cloudToken() || ([401, 403].includes(error.status) && !error.retryAt) ? 'auth' : 'offline';
      state.syncMessage = error.message; retryAt = error.retryAt || 0; syncFailures++;
      if (!captured?.d1 && ['ARCHIVE_FILES_MISSING', 'ARCHIVE_RESET'].includes(error.code)) { state.resetRequest = error; queueMicrotask(() => { if (!modalRoot.querySelector('dialog') && resetPromptHead !== error.snapshot.head) { resetPromptHead = error.snapshot.head; showArchiveReset().catch(fail); } }); }
      return false;
    } finally {
      state.syncing = false; renderSyncState();
      if (state.syncMeta.pending && !['conflict', 'auth'].includes(state.connectionStatus)) {
        const delay = needsRetry || state.connectionStatus === 'online' ? 250
          : Math.max(retryAt - Date.now(), Math.min(120000, 5000 * 2 ** Math.min(syncFailures, 5)));
        queueSync(delay);
      }
    }
  };
  syncPromise = withCloudLock(run);
  try { return await syncPromise; } finally { syncPromise = null; }
}
async function discardRejectedChanges() {
  if (!state.syncMeta.rejection || state.syncing || state.saving ||
      !confirm('撤回本机待同步的修改？票夹会恢复到上次确认的版本。')) return;
  const captured = { config: state.config, d1: state.d1, meta: state.syncMeta };
  await withCloudLock(async () => {
    const snapshot = await discardRejectedChange(captured);
    backupRestoreOffer = null;
    useSnapshot(snapshot);
    state.connectionStatus = 'checking';
    announce({ discardedChange: { binding: activeBinding(snapshot), revision: snapshot.meta.revision } });
  });
  render();
  await doSync();
}
async function showFieldMigration() {
  if (!canMigrateFields()) return;
  const context = archiveContext();
  openModal(modalHead('迁移数据') + `
    <div class="detail-body" data-field-migration-loading>
      <p class="operation-status" role="status">${icon('refresh', 'spin')}正在检查主票库…</p>
      <p class="form-error" role="alert"></p>
      <button type="button" class="button secondary" data-action="close-modal">取消</button>
    </div>`);
  const loading = modalRoot.querySelector('[data-field-migration-loading]');
  try {
    const migration = await import('./archive-field-migration.js');
    const preview = await withCloudLock(async () => {
      const captured = await readSyncState({ session: true });
      if (captured.meta.pending || captured.archiveResetProgress || activeBinding(captured) !== context.binding || !isArchiveContext(context)) {
        throw new Error('本机票库已变化，请重新预览迁移');
      }
      const store = captured.d1 ? new D1Store(captured.d1, captured.credentials.d1)
        : new GitHubStore(clone(captured.config), captured.credentials.github);
      if (!captured.d1) await store.verify();
      const options = { preserveFields: true };
      const snapshot = captured.d1 ? await store.read(options) : await store.read(undefined, options);
      if (captured.meta.head && (captured.meta.generation || '') !== snapshot.generation) throw new Error('云端票库已重置，请先核对同步状态');
      if (!captured.d1) {
        if (snapshot.settings.connections?.d1) throw new Error('此仓库关联了 D1，请进入 D1 主票库后迁移');
        if (captured.meta.head && !snapshot.initialized) throw new Error('云端档案缺失，请先核对同步状态');
        await store.assertDescendant(captured.meta.head, snapshot.head);
      }
      return { captured, store, snapshot, plan: migration.planArchiveFieldMigration(snapshot) };
    });
    if (!loading.isConnected) return;
    const { captured, store, snapshot, plan } = preview;
    const target = captured.d1 ? 'Cloudflare D1 主票库' : `GitHub · ${captured.config.owner}/${captured.config.repo}`;
    const focus = modalFocus;
    openModal(modalHead('迁移预览') + migration.archiveFieldMigrationMarkup(plan, target));
    modalFocus = focus;
    const form = modalRoot.querySelector('[data-field-migration-form]');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!canMigrateFields() || form.dataset.pending) return;
      const restore = freezeForm(form, '正在迁移…');
      const errorOutput = form.querySelector('[data-field-migration-error]');
      errorOutput.textContent = '';
      state.saving = true;
      applyAccessPolicy();
      try {
        const accepted = await withCloudLock(async () => {
          if (!isArchiveContext(context) || !sameArchiveBaseline(await readSyncState(), captured)) {
            throw new Error('票库已变化，请重新预览迁移');
          }
          const head = await migration.writeArchiveFieldMigration(store, snapshot, plan);
          return adoptVerifiedArchive(captured, { ...snapshot, records: plan.validated, head });
        });
        if (accepted) {
          useSnapshot(accepted);
          state.connectionStatus = 'online';
          state.syncMessage = '';
          announce();
        }
        closeModal(true);
        toast('数据迁移已完成');
        if (!accepted) void doSync();
      } catch (error) {
        errorOutput.textContent = error.message;
      } finally {
        state.saving = false;
        restore();
        renderSyncState();
      }
    });
  } catch (error) {
    if (!loading.isConnected) return;
    loading.querySelector('[role="status"]').hidden = true;
    loading.querySelector('[role="alert"]').textContent = error.message;
  }
}
let resetPromptHead = '';
async function showArchiveReset(manual = false) {
  if (state.archiveResetProgress) return showResetResume();
  if ((!manual && state.d1) || state.resetting || state.connecting || state.saving || state.githubBackingUp ||
      modalRoot.querySelector('[data-reset-preparing],[data-archive-reset]')) return;
  if (!navigator.onLine) return toast('请先恢复网络连接再重置', true);
  const title = manual ? '重置仓库' : '采用新票库';
  openModal(modalHead(title) + '<div class="detail-body" data-reset-preparing><p class="operation-status" role="status">' +
    icon('refresh', 'spin') + '正在读取仓库状态…</p><p class="form-error" role="alert" data-reset-prepare-error></p><button class="button secondary" data-action="close-modal">取消</button></div>');
  const preparing = modalRoot.querySelector('[data-reset-preparing]');
  let captured, request, github, d1;
  try {
    captured = await readResetState();
    if (captured.archiveResetProgress) {
      useSnapshot(captured);
      if (preparing.isConnected) showResetResume();
      return;
    }
    if (!captured.config?.id && !captured.d1) throw new Error('请先连接票库再重置');
    if (captured.config?.id) {
      const secret = captured.credentials.github;
      if (!secret) throw new Error('请先登录 GitHub，再重置已绑定的票库');
      github = new GitHubStore(clone(captured.config), secret);
    }
    if (captured.d1) {
      const secret = captured.credentials.d1;
      if (!secret) throw new Error('请先登录 D1，再重置已绑定的票库');
      d1 = new D1Store(captured.d1, secret);
    }
    request = manual ? await prepareArchiveReset(github, d1, captured.settings) : state.resetRequest;
    if (!preparing.isConnected) return;
    if (!request) { closeModal(true); return; }
  } catch (error) {
    if (preparing.isConnected) {
      preparing.querySelector('[role="status"]').textContent = '暂时无法读取票库';
      preparing.querySelector('[data-reset-prepare-error]').textContent = error.message;
    }
    return;
  }

  const challenge = createArithmeticChallenge(), remoteReset = request.code === 'ARCHIVE_RESET';
  openModal(modalHead(remoteReset ? '采用新票库' : title) + archiveResetMarkup(request, captured, challenge));
  const form = modalRoot.querySelector('[data-archive-reset]'), submit = form.querySelector('[type="submit"]');
  let d1ResetId;
  const unlinkOption = form.elements['unlink-clouds'], keepOptions = form.querySelector('[data-keep-cloud]');
  unlinkOption?.addEventListener('change', () => {
    keepOptions.hidden = keepOptions.disabled = !unlinkOption.checked;
  });
  form.elements['confirm-reset'].addEventListener('change', event => { submit.disabled = !event.target.checked; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.elements['confirm-reset'].checked || state.resetting || state.connecting || state.saving || state.githubBackingUp) return;
    if (!checkArithmeticAnswer(challenge, form.elements['arithmetic-answer'].value)) {
      form.querySelector('[data-arithmetic-error]').textContent = '答案不正确，请重新计算';
      return;
    }
    const prior = state.archiveResetProgress;
    const unlink = prior?.unlink ?? !!unlinkOption?.checked;
    const keep = prior?.keep ?? form.elements['keep-cloud']?.value;
    if (unlink && !['github', 'd1'].includes(keep)) return;
    await runArchiveReset(form, async () => {
      const current = await readResetState();
      if (!sameArchiveBaseline(current, captured) || github && current.credentials.github !== github.token ||
          d1 && current.credentials.d1 !== d1.token) {
        throw new Error('本机数据已变化，请关闭窗口后重新确认');
      }
      if (current.archiveResetProgress?.id !== prior?.id) throw new Error('另一标签页已开始重置，请关闭窗口后继续');
      if (github && d1) {
        const progress = current.archiveResetProgress || await createPairedReset(request, captured, unlink, keep);
        if (!prior) await recordResetProgress(progress, null, captured);
        return finishPairedReset(progress, current);
      }
      let accepted;
      if (remoteReset) {
        await github.verify();
        const remote = await github.read();
        if (remote.head !== request.snapshot.head) throw new Error('新票库已有变化，请重新确认');
        accepted = await replaceWithRemote(captured, remote);
      } else if (d1) {
        let latest = await d1.read();
        const before = request.d1Snapshot;
        if (latest.head === before.head) {
          d1ResetId ||= crypto.randomUUID();
          latest = await d1.replace(before, [], before.settings, { resetId: d1ResetId });
        } else if (!d1ResetId || latest.head !== d1ResetId || latest.generation !== d1ResetId ||
            latest.records.length || !sameSettings(latest.settings, before.settings)) {
          throw new Error('D1 票库已有变化，请关闭窗口后重新确认');
        }
        accepted = await activateD1(captured, captured.d1, latest);
      } else {
        const reset = await github.resetRepository(request.snapshot.head, captured.settings);
        accepted = await replaceWithRemote(captured, reset);
      }
      return { accepted, remoteReset };
    });
    const progress = state.archiveResetProgress;
    if (progress && unlinkOption) {
      unlinkOption.checked = progress.unlink;
      unlinkOption.disabled = true;
      if (keepOptions) keepOptions.disabled = true;
    }
  });
}

async function recordResetProgress(progress, previous, captured) {
  await saveArchiveResetProgress(progress, previous, captured);
  state.archiveResetProgress = progress;
  announce();
}

async function finishPairedReset(progress, captured) {
  if (!matchesResetPair(progress, captured) || !captured.credentials.github || !captured.credentials.d1) {
    throw new Error('无法核对原来的两个仓库，请放弃续接后重新连接。');
  }
  const github = new GitHubStore(clone(captured.config), captured.credentials.github);
  const d1 = new D1Store(captured.d1, captured.credentials.d1);
  const result = await continuePairedReset(github, d1, progress, recordResetProgress);
  const { unlink, keep, id } = progress;
  const accepted = unlink
    ? await keepUnlinkedArchive(captured, keep, result[keep], (keep === 'd1' ? d1 : github).token, id)
    : await activateD1(captured, captured.d1, result.d1, { resetId: id });
  return { accepted, unlink, keep };
}

async function runArchiveReset(form, execute) {
  if (state.resetting || state.connecting || state.saving || state.githubBackingUp) return;
  if (!navigator.onLine) return toast('请先恢复网络连接再重置', true);
  state.resetting = true;
  invalidateCloudSession();
  const error = form.querySelector('[data-reset-error]');
  error.textContent = '';
  const release = freezeForm(form, '重置中…');
  try {
    if (syncPromise) await syncPromise;
    const { accepted, unlink, keep, remoteReset } = await withCloudLock(execute);
    useSnapshot(accepted);
    clearArchiveView();
    state.connectionDraft = null;
    state.githubError = '';
    Object.assign(state, {
      mapView: { layers: ['airway', 'railway'], year: 'all' }, limit: 48,
      connectionStatus: 'online', showDemo: false, d1Replacement: null
    });
    announce({ clearView: true });
    navigate('archive');
    toast(unlink ? '已完成重置和解除关联，继续使用 ' + (keep === 'd1' ? 'D1' : 'GitHub')
      : remoteReset ? '已采用新票库并清理旧数据' : '仓库已重置，个人资料和 MCP 设置已保留');
  } catch (failure) {
    if (form.isConnected) {
      const step = state.archiveResetProgress?.step;
      const status = step && step !== 'github' && step !== 'adopt' ? 'GitHub 已重置，D1 重置尚未确认。' : '';
      error.textContent = status + failure.message;
    }
  } finally {
    state.resetting = false;
    release();
    render();
  }
}

function showResetResume() {
  const progress = state.archiveResetProgress;
  if (!progress || state.resetting || state.showDemo) return;
  const keep = progress.keep === 'd1' ? 'Cloudflare D1' : 'GitHub';
  const description = progress.unlink ? '重置并解除关联，继续使用 ' + keep + '。' : '重置 GitHub 和 D1，保留关联。';
  openModal(modalHead('继续重置', description) + `<form class="detail-body" data-reset-resume>
    <p class="form-error" role="alert" data-reset-error></p><div class="reset-actions">
    <button class="text-button" type="button" data-action="abandon-archive-reset">放弃续接</button>
    <button class="button secondary" type="button" data-action="close-modal">关闭</button>
    <button class="button danger" type="submit">继续重置</button></div></form>`);
  const form = modalRoot.querySelector('[data-reset-resume]');
  form.addEventListener('submit', event => {
    event.preventDefault();
    runArchiveReset(form, async () => {
      const current = await readResetState();
      if (current.archiveResetProgress?.id !== progress.id) throw new Error('重置进度已变化，请关闭窗口后重新核对');
      return finishPairedReset(current.archiveResetProgress, current);
    });
  });
}

async function abandonArchiveReset() {
  const progress = state.archiveResetProgress;
  if (!progress || state.resetting || !confirm('放弃续接？已经完成的云端重置会保留。')) return;
  await withCloudLock(() => recordResetProgress(null, progress));
  closeModal(true);
  render();
  await doSync();
}

async function adoptD1Replacement() {
  const head = state.d1Replacement;
  if (!head || !d1Token() || !navigator.onLine || state.connecting || state.resetting) return;
  if (!await requireArithmetic('采用 D1 新票库', 'D1 票库已被替换。采用后会清除本机尚未同步的旧修改。', '采用新票库')) return;
  await withCloudLock(async () => {
    const captured = await readSyncState();
    if (!captured.d1) throw new Error('D1 连接已变化，请重新核对');
    const remote = await new D1Store(captured.d1, d1Token()).read();
    if (remote.head !== head) throw new Error('D1 票库已变化，请重新核对');
    useSnapshot(await activateD1(captured, captured.d1, remote));
  });
  state.d1Replacement = null;
  announce();
  await doSync();
  render();
}
function showConflicts(conflicts) {
  state.pendingConflicts = conflicts;
  const valueText = (value, field) => field === 'railJourney' ? value ? `${value.query?.startDate || ''} 始发 · ${value.stops?.length || 0} 个全程站点 · ${(value.trainsets || []).map(stock=>stock.id).join(' / ') || '具体车组未收录'}` : '未收录' : field === 'ticketMarks' ? describeMarks(value) : field === 'deleted' ? value ? '删除票据' : '保留票据' : String(value || '（空白）');
  const conflictValue = (value, field, type, template) => {
    if (DAY_OFFSET_FIELDS.includes(field)) return isDayOffset(value, field, type) ? dayOffsetLabel(value) : '未收录';
    if (field === 'flightStop') return e(flightStopText(value) || '未收录');
    if (field === 'price') return e(fareLabel(value, template) || '未收录');
    return field === 'connections' ? (value ? '访问凭证已隐藏' : '未收录') : field === 'flightMcpKey' ? e(maskedKey(value)) : field === 'profile' ? `<span class="profile-conflict">${e(personalProfileSummary(value))}</span>` : ['ticketCode', 'boardingCode'].includes(field) ? value ? renderCodeData(value, { className: 'conflict-code' }) : '未收录' : e(valueText(value, field));
  };
  const settingLabels = { profile: '个人常用资料', flightMcpKey: '飞常准 MCP Key', connections: '云端账号设置' };
  openModal(modalHead('两台设备修改了同一处', '选择你要保留的内容。未选择之前，不会覆盖远端票库。') + `<form id="conflict-form"><div class="conflicts">${conflicts.map((c, i) => { const r = c.context ? (c.local ? c.context.remote : c.context.local) : state.records.find(r => r.id === c.id); return `<fieldset class="conflict"><legend>${c.kind === 'settings' ? settingLabels[c.field] : e(r && ticketService(r)) + ' ' + e(r?.origin) + ' → ' + e(r?.destination) + ' · ' + e(ticketFieldLabel(c.field, r?.type, labels[c.field]))}</legend><label><input type="radio" name="conflict-${i}" value="local" required /><span><small>本机</small>${conflictValue(c.local, c.field, r?.type, r?.template)}</span></label><label><input type="radio" name="conflict-${i}" value="remote" required /><span><small>私有仓库</small>${conflictValue(c.remote, c.field, r?.type, r?.template)}</span></label></fieldset>`; }).join('')}</div><div class="modal-footer"><button class="button secondary" type="button" data-action="close-modal">稍后处理</button><div class="spacer"></div><button class="button primary" type="submit">保留所选并同步</button></div></form>`);
  document.querySelector('#conflict-form').addEventListener('submit', event => {
    event.preventDefault(); const data = new FormData(event.target); const resolutions = {};
    conflicts.forEach((c, i) => { resolutions[`${c.id}:${c.field}`] = { choice: data.get(`conflict-${i}`), local: c.local, remote: c.remote, context: c.context }; });
    closeModal(true); doSync(resolutions);
  });
}
async function saveFlightSettings(event) {
  event.preventDefault(); state.settingsError = '';
  if (!canWrite() || state.saving) { state.settingsError = '请先恢复云端连接再保存设置'; render(); return; }
  const form = event.target, secret = String(new FormData(form).get('key') || '').trim(), expected = clone(state.settings);
  const context = archiveContext();
  state.flightKeyDraft = secret; state.saving = true;
  const release = freezeForm(form);
  try {
    const proposed = sharedSettings({ ...expected, flightMcpKey: secret });
    await verifyBeforeWrite('云端核对未完成，Key 尚未提交');
    useSnapshot(await withCloudLock(() => stageSettings(expected, proposed, context))); announce();
    await doSync(); state.flightKeyDraft = null; toast(savedMessage('连接设置已同步'));
  } catch (error) { state.settingsError = error.message; }
  finally { state.saving = false; release(); render(); }
}
async function savePersonalProfile(event) {
  event.preventDefault(); state.profileError = '';
  if (!canWrite() || state.saving) { state.profileError = '请先恢复云端连接再保存资料'; render(); return; }
  const form = event.target, expected = clone(state.profileBase || state.settings);
  const context = archiveContext();
  state.profileDraft = collectPersonalProfile(form); state.profileDirty = true;
  state.saving = true; const release = freezeForm(form);
  try {
    const proposed = sharedSettings({ ...expected, profile:state.profileDraft });
    await verifyBeforeWrite('云端核对未完成，个人资料尚未提交');
    useSnapshot(await withCloudLock(() => stageSettings(expected, proposed, context))); announce();
    await doSync(); state.profileDraft = null; state.profileBase = null; state.profileDirty = false;
    toast(savedMessage('个人资料已同步'));
  } catch (error) { state.profileError = error.message; }
  finally { state.saving = false; release(); render(); }
}
async function checkFlights() {
  if (!supportsBrowserConnector()) return toast('请在电脑 Chrome 或 Edge 使用行迹连接扩展查询飞常准行程');
  if (!flightKey()) return;
  if (!navigator.onLine) return toast('请联网后查询历史行程', true);
  const task = startImport('flight');
  if (!task) return;
  const year = state.flightYear, key = flightKey();
  state.flightResult = null;
  if (state.page === 'data') render();
  try {
    const { FlightConnector } = await import('./mcp.js');
    if (!currentImport(task)) return;
    const result = await new FlightConnector(key).historyTrips(year);
    if (!await acceptsImport(task) || !mayOpenImport(task)) return;
    state.flightResult = result; state.flightResultYear = year;
    let payload = result.structuredContent;
    if (!payload) {
      const text = result.content?.filter(c => c.type === 'text').map(c => c.text).join('\n');
      try { payload = JSON.parse(text); } catch {}
    }
    if (payload?.kind === 'collection' && Array.isArray(payload.items) && !payload.items.length) {
      toast(`${year} 年未返回历史行程`);
    } else if (payload && (Array.isArray(payload) || Array.isArray(payload.flights))) {
      try {
        const records = mapFlightResult(payload);
        if (records.length === 1) {
          editRecord(records[0], { imported: true });
          state.flightResult = null;
        } else if (records.length > 1) {
          toast(`已取得 ${records.length} 条历史行程，可查看本次接口返回`);
        } else {
          toast(`${year} 年未返回历史行程`);
        }
      } catch { toast('接口已返回内容，请查看并校对字段'); }
    } else toast('已取得接口返回；尚需核对结构，请在数据页查看');
  } catch (error) { if (currentImport(task) && !state.showDemo) fail(error); }
  finally { if (finishImport(task) && root.isConnected && state.page === 'data' && !state.showDemo) render(); }
}
function showFlightResult() {
  const raw = JSON.stringify(state.flightResult, null, 2);
  openModal(modalHead(`${state.flightResultYear} 年历史行程返回`, '查询结果供本人查看。') + `<div class="detail-body"><pre class="raw-result">${e(raw)}</pre></div><div class="modal-footer"><button class="button secondary" data-action="close-modal">关闭</button></div>`);
}
function railPointsResults(records) {
  if (!records.length) return '';
  return `<ul class="rail-points-list" aria-label="乘车记录">${records.map(({ record, event }) => {
    const details = [calendarDate(record.departureDate), record.passenger, record.railStanding ? '无座' : record.seatClass, event].filter(Boolean).join(' · ');
    const leg = `${record.service} ${record.origin} → ${record.destination}`;
    return `<li><div><strong>${e(leg)}</strong><small>${e(details)}</small></div><button type="button" class="button secondary" data-action="rail-points-trip" data-id="${e(record.id)}" aria-label="核对并录入 ${e(leg + ' ' + details)}">核对并录入</button></li>`;
  }).join('')}</ul>`;
}
function showRailPoints() {
  if (!supportsBrowserConnector() || !canWrite() || !navigator.onLine) return;
  const session = imports.railPoints;
  const available = railPointsRange();
  const { start, end } = session?.range || available;
  openModal(modalHead('导入 12306 乘车记录', '在铁路畅行积分查询页扫码登录后，保持该页面打开。') + `<div class="detail-body"><form id="rail-points-form"><div class="form-grid"><label class="field"><span>开始日期</span>${dateControl('start', start, true)}</label><label class="field"><span>结束日期</span>${dateControl('end', end, true)}</label></div><div class="button-row"><a class="button secondary" target="_blank" rel="noopener noreferrer" href="${RAIL_POINTS_PAGE}">打开 12306 登录</a><button class="button primary" type="submit">查询乘车记录</button></div></form><p class="import-status" data-rail-points-status role="status">${session ? `找到 ${session.records.length} 条乘车记录` : ''}</p><div data-rail-points-results>${session ? railPointsResults(session.records) : ''}</div></div>`);
  const form = modalRoot.querySelector('#rail-points-form');
  bindDatePickers(form);
  form.addEventListener('submit', event => { event.preventDefault(); void queryRailPoints(form); });
}
async function queryRailPoints(form) {
  const dialog = form.closest('dialog');
  const status = dialog.querySelector('[data-rail-points-status]');
  const results = dialog.querySelector('[data-rail-points-results]');
  const range = { start: form.elements.start.value, end: form.elements.end.value };
  const span = Date.parse(range.end) - Date.parse(range.start);
  if (!Number.isFinite(span) || span < 0 || span > 365 * 86400000 || range.end > railPointsRange().end) {
    status.textContent = '请选择截至今天、不超过一年的日期范围。';
    return;
  }
  const task = startImport('rail-points');
  if (!task) return;
  const release = freezeForm(form);
  applyAccessPolicy();
  imports.railPoints = null;
  results.replaceChildren();
  status.textContent = '正在读取积分流水和乘车明细…';
  try {
    const rides = await readRailPoints(range);
    if (!form.isConnected || !await acceptsImport(task) || !form.isConnected) return;
    const records = railPointsRecords(rides);
    imports.railPoints = { range, records, context: task.context };
    status.textContent = records.length ? `找到 ${records.length} 条乘车记录` : '这个日期范围没有可导入的乘车记录。';
    results.innerHTML = railPointsResults(records);
  } catch (error) {
    if (form.isConnected && currentImport(task)) status.textContent = error.message;
  } finally {
    release();
    finishImport(task);
    applyAccessPolicy();
  }
}
async function editRailPointsTrip(button) {
  const session = imports.railPoints;
  const record = session?.records.find(item => item.record.id === button.dataset.id)?.record;
  if (!record || !canWrite() || !await currentArchive(session.context) || !button.isConnected || !canWrite()) return;
  const entry = root.querySelector('[data-action="rail-points"]');
  editRecord(record, { imported: true, railPointsTrip: record });
  modalFocus = entry;
}
const actions = {
  navigate: button => navigate(button.dataset.page),
  filter: button => { state.filters.type = button.dataset.type; state.limit = 48; render(); },
  'load-more': loadMoreTickets,
  'reset-archive': () => showArchiveReset(),
  'reset-repository': () => showArchiveReset(true),
  'resume-archive-reset': showResetResume,
  'abandon-archive-reset': abandonArchiveReset,
  'continue-backup-restore': continueBackupRestore,
  'migrate-fields': showFieldMigration,
  'reset-filters': () => { state.filters = searchOptions(); state.limit = 48; render(); },
  'clear-search-field': button => { state.filters = clearSearchField(state.filters, button.dataset.field); state.limit = 48; render(); },
  'swap-route': () => { const f = state.filters; [f.originCity, f.destinationCity] = [f.destinationCity, f.originCity]; [f.origin, f.destination] = [f.destination, f.origin]; state.limit = 48; render(); },
  'export-album': () => exportArchiveSelection('pdf'),
  'export-images': () => exportArchiveSelection('zip'),
  'finish-selection': () => {
    archiveSelected.clear();
    refreshArchiveSelection();
    document.querySelector('[data-archive-select-all]')?.focus();
  },
  'delete-selected': async () => {
    const selected = selectedArchiveRecords();
    if (!selected.length || state.showDemo || !canWrite() || state.saving) return;
    if (!confirm('删除所选的 ' + selected.length + ' 张票据？删除后无法恢复。')) return;
    if (!await requireArithmetic('删除所选 '+selected.length+' 张票据') || !canWrite() || state.saving) return;
    const ids = new Set(selected.map(record => record.id)), updatedAt = now();
    const records = state.records.map(record => ids.has(record.id) && !record.deleted ? deletionMarker(record, updatedAt) : record);
    await persist(records); archiveSelected.clear(); render(); toast(savedMessage('所选票据已删除并同步'));
  },
  'enter-demo': async button => { button.disabled=true; try { await setDemoMode(true); navigate('archive'); } finally { button.disabled=false; } },
  'exit-demo': async () => { await setDemoMode(false); render(); },
  new: button => { if (!state.showDemo && closeModal() !== false) editRecord(newPersonalRecord(button.dataset.type)); },
  view: button => viewRecord(button.dataset.id),
  edit: button => { const r = findRecord(button.dataset.id); if (r) editRecord(r); },
  'close-modal': () => closeModal(),
  'review-uploaded-backup': openQueuedBackup,
  'discard-uploaded-backup': () => { imports.backup = null; closeModal(true); render(); },
  backup: () => download(JSON.stringify(fullBackup(state.records, state.settings, {
    github: state.config?.id ? { ...state.config, token: token() } : null,
    d1: state.d1?.id ? { ...state.d1, token: d1Token() } : null
  }), null, 2), `行迹备份_${now().slice(0, 10)}.json`),
  'export-svg': button => exportSingleTicket(button, 'svg'),
  'export-png': button => exportSingleTicket(button, 'png'),
  delete: async button => {
    if (!confirm('删除这张票据？删除后无法恢复。')) return;
    const id=button.dataset.id;
    if (!await requireArithmetic('删除票据') || !canWrite() || state.saving) return;
    if (!findRecord(id)) return;
    const records = state.records.map(record => record.id === id ? deletionMarker(record, now()) : record);
    await persist(records); closeModal(true); render(); toast(savedMessage('删除已同步'));
  },
  sync: async () => {
    if (!cloudToken()) { navigate('data'); return; }
    if (await doSync({}, { retryRejected: true })) await completeExistingCloudLink();
  },
  'backup-github': backupGitHub,
  'discard-rejected-change': discardRejectedChanges,
  'adopt-d1': adoptD1Replacement,
  'review-conflicts': () => { if (modalRoot.querySelector('dialog') && !closeModal()) return; showConflicts(state.pendingConflicts || []); },
  disconnect: disconnectCloud,
  'disconnect-d1': disconnectCloud,
  'disconnect-all': disconnectCloud,
  'flight-refresh': checkFlights,
  'flight-result': showFlightResult,
  'rail-points': showRailPoints,
  'rail-points-trip': editRailPointsTrip,
  install: async () => { if (installPrompt) { await installPrompt.prompt(); installPrompt = null; render(); } }
};
document.addEventListener('change', event => {
  const input = event.target;
  if (input.matches('[data-archive-select]')) {
    if (input.checked) archiveSelected.add(input.dataset.archiveSelect); else archiveSelected.delete(input.dataset.archiveSelect);
    refreshArchiveSelection();
  } else if (input.matches('[data-archive-select-all]')) {
    const result = searchTickets(live(), state.filters);
    if (input.checked && !result.error) for (const record of result.records) archiveSelected.add(record.id); else archiveSelected.clear();
    refreshArchiveSelection(result); document.querySelector('[data-archive-select-all]')?.focus();
  }
});
document.addEventListener('click', event => {
  if (archiveSelected.size && !event.target.closest('.card-select')) {
    const card = event.target.closest('#search-results :is(.ticket-stack-leg,.ticket-card,.timeline-ticket)');
    const checkbox = card?.querySelector('[data-archive-select]');
    if (checkbox) {
      checkbox.click();
      return;
    }
  }
  const button = event.target.closest('[data-action]'); if (!button || button.disabled) return;
  if (['new', 'edit', 'delete', 'delete-selected'].includes(button.dataset.action) && !canWrite()) return toast('当前仅可查看缓存，请恢复云端连接', true);
  const fn = actions[button.dataset.action]; if (fn) Promise.resolve().then(() => fn(button)).catch(fail);
});
history.scrollRestoration = 'manual';
window.addEventListener('hashchange', followHistory);
window.addEventListener('popstate', followHistory);
window.addEventListener('online', () => {
  if (state.syncMeta.pending || state.connectionStatus === 'offline') doSync();
  else renderSyncState();
});
window.addEventListener('offline', renderSyncState);
window.addEventListener('focus', refreshConnectorStatus);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') clearTimeout(syncTimer);
  else if (state.syncMeta.pending) doSync();
  else renderSyncState();
});
channel?.addEventListener('message', async event => {
  try {
    const snapshot = await readSyncState({ session: true });
    const previous = { binding: activeBinding(state), github: state.config, token: token(), d1Token: d1Token() };
    const clearView = event.data?.clearView;
    const discarded = event.data?.discardedChange;
    if (backupRestoreOffer && discarded?.binding === backupRestoreOffer.binding &&
        backupRestoreOffer.revision < discarded.revision) backupRestoreOffer = null;
    const resetChanged = state.archiveResetProgress?.id !== snapshot.archiveResetProgress?.id;
    const rejectionChanged = state.syncMeta.rejection !== snapshot.meta.rejection;
    if (clearView) {
      invalidateCloudSession();
      clearSignedOutArchive();
    }
    useSnapshot(snapshot);
    const primaryChanged = previous.binding !== activeBinding(state) || (state.d1 ? previous.d1Token !== d1Token() : previous.token !== token());
    const githubChanged = previous.github?.id !== state.config?.id || previous.github?.branch !== state.config?.branch || previous.token !== token();
    if (clearView || primaryChanged || resetChanged || rejectionChanged || state.connectionStatus === 'checking') {
      state.connectionStatus = !cloudToken() ? 'auth' : snapshot.meta.rejection ? 'rejected'
        : snapshot.meta.verified && !snapshot.meta.pending && navigator.onLine ? 'online' : 'checking';
    }
    if (clearView || primaryChanged || resetChanged || (githubChanged && state.page === 'data')) render();
    else renderSyncState();
    queueSync(100);
  } catch (error) { fail(error); }
});
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; if (state.page === 'data') render(); });
window.addEventListener('beforeunload', event => { if (state.profileDirty || editor?.dirty && !editor.imported) { event.preventDefault(); event.returnValue = ''; } });
async function boot() {
  try {
    const snapshot = await readSyncState({ session: true });
    useSnapshot(snapshot);
    state.showDemo = snapshot.showDemo;
    state.page = location.hash.slice(1) || 'archive';
    render();
    doSync().then(completeExistingCloudLink);
  } catch (error) {
    root.innerHTML = `<main class="boot-error"><h1>本机档案暂时无法打开</h1><p>${e(error.message)}</p><p>请保留当前浏览器数据，不要清空缓存。可以刷新重试，或从已有备份恢复。</p><button class="button primary" id="rescue-data">导出原始本机数据</button><button class="button danger" data-action="reset-repository">重置仓库</button></main>`;
    document.querySelector('#rescue-data').onclick = async () => { try { download(JSON.stringify(await db.get('records', []), null, 2), 'xingji-rescue.json'); } catch (err) { fail(err); } };
  }
}
watchAppUpdates({
  canReload: () => {
    if (state.saving || state.syncing || imports.task || state.connecting || state.githubBackingUp || state.resetting) return '请等待当前操作完成后再更新';
    if (state.profileDirty || editor?.dirty || editor?.imported || imports.backup || (state.flightKeyDraft !== null && state.flightKeyDraft.trim() !== flightKey())) return '请先保存或关闭正在编辑的内容，再更新';
    return true;
  },
  notify: message => toast(message, true),
  onError: () => toast('离线缓存未启用，当前仍可正常使用', true)
});
boot();
