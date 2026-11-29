import { AIRLINE_LOGOS } from './data/airline-logos.js';
import { normalizePlaceKey } from './places.js';

const key = value => normalizePlaceKey(value).replace(/(?:股份)?有限公司$|公司$/, '');
const names = new Map();
for (const [id, logo] of Object.entries(AIRLINE_LOGOS)) {
  for (const name of logo.names) {
    const normalized = key(name);
    if (!names.has(normalized)) names.set(normalized, new Set());
    names.get(normalized).add(id);
  }
}
export function airlineLogo(airline = '') {
  const matches = names.get(key(airline));
  if (matches?.size !== 1) return null;
  const id = matches.values().next().value;
  return { id, ...AIRLINE_LOGOS[id] };
}
