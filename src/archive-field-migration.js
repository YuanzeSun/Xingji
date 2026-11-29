import { LOOKUP_FIELDS } from './lookup-values.js';
import { isSourceField } from './field-sources.js';
import { fieldsForTransport, isLockableField, RECORD_METADATA_FIELDS, validateRecord } from './model.js';
import { dateLabel } from './journey-date.js';
import { ticketService } from './record-kind.js';
import { dayOffsetLabel } from './journey-days.js';
import { escape as e } from './html.js';
import { readBoardingCode } from './bcbp.js';
import { hasOriginalBoardingCode } from './boarding-metadata.js';
import { boardingMatchedPassenger, resolveTicketIdentity, setMatchedPassenger } from './personal-profile.js';
import { identityPattern } from './identity.js';

function removeFields(record, keep, removed, prefix = '') {
  return Object.fromEntries(Object.entries(record).filter(([field]) => {
    if (keep(field)) return true;
    removed.push(prefix + field);
    return false;
  }));
}

function cleanRecord(row, removed) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('票据不是有效对象');
  if (row.deleted === true) {
    if (typeof row.updatedAt !== 'string') throw new Error('删除标记缺少更新时间');
    return removeFields(row, field => ['id', 'deleted', 'updatedAt'].includes(field), removed);
  }
  const fields = fieldsForTransport(row.type);
  const record = removeFields(row, field => fields.includes(field) || RECORD_METADATA_FIELDS.includes(field), removed);
  const sourceField = field => isSourceField(field, fields);
  const lookupField = field => LOOKUP_FIELDS.includes(field) && fields.includes(field);
  for (const [key, keep] of [['fieldSources', sourceField], ['lookupValues', lookupField], ['railFieldDates', sourceField]]) {
    const value = record[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      record[key] = removeFields(value, keep, removed, key + '.');
    }
  }
  if (Array.isArray(record.lockedFields)) {
    record.lockedFields = record.lockedFields.filter(field => isLockableField(field, fields));
  }
  return record;
}

function listChanges(before, after) {
  const entries = list => new Set(list.map(value => typeof value === 'string' ? value : JSON.stringify(value)));
  const previous = entries(before), next = entries(after);
  return [...[...next].filter(value => !previous.has(value)).map(value => `+ ${value}`),
    ...[...previous].filter(value => !next.has(value)).map(value => `- ${value}`)];
}

function migrateBoardingPassenger(record, profile) {
  if (record.type !== 'flight' || record.fieldSources?.passenger !== 'barcode' || !hasOriginalBoardingCode(record)) return;
  const read = readBoardingCode(record.boardingCode, record.boardingLegIndex);
  if (!read || record.passenger !== read.passenger) return;
  const document = resolveTicketIdentity(read.identityHint, profile, 'national-id');
  if (record.identity && identityPattern(record.identity) !== identityPattern(document?.identity)) return;
  const passenger = boardingMatchedPassenger(read, profile, document);
  if (!passenger) return;
  setMatchedPassenger(record, passenger);
  return {
    passenger: [read.passenger, passenger],
    'fieldSources.passenger': ['barcode', 'profile-match']
  };
}

export function planArchiveFieldMigration(snapshot) {
  const records = [], validated = [], changes = [], errors = [];
  const ids = new Set();
  let deletionCount = 0;
  snapshot.records.forEach((row, index) => {
    try {
      if (ids.has(row?.id)) throw new Error('存在重复的票据编号');
      ids.add(row?.id);
      const removed = [];
      const record = cleanRecord(row, removed);
      const added = record.type === 'flight' && !Object.hasOwn(record, 'boardingDayOffset');
      if (added) record.boardingDayOffset = 0;
      const updated = migrateBoardingPassenger(record, snapshot.settings?.profile) || {};
      const oldLocks = Array.isArray(row.lockedFields) ? row.lockedFields : [];
      if (Array.isArray(record.lockedFields) && listChanges(oldLocks, record.lockedFields).length) {
        updated.lockedFields = [oldLocks, record.lockedFields];
      }
      const checked = validateRecord(record);
      records.push(record);
      validated.push(checked);
      const hasUpdates = Object.keys(updated).length > 0;
      if (!removed.length && !added && !hasUpdates) return;
      const route = [checked.origin, checked.destination].filter(Boolean).join(' → ');
      const title = checked.deleted ? `删除标记 ${++deletionCount}` :
        [dateLabel(checked.departureDate, '-'), ticketService(checked), route].filter(Boolean).join(' · ') || `第 ${index + 1} 张票据`;
      changes.push({ title, removed: [...new Set(removed)].sort(),
        ...(added ? { added: { boardingDayOffset: record.boardingDayOffset } } : {}),
        ...(hasUpdates && { updated }) });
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
    changes.length ? `将调整 ${changes.length} 条记录中的以下字段。` : '没有需要迁移的字段。';
  return `<form data-field-migration-form>
    <div class="detail-body archive-field-migration">
      <p class="migration-target">${e(target)}</p>
      <p>${message}</p>
      ${changes.length ? `<ul class="migration-records">${changes.map(({ title, removed, added, updated }) => `<li>
        <strong>${e(title)}</strong>
        ${added ? `<p class="migration-keys">补齐 <code>boardingDayOffset</code> ${dayOffsetLabel(added.boardingDayOffset)}</p>` : ''}
        ${Object.entries(updated || {}).map(([field, [before, after]]) => {
          const change = Array.isArray(before) && Array.isArray(after) ? listChanges(before, after).join(' · ') : `${before} → ${after}`;
          return change ? `<p class="migration-keys"><code>${e(field)}</code> ${e(change)}</p>` : '';
        }).join('')}
        ${removed.length ? `<p class="migration-keys">${removed.map(field => `<code>${e(field)}</code>`).join('、')}</p>` : ''}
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
