import { dateLabel } from './journey-date.js';
import { fieldsForTransport, SCHEMA_VERSION, validateRecord, yearOf } from './model.js';
import { isFieldSourceEntry, normalizeFieldSources } from './field-sources.js';
import { hasOriginalBoardingCode } from './boarding-metadata.js';
import { flightEntryRecord } from './flight-entry.js';
import { ticketService } from './record-kind.js';
import { flightCarrierCode } from './flight-carrier.js';
import { LOOKUP_FIELDS } from './lookup-values.js';
import { normalizeAircraftRegistration, setAircraftRegistration } from './aircraft.js';
import { escape as e } from './html.js';

const plainObject = value => value && typeof value === 'object' && !Array.isArray(value);

function prepareRecord(row) {
  if (!plainObject(row)) throw new Error('票据格式无效');
  if (row.deleted === true) return validateRecord(row);
  const draft = { ...row };
  const fields = fieldsForTransport(row.type);
  draft.fieldSources = Object.fromEntries(Object.entries(normalizeFieldSources(draft.fieldSources))
    .filter(([field, source]) => isFieldSourceEntry(field, source, fields)));
  if (plainObject(draft.lookupValues)) {
    draft.lookupValues = Object.fromEntries(Object.entries(draft.lookupValues).filter(([field]) => LOOKUP_FIELDS.includes(field)));
  }
  if (draft.type === 'flight') {
    const registration = normalizeAircraftRegistration(draft.aircraftRegistration);
    if (registration.startsWith('B-')) setAircraftRegistration(draft, registration);
    if (!hasOriginalBoardingCode(draft) && flightCarrierCode(draft.boardingCodeOperatingFlight)) {
      return validateRecord(flightEntryRecord({ ...draft, operatingFlightInput: draft.boardingCodeOperatingFlight }));
    }
  }
  return validateRecord(draft);
}

function describeChanges(before, after, changes = [], path = '') {
  for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const field = path ? path + '.' + key : key;
    if (!Object.hasOwn(after, key)) changes.push({ field, before: before[key] });
    else if (!Object.hasOwn(before, key)) changes.push({ field, after: after[key] });
    else if (plainObject(before[key]) && plainObject(after[key])) describeChanges(before[key], after[key], changes, field);
    else if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changes.push({ field, before: before[key], after: after[key] });
    }
  }
  return changes;
}

function archiveFiles(snapshot) {
  if (!snapshot.paths) return [{ rows: snapshot.records }];
  return snapshot.paths.map(path => {
    const file = JSON.parse(snapshot.contents[path]);
    if (file?.format !== 'xingji-archive' || file.schemaVersion !== SCHEMA_VERSION || !Array.isArray(file.records)) {
      throw new Error(`无法迁移 ${path} 的档案格式`);
    }
    return { path, rows: file.records };
  });
}

export function planArchiveFieldMigration(snapshot) {
  const records = [], changes = [], errors = [], rewritten = new Set();
  const ids = new Set();
  const files = archiveFiles(snapshot);
  if (snapshot.paths && files.reduce((sum, file) => sum + file.rows.length, 0) !== snapshot.recordCount) {
    throw new Error('云端票据数量与索引不匹配，无法迁移');
  }
  let count = 0, deletionCount = 0;
  for (const { rows, path } of files) {
    for (const row of rows) {
      count++;
      if (ids.has(row?.id)) throw new Error('云端票库包含重复的票据编号，无法迁移');
      if (row?.id) ids.add(row.id);
      try {
        const record = prepareRecord(row);
        if (path && path !== `archive/${yearOf(record)}.json`) throw new Error('票据年份与归档文件不匹配');
        const fields = describeChanges(row, record);
        records.push(fields.length ? record : row);
        if (!fields.length) continue;
        const route = [record.origin, record.destination].filter(Boolean).join(' → ');
        const title = record.deleted ? `删除标记 ${++deletionCount}` :
          [dateLabel(record.departureDate, '-'), ticketService(record), route].filter(Boolean).join(' · ') || `第 ${count} 张票据`;
        changes.push({ title, fields, deleted: record.deleted });
        if (path) rewritten.add(path);
      } catch (error) {
        errors.push({ title: `第 ${count} 条票据`, message: error.message });
      }
    }
  }
  return { records, changes, errors, rewritten };
}

export async function writeArchiveFieldMigration(store, snapshot, plan) {
  if (plan.errors.length || !plan.changes.length) throw new Error('没有可提交的迁移');
  if (!snapshot.paths) return store.write(plan.records, snapshot, snapshot.settings);
  if (snapshot.head !== await store.head()) throw new Error('云端票库已更新，请重新预览迁移');
  const contents = Object.fromEntries(Object.entries(snapshot.contents).filter(([path]) => !plan.rewritten.has(path)));
  return store.write(plan.records, { ...snapshot, records: plan.records, contents }, snapshot.settings, 'Migrate Xingji ticket fields');
}

function fieldValueMarkup(change, side) {
  if (!Object.hasOwn(change, side)) return '<span class="migration-missing">无此字段</span>';
  return `<code>${e(JSON.stringify(change[side]) ?? String(change[side]))}</code>`;
}

export function archiveFieldMigrationMarkup(plan, target) {
  const ticketChanges = plan.changes.filter(change => !change.deleted);
  const deletionChanges = plan.changes.filter(change => change.deleted);
  const hasChanges = plan.changes.length > 0;
  const canApply = hasChanges && !plan.errors.length;
  const tickets = ticketChanges.length, deleted = deletionChanges.length;
  const affected = [
    tickets && `整理 ${tickets} 张票据的字段`,
    deleted && `精简 ${deleted} 条删除标记`
  ].filter(Boolean).join('，并');
  const message = plan.errors.length ? '部分票据无法迁移，请先核对下方原因。' :
    hasChanges ? '确认后应用以下变更。' : '票库已符合当前版本。';
  return `<form data-field-migration-form>
    <div class="detail-body archive-field-migration">
      <p class="migration-target">${e(target)}</p>
      ${hasChanges ? `<p><strong>将${affected}</strong></p>` : ''}
      <p>${message}</p>
      ${hasChanges ? `<ul class="migration-records">${[...ticketChanges, ...deletionChanges].map(({ title, fields }) => `<li>
        <strong>${e(title)}</strong>
        <dl class="migration-fields">${fields.map(change => `<div>
          <dt><code>${e(change.field)}</code></dt>
          <dd>${fieldValueMarkup(change, 'before')}<span class="migration-arrow">→</span>${fieldValueMarkup(change, 'after')}</dd>
        </div>`).join('')}</dl>
      </li>`).join('')}</ul>` : ''}
      ${plan.errors.length ? `<ul class="migration-records">${plan.errors.map(item =>
        `<li><strong>${e(item.title)}</strong><p>${e(item.message)}</p></li>`).join('')}</ul>` : ''}
      <p class="form-error" data-field-migration-error role="alert"></p>
    </div>
    <div class="modal-footer">
      <button type="button" class="button secondary" data-action="close-modal">${canApply ? '取消' : '关闭'}</button>
      ${canApply ? '<button type="submit" class="button primary">应用字段变更</button>' : ''}
    </div>
  </form>`;
}
