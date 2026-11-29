import { LOOKUP_FIELDS } from './lookup-values.js';
import { isSourceField } from './field-sources.js';
import { isScannedBoardingDetail } from './boarding-metadata.js';
import { fieldsForTransport, isLockableField, RECORD_METADATA_FIELDS, validateRecord } from './model.js';
import { calendarDate, dateLabel } from './journey-date.js';
import { flightDayOffset, isFlightDayOffset } from './flight-days.js';
import { ticketService } from './record-kind.js';
import { escape as e } from './html.js';

function removeFields(record, keep, removed, prefix = '') {
  return Object.fromEntries(Object.entries(record).filter(([field]) => {
    if (keep(field)) return true;
    removed.push(prefix + field);
    return false;
  }));
}

const legacyFlightDates = {
  arrivalDate: 'arrivalDayOffset',
  actualDepartureDate: 'actualDepartureDayOffset',
  actualArrivalDate: 'actualArrivalDayOffset'
};

function migrateFlightDates(row, record, { converted, added }) {
  for (const [legacy, field] of Object.entries(legacyFlightDates)) {
    if (!row[legacy] && !Object.hasOwn(record, field)) {
      record[field] = '';
      added.push(field);
    }
    if (!row[legacy] || isFlightDayOffset(record[field])) continue;
    const date = calendarDate(row[legacy]);
    const departure = calendarDate(row.departureDate);
    const offset = flightDayOffset(departure, date);
    if (offset === '') {
      throw new Error(`${row.service || '机票'} · ${legacy}：${date || '日期不完整'}；计划起飞 ${departure || '日期不完整'}。无法转换为 +0 至 +2 天。`);
    }
    record[field] = offset;
    converted.push({ legacy, date, field, offset });
    if (row.fieldSources?.[legacy] && !Object.hasOwn(record.fieldSources || {}, field)) {
      record.fieldSources = { ...record.fieldSources, [field]: row.fieldSources[legacy] };
    }
    if (row.lockedFields?.includes(legacy)) {
      record.lockedFields = [...new Set([...(record.lockedFields || []), field])];
    } else if (row.lookupValues?.[legacy] && calendarDate(row.lookupValues[legacy]) === date) {
      record.lookupValues = { ...record.lookupValues, [field]: offset };
    }
  }
}

function cleanRecord(row, changes) {
  const { removed } = changes;
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('票据不是有效对象');
  if (row.deleted === true) {
    if (typeof row.updatedAt !== 'string') throw new Error('删除标记缺少更新时间');
    return removeFields(row, field => ['id', 'deleted', 'updatedAt'].includes(field), removed);
  }
  const fields = fieldsForTransport(row.type);
  const record = removeFields(row, field => fields.includes(field) || RECORD_METADATA_FIELDS.includes(field), removed);
  const lookupField = field => LOOKUP_FIELDS.includes(field) && fields.includes(field);
  for (const [key, keep] of [
    ['fieldSources', field => isSourceField(field, fields)],
    ['lookupValues', lookupField],
    ['railFieldDates', field => isSourceField(field, fields)]
  ]) {
    const value = record[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      record[key] = removeFields(value, keep, removed, key + '.');
    }
  }
  if (Array.isArray(record.lockedFields)) {
    record.lockedFields = record.lockedFields.filter(field => {
      if (isLockableField(field, fields) && !isScannedBoardingDetail(row, field)) return true;
      removed.push(`lockedFields[${JSON.stringify(field)}]`);
      return false;
    });
  }
  if (row.type === 'flight') migrateFlightDates(row, record, changes);
  return record;
}

export function planArchiveFieldMigration(snapshot) {
  const records = [], validated = [], changes = [], errors = [];
  const ids = new Set();
  let deletionCount = 0;
  snapshot.records.forEach((row, index) => {
    try {
      if (ids.has(row?.id)) throw new Error('存在重复的票据编号');
      ids.add(row?.id);
      const changesForRow = { removed: [], converted: [], added: [] };
      const record = cleanRecord(row, changesForRow);
      const { removed, converted, added } = changesForRow;
      const checked = validateRecord(record);
      records.push(record);
      validated.push(checked);
      if (!removed.length && !converted.length && !added.length) return;
      const route = [checked.origin, checked.destination].filter(Boolean).join(' → ');
      const title = checked.deleted ? `删除标记 ${++deletionCount}` :
        [dateLabel(checked.departureDate, '-'), ticketService(checked), route].filter(Boolean).join(' · ') || `第 ${index + 1} 张票据`;
      changes.push({ title, removed: [...new Set(removed)].sort(), ...(converted.length ? { converted } : {}), ...(added.length ? { added } : {}) });
    } catch (error) {
      errors.push({ title: `第 ${index + 1} 条票据`, message: error.message });
    }
  });
  return { records, validated, changes, errors };
}

export async function writeArchiveFieldMigration(store, snapshot, plan) {
  if (plan.errors.length || !plan.changes.length) throw new Error('没有可提交的迁移');
  const options = { preserveFields: true };
  if (!snapshot.paths) return store.write(plan.records, snapshot, snapshot.settings, options);
  if (snapshot.head !== await store.head()) throw new Error('云端票库已更新，请重新预览迁移');
  return store.write(plan.records, snapshot, snapshot.settings, 'Migrate ticket fields', options);
}

export function archiveFieldMigrationMarkup({ changes, errors }, target) {
  const canApply = changes.length > 0 && !errors.length;
  const message = errors.length ? '部分记录无法校验，请先核对下方原因。' :
    changes.length ? `将调整 ${changes.length} 条记录中的以下字段。` : '没有需要清理的废弃字段。';
  return `<form data-field-migration-form>
    <div class="detail-body archive-field-migration">
      <p class="migration-target">${e(target)}</p>
      <p>${message}</p>
      ${changes.length ? `<ul class="migration-records">${changes.map(({ title, removed, converted = [], added = [] }) => `<li>
        <strong>${e(title)}</strong>
        ${converted.map(({ legacy, date, field, offset }) => `<p class="migration-keys"><code>${e(legacy)}</code> ${e(date)} → <code>${e(field)}</code> +${offset} 天</p>`).join('')}
        ${added.length ? `<p class="migration-keys">补齐 ${added.map(field => `<code>${e(field)}</code>`).join('、')}</p>` : ''}
        ${removed.length ? `<p class="migration-keys">删除 ${removed.map(field => `<code>${e(field)}</code>`).join('、')}</p>` : ''}
      </li>`).join('')}</ul>` : ''}
      ${errors.length ? `<ul class="migration-records">${errors.map(({ title, message }) =>
        `<li><strong>${e(title)}</strong><p>${e(message)}</p></li>`).join('')}</ul>` : ''}
      <p class="form-error" data-field-migration-error role="alert"></p>
    </div>
    <div class="modal-footer">
      <button type="button" class="button secondary" data-action="close-modal">${canApply ? '取消' : '关闭'}</button>
      ${canApply ? '<button type="submit" class="button primary">确认迁移</button>' : ''}
    </div>
  </form>`;
}
