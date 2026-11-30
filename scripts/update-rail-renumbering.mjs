import { writeFile } from 'node:fs/promises';

const official = new URL('https://mobile.12306.cn/otsmobile/h5/otsbussiness/trainPrefix/trainPrefix.html');
async function read(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`12306 returned HTTP ${response.status}`);
  return response.text();
}

const page = await read(official);
const script = page.match(/src="(js\/trainPrefix\.[\w-]+\.js)"/)?.[1];
if (!script) throw new Error('Could not identify the 12306 train comparison data');
const source = await read(new URL(script, official));
const candidates = [...source.matchAll(/\[(?:\["[^"\\]*","[^"\\]*","[^"\\]*","[^"\\]*"\],?){3,}\]/g)]
  .map(match => JSON.parse(match[0]));
const rows = candidates.sort((first, second) => second.length - first.length)[0] || [];
if (rows.length < 1000 || rows.some(([old, origin, destination, train]) =>
  !/^[A-Z]?\d{1,5}$/.test(old) || !/^[A-Z]\d{1,5}$/.test(train) || !origin || !destination || origin === destination)) {
  throw new Error('The published 12306 comparison table could not be verified');
}
const byOldNumber = new Map();
for (const [old, origin, destination, train] of rows) {
  const item = [train, origin, destination];
  if (byOldNumber.has(old) && JSON.stringify(byOldNumber.get(old)) !== JSON.stringify(item)) {
    throw new Error(`Ambiguous 12306 train number ${old}`);
  }
  byOldNumber.set(old, item);
}
const entries = [...byOldNumber].sort(([a], [b]) => a.localeCompare(b, 'en'));
const body = entries.map(([old, item]) => `  ${JSON.stringify(old)}: ${JSON.stringify(item)}`).join(',\n');
await writeFile(new URL('../src/data/rail-renumbering.js', import.meta.url),
  `// 12306's first train renumbering, effective 2026-11-25.\n// ${new URL(script, official)}\nexport const RAIL_RENUMBERING = {\n${body}\n};\n`);
console.log(`Saved ${entries.length} official train number mappings`);
