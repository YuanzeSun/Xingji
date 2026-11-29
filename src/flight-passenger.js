import {resolvePlace} from './places.js';

export const hasChineseName=value=>/\p{Script=Han}/u.test(value || '');
const nameKey=value=>String(value || '').normalize('NFKC').toUpperCase().replace(/[^A-Z\p{Script=Han}]/gu,'');

export function flightNameLanguage(record) {
  const origin=resolvePlace(record,'origin'),destination=resolvePlace(record,'destination');
  if(origin.status!=='matched' || destination.status!=='matched')return '';
  return origin.country==='CN' && destination.country==='CN' ? 'zh' : 'en';
}

export function flightPassengerName(record,code={}) {
  const current=record.passenger || '', currentKey=nameKey(current);
  // A manual correction must not be replaced by a different passenger from a scan.
  if(current && record.boardingCodeSource!=='generated' && ![code.passenger,code.passengerChinese].some(name=>name && nameKey(name)===currentKey))return current;
  if(code.passengerChinese)return code.passengerChinese;
  const isChinese=hasChineseName(current);
  const chinese=isChinese ? current : '';
  const english=!isChinese && current || code.passenger || '';
  const language=flightNameLanguage(record);
  return language==='zh' ? chinese || english : language==='en' ? english || chinese : current || english || chinese;
}

export function flightPassengerEnglishName(record, code = {}) {
  const current = String(record.passenger || '').normalize('NFKC').trim();
  if (/^\p{Script=Latin}[\p{Script=Latin}\p{M} /.'’\-]*$/u.test(current)) return current.toUpperCase();
  const codeMatches = !current || record.boardingCodeSource === 'generated' ||
    record.fieldSources?.passenger === 'profile-match' ||
    (code.passengerChinese && nameKey(code.passengerChinese) === nameKey(current));
  return codeMatches ? code.passenger || '' : '';
}
