import { KTX_TEMPLATE } from './rail-template.js';

export const RAIL_POINTS_FARE = 'points';
export const POINTS_FARE_LABEL = '积分兑换';

export const cashFare = price => price && price !== RAIL_POINTS_FARE ? Number(price) : null;
export const fareLabel = (price, template) => price === RAIL_POINTS_FARE ? POINTS_FARE_LABEL
  : price ? template === KTX_TEMPLATE ? `${Number(price).toLocaleString('zh-CN')} 韩元` : `¥${price}` : '';
