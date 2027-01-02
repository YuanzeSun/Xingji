export const KTX_SEAT_CLASSES = Object.freeze({ 二等座: '일반실', 一等座: '우등실' });

export const RAIL_SEAT_CLASSES = Object.freeze([
  '商务座', '特等座', '优选一等座', '一等座', '二等座', '高级软卧', '软卧', '硬卧', '一等卧', '二等卧', '动卧', '软座', '硬座', '新空调软卧', '新空调硬卧', '新空调软座', '新空调硬座'
]);

const railSeatClassPattern = new RegExp([...RAIL_SEAT_CLASSES].sort((a, b) => b.length - a.length).join('|'), 'g');
const railSeatClassSuffix = new RegExp('(?:卧代)?(?:' + railSeatClassPattern.source + ')$');

export const stripRailSeatClassSuffix = text => text.replace(railSeatClassSuffix, '');

export function readRailSeatClasses(text) {
  const compact = text.normalize('NFKC').replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '');
  const classes = new Set(compact.match(railSeatClassPattern));
  return [...classes].filter(label => !classes.has('新空调' + label));
}

const aliases = {
  rail: { 商务: '商务座', 特等: '特等座', 一等: '一等座', 二等: '二等座' },
  flight: { 经济: '经济舱', 超经: '超级经济舱', 高端经济舱: '超级经济舱', 公务: '公务舱', 商务: '公务舱', 商务舱: '公务舱', 头等: '头等舱' }
};

export function flightCabinLabel(value) {
  const cabin=normalizeSeatClass(value,'flight');
  return /^[A-Z]\d{0,2}$/.test(cabin) ? cabin+'舱' : cabin;
}

export function normalizeSeatClass(value, type) {
  const trimmed = String(value || '').trim();
  const key = trimmed.normalize('NFKC').replace(/\s+/g, '');
  if (type === 'flight') {
    const code = key.match(/^([A-Z]\d{0,2})(?:舱)?$/i)?.[1] || key.match(/^(?:经济舱|超级经济舱|公务舱|商务舱|头等舱)[(]([A-Z]\d{0,2})[)]$/i)?.[1] || key.match(/^([A-Z]\d{0,2})(?:舱)?[(](?:经济舱|超级经济舱|公务舱|商务舱|头等舱)[)]$/i)?.[1];
    if (code) return code.toUpperCase();
  }
  const names = aliases[type] || {};
  return (Object.hasOwn(names, key) ? names[key] : '') || (type === 'rail' && RAIL_SEAT_CLASSES.includes(key) ? key : trimmed);
}
