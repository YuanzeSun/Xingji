import { escape as e } from './html.js';
import {journeyDate,calendarDate,monthDay,dateFromMonthDay} from './journey-date.js';
import {fieldSourceBadge,railBarcodeFieldLocked,railImportFieldLocked} from './field-sources.js';
import {ticketRequiredMark} from './ticket-form.js';
import { RAIL_QR_YEAR_PERIOD } from './rail-qr-codec.js';
import { hasOriginalBoardingCode } from './boarding-metadata.js';

export const barcodeDateDay=(record,key)=>key==='departureDate'&&record.type==='flight'&&hasOriginalBoardingCode(record) &&
  record.fieldSources?.departureDate === 'barcode' ? journeyDate(record.departureDate)?.dayOfYear : null;
const dateFromBarcodeYear = (value, dayOfYear) => journeyDate({ year: value ? Number(value) : null, dayOfYear });
export const flightDepartureHint = date => `相对计划起飞时间所在日期${date.length === 10 ? `（${date}）` : ''}`;

function writeDateValue(control, date) {
  control.value = date;
  if (control.name !== 'departureDate' || !control.form) return;
  const hint = flightDepartureHint(date);
  for (const reference of control.form.querySelectorAll('[data-flight-departure-reference]')) {
    if (reference.textContent !== hint) reference.textContent = hint;
  }
}
const options=(count,current,unit)=>'<option value="">'+unit+'</option>'+Array.from({length:count},(_,i)=>`<option value="${String(i+1).padStart(2,'0')}" ${Number(current)===i+1?'selected':''}>${i+1}${unit}</option>`).join('');
const daysInMonth = (year, month) => month ? new Date(Date.UTC(Number(year) || 2000, Number(month), 0)).getUTCDate() : 31;
const monthDayControls = wrapper => wrapper.querySelectorAll('[name$="Month"], [name$="Day"]');
function writeMonthDay(year, month, day, value) {
  month.value = value.slice(0, 2);
  if (day.tagName === 'SELECT') day.innerHTML = options(daysInMonth(year, month.value), value.slice(3), '日');
  else day.value = value.slice(3);
}
const railQRYear = (record, key) => key === 'departureDate' && railBarcodeFieldLocked(record, key) ? journeyDate(record[key])?.year : null;
const yearMinimum = qrYear => qrYear ? 1800 + (qrYear - 1800) % RAIL_QR_YEAR_PERIOD : 1800;
export function ticketDateField(key,record,{label,required=false}={}) {
  const date = journeyDate(record[key]), calendar = calendarDate(date), md = calendar.slice(5);
  const locked = !!barcodeDateDay(record, key) || railBarcodeFieldLocked(record, key) || railImportFieldLocked(record, key);
  const qrYear = railQRYear(record, key);
  const control = (part, unit, description, value, count) => {
    const attrs = `name="${key + part}" aria-label="${e(label)}${description}"${locked ? ' disabled' : ''}`;
    return record.type === 'flight'
      ? `<input ${attrs} type="text" inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2" placeholder="${unit}" value="${e(value)}"/>`
      : `<select ${attrs}>${options(count, value, unit)}</select>`;
  };
  return `<fieldset class="field journey-date-field" data-journey-date="${key}">
    <legend>${e(label)}${ticketRequiredMark(record, key, required)}</legend>
    <input type="hidden" name="${key}" ${required?'required':''} value="${e(calendar)}"/>
    <div class="ticket-date-parts">
      <label><span>年份${fieldSourceBadge(key+'Year',record)}</span><input name="${key}Year" type="number" inputmode="numeric" min="${yearMinimum(qrYear)}" max="2200" step="${qrYear ? RAIL_QR_YEAR_PERIOD : 1}" placeholder="年份" value="${date?.year??''}" aria-label="${e(label)}年份"/></label>
      <div class="month-day-part"><span>月日${fieldSourceBadge(key,record)}</span><div class="month-day-controls">
        ${control('Month', '月', '月份', md.slice(0, 2), 12)}
        ${control('Day', '日', '日', md.slice(3), daysInMonth(date?.year, md.slice(0, 2)))}
      </div></div>
    </div>
  </fieldset>`;
}
export function readTicketDate(form,key,record,{strict=false}={}) {
  if(railImportFieldLocked(record,key))return record[key];
  const year=form.elements[key+'Year'],month=form.elements[key+'Month'],day=form.elements[key+'Day'];
  if(!year)return journeyDate(form.elements[key] ? form.elements[key].value : record[key]);
  const railLocked=railBarcodeFieldLocked(record,key);
  const ordinal=barcodeDateDay(record,key);
  try{
    if(railLocked){
      const date = dateFromMonthDay(year.value,monthDay(record[key]));
      const qrYear = railQRYear(record, key);
      if (qrYear && (date.year - qrYear) % RAIL_QR_YEAR_PERIOD) throw new Error('铁路二维码的出发年份只能按 7 年调整');
      return date;
    }
    if (ordinal) return dateFromBarcodeYear(year.value, ordinal);
    const hasMonthDay = month.value && day.value;
    if (strict && !hasMonthDay && (month.value || day.value)) throw new Error('请填写完整月日');
    return dateFromMonthDay(year.value, hasMonthDay ? `${month.value.padStart(2, '0')}-${day.value.padStart(2, '0')}` : '');
  } catch (error) {
    if (strict) throw error;
    if (railLocked) return record[key];
    return ordinal ? { year: null, dayOfYear: ordinal } : '';
  }
}
export function writeTicketDate(root,key,value) {
  const wrapper=root.querySelector(`[data-journey-date="${key}"]`);if(!wrapper)return;
  const date = journeyDate(value), calendar = calendarDate(date);
  const year=wrapper.querySelector(`[name="${key}Year"]`);
  year.value=date?.year??'';
  year.setCustomValidity('');
  const [month, day] = monthDayControls(wrapper);
  writeMonthDay(year.value, month, day, calendar.slice(5));
  writeDateValue(wrapper.querySelector(`[name="${key}"]`), calendar);
}
export function refreshTicketDateLocks(root,record) {
  for(const wrapper of root.querySelectorAll('[data-journey-date]')){
    const key=wrapper.dataset.journeyDate,ordinal=barcodeDateDay(record,key);
    const fullyLocked=railImportFieldLocked(record,key),railLocked=railBarcodeFieldLocked(record,key),locked=!!ordinal||railLocked||fullyLocked;
    const year=wrapper.querySelector('input[type="number"]');
    const parts = monthDayControls(wrapper);
    const qrYear = railQRYear(record, key);
    year.min = String(yearMinimum(qrYear));
    year.step = qrYear ? String(RAIL_QR_YEAR_PERIOD) : '1';
    year.readOnly=fullyLocked;
    wrapper.toggleAttribute('data-barcode-locked',fullyLocked);
    year.parentElement.querySelector('[data-field-source]')?.toggleAttribute('data-source-locked',fullyLocked);
    if(fullyLocked)writeTicketDate(root,key,record[key]);
    else if(railLocked){
      const md=monthDay(record[key]);
      parts[0].value=md.slice(0,2);
      parts[1].value=md.slice(3);
    }
    parts.forEach(input=>{input.disabled=locked;input.toggleAttribute('data-barcode-lock',locked);});
    const part=wrapper.querySelector('.month-day-part');part.toggleAttribute('data-barcode-locked',locked);
    const badge=part.querySelector('[data-field-source]');badge?.toggleAttribute('data-source-locked',locked);
    if (record.type === 'flight' && key === 'departureDate' && !ordinal) year.setCustomValidity('');
  }
}
export function bindTicketDates(form,getRecord) {
  form.addEventListener('input',event=>{
    const wrapper=event.target.closest('[data-journey-date]');if(!wrapper)return;
    const key=wrapper.dataset.journeyDate,record=getRecord(),year=form.elements[key+'Year'],month=form.elements[key+'Month'],day=form.elements[key+'Day'],ordinal=barcodeDateDay(record,key);
    if(railImportFieldLocked(record,key)){writeTicketDate(form,key,record[key]);return;}
    if(event.target.name===key&&!ordinal){try{writeTicketDate(form,key,event.target.value);}catch{year.value='';month.value='';day.value='';}}
    if(railBarcodeFieldLocked(record,key)){
      try{readTicketDate(form,key,record,{strict:true});year.setCustomValidity('');}
      catch(error){year.setCustomValidity(error.message);}
    }else if(ordinal){
      try{writeMonthDay(year.value, month, day, monthDay(dateFromBarcodeYear(year.value,ordinal)));year.setCustomValidity('');}
      catch(error){month.value='';day.value='';year.setCustomValidity(error.message);}
    }else{
      const target = event.target;
      if ((target === month || target === day) && target.tagName === 'INPUT') {
        const digits = target.value.normalize('NFKC').replace(/[^0-9]/g, '').slice(0, 2);
        if (target.value !== digits) target.value = digits;
      }
      if ((target === month || target === year) && day.tagName === 'SELECT') {
        day.innerHTML = options(daysInMonth(year.value, month.value), day.value, '日');
      }
    }
    writeDateValue(form.elements[key], calendarDate(readTicketDate(form, key, record)));
  },true);
}

