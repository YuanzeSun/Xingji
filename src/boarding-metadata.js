const baggageLabels = {
  baggageTagNumbers: '行李牌号', checkedBaggageCount: '托运行李件数',
  checkedBaggageWeight: '托运行李总重（kg）'
};
const loyaltyLabels = {
  frequentFlyerCarrier: '常旅客计划航司', frequentFlyerNumber: '常旅客会员号'
};
const marketingLabels = { marketingCarrier: '营销航司', marketingFlightNumber: '购票航班号' };
export const BOARDING_METADATA_LABELS = { ...baggageLabels, ...loyaltyLabels, ...marketingLabels };
export const BOARDING_METADATA_FIELDS=Object.keys(BOARDING_METADATA_LABELS);
export const BOARDING_BAGGAGE_FIELDS = Object.keys(baggageLabels);
export const BOARDING_LOYALTY_FIELDS = Object.keys(loyaltyLabels);
export const BOARDING_MARKETING_FIELDS = Object.keys(marketingLabels);
export const hasOriginalBoardingCode = record => Boolean(record.boardingCode && record.boardingCodeSource === 'original');
export const BOARDING_CHANGE_FIELDS = ['gate', 'boardingTime'];
export const isScannedBoardingDetail = (record, field) => record.type === 'flight' && BOARDING_CHANGE_FIELDS.includes(field) &&
  hasOriginalBoardingCode(record) && record.fieldSources?.[field] === 'barcode' && Boolean(record[field]);
export const flightTicketNumber = value => String(value || '').normalize('NFKC').replace(/[\s-]/g, '')
  .match(/^(\d{13})(?:\/\d{1,2})?$/)?.[1] || '';
export function boardingMetadataValues(read) {
  const values={};
  for (const key of [...BOARDING_LOYALTY_FIELDS, 'marketingCarrier']) if (read[key]) values[key] = read[key];
  if(read.legIndex === 0 && read.baggageSeries?.length){
    values.checkedBaggageCount=String(read.baggageSeries.reduce((total,series)=>total+series.count,0));
    values.baggageTagNumbers=read.baggageSeries.map(({number,count})=>count===1 ? number : number+'–'+String(Number(number)+count-1).padStart(10,'0')).join(' / ');
  }
  return values;
}
