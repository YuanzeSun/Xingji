import {escape as e} from './html.js';
import {boardingCodeDefaults, createBoardingCode, BCBP_FORMATS} from './bcbp.js';
import {hasChineseName} from './flight-passenger.js';
import {fieldSourceBadge} from './field-sources.js';
import {barcodeRequiredMark} from './ticket-form.js';
import {hasOriginalBoardingCode} from './boarding-metadata.js';

function generatorBadge(key,values,record,profile) {
  const kind=record.boardingCode ? record.boardingCodeSource==='generated' ? 'generated' : 'barcode' : key==='passenger' && profile && values.passenger ? 'profile' : ['format','status'].includes(key) ? 'default' : '';
  const field='bcbp:'+key;
  return fieldSourceBadge(field,{[field]:values[key],fieldSources:{[field]:kind}});
}
const englishPassengerField=(values,record,{profile}={})=>`<label class="field" data-bcbp-passenger-field><span>条码英文姓名${barcodeRequiredMark}${generatorBadge('passenger',values,record,profile)}</span><input data-bcbp="passenger" value="${e(values.passenger || '')}" maxlength="20" placeholder="姓/名，如：ZHANG/SAN" autocomplete="off" spellcheck="false" /></label>`;
export function boardingGeneratorMarkup(record,{profile}={}) {
  if(record.type!=='flight')return '';
  const values=boardingCodeDefaults(record,{profile});
  const scanned=hasOriginalBoardingCode(record);
  const formats = BCBP_FORMATS.map(format =>
    `<option value="${format}"${values.format === format ? ' selected' : ''}>${format === 'QRCode' ? 'QR Code' : format}</option>`).join('');
  const format = `<label class="field"><span>条码格式${barcodeRequiredMark}${generatorBadge('format',values,record,profile)}</span><select data-bcbp="format">${formats}</select></label>`;
  const input=(key,label,max,placeholder)=>`<label class="field"><span>${label}${key==='status' ? barcodeRequiredMark : ''}${generatorBadge(key,values,record,profile)}</span><input data-bcbp="${key}" value="${e(values[key]||'')}" maxlength="${max}" placeholder="${placeholder}" autocomplete="off" spellcheck="false" ${key==='status'?'inputmode="numeric"':''}/></label>`;
  return `<div class="boarding-generator" data-bcbp-generator><h4>登机牌条码信息</h4><fieldset data-bcbp-fields${scanned ? ' disabled' : ''}><div class="form-grid">${hasChineseName(record.passenger)?englishPassengerField(values,record,{profile}):''}${input('sequence','值机序号（SEQ）',5,'如：25')}${input('status','打印时旅客状态',1,'如：1（已值机）')}${format}</div></fieldset></div>`;
}

export function readBoardingGenerator(section) {
  return Object.fromEntries([...section.querySelectorAll('[data-bcbp]')].map(input=>[input.dataset.bcbp,input.value]));
}

export function automaticBoardingCode(record,settings,{profile}={}) {
  const values={...boardingCodeDefaults(record,{useSaved:false,profile}),...settings};
  return createBoardingCode(values,values.format);
}

export function editBoardingGeneratorField(input) {
  if (input.dataset.bcbp === 'sequence' && /\s/u.test(input.value)) {
    const caret = input.value.slice(0, input.selectionStart).replace(/\s/gu, '').length;
    input.value = input.value.replace(/\s/gu, '');
    input.setSelectionRange(caret, caret);
  }
  const field='bcbp:'+input.dataset.bcbp,badge=input.closest('.field').querySelector('[data-field-source]');
  if(badge)badge.outerHTML=fieldSourceBadge(field,{[field]:input.value,fieldSources:{[field]:'manual'}});
}

export function refreshBoardingPassenger(section,record,{profile,resetName=false}={}) {
  const panel=section.querySelector('[data-bcbp-generator]');if(!panel)return;
  const previous=panel.querySelector('[data-bcbp-passenger-field]');
  if(!hasChineseName(record.passenger)){previous?.remove();return;}
  if (previous && !resetName) return;
  previous?.remove();
  const values=boardingCodeDefaults(resetName ? {...record,boardingCode:''} : record,{profile});
  panel.querySelector('.form-grid').insertAdjacentHTML('afterbegin',englishPassengerField(values,record,{profile}));
}
export function refreshBoardingGenerator(section,record,{profile}={}) {
  const fields = section.querySelector('[data-bcbp-fields]');
  if (!fields) return;
  refreshBoardingPassenger(section,record,{profile});
  const values=boardingCodeDefaults(record,{profile});
  fields.disabled = hasOriginalBoardingCode(record);
  for(const input of fields.querySelectorAll('[data-bcbp]')){
    input.value=values[input.dataset.bcbp] || '';
    input.disabled=fields.disabled;
    const badge=input.closest('.field').querySelector('[data-field-source]');if(badge)badge.outerHTML=generatorBadge(input.dataset.bcbp,values,record,profile);
  }
}