export function dateControl(name, value = '', required = false, { id = '', searchField = '' } = {}) {
  const attrs = `name="${e(name)}"${id ? ` id="${e(id)}"` : ''}${searchField ? ` data-search-field="${e(searchField)}"` : ''} data-date-control${required ? ' required aria-required="true"' : ''}`;
  // Preserve the known precision of historical dates instead of inventing a day.
  if (/^\d{4}$/.test(value)) {
    return `<select ${attrs}>${Array.from({ length: 401 }, (_, index) => 2200 - index).map(year => `<option value="${year}"${String(year) === value ? ' selected' : ''}>${year}年</option>`).join('')}</select>`;
  }
  const month = /^\d{4}-\d{2}$/.test(value);
  return `<input ${attrs} type="${month ? 'month' : 'date'}" value="${e(value)}" min="${month ? '1800-01' : '1800-01-01'}" max="${month ? '2200-12' : '2200-12-31'}" />`;
}

export function bindDatePickers(root) {
  for (const input of root.querySelectorAll('[data-date-control], input[type="date"], input[type="month"], input[type="time"]')) {
    input.addEventListener('click', event => {
      if (input.disabled || input.readOnly || typeof input.showPicker !== 'function') return;
      try { input.showPicker(); event.preventDefault(); } catch {
        // Older WebViews can still use the browser's normal control.
      }
    });
    input.addEventListener('change', () => input.dispatchEvent(new input.ownerDocument.defaultView.Event('input', { bubbles: true })));
  }
}
