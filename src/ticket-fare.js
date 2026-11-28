export const RAIL_POINTS_FARE = 'points';
export const POINTS_FARE_LABEL = '积分兑换';

export const cashFare = price => price && price !== RAIL_POINTS_FARE ? Number(price) : null;
export const fareLabel = price => price === RAIL_POINTS_FARE ? POINTS_FARE_LABEL : price ? `¥${price}` : '';
