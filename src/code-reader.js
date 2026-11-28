import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { symbolImage } from './barcode-symbols.js';
import { codeDataFromResult, MAX_CODE_BYTES, normalizeCodeData, symbolFromCodeData } from './barcode-data.js';
import { readBCBP } from './bcbp-reader.js';
import { RAIL_TICKET_CODE_FORMATS } from './ticket-code.js';
import { barcodeRecoveryGeometry, thresholdUnevenLighting } from './barcode-preprocessing.js';

let initialized;
export function prepareCodeReader(overrides) {
  if (!initialized) {
    const config = overrides || { locateFile: path => new URL('./vendor/' + path, location.href).href };
    initialized = prepareZXingModule({ overrides: config, fireImmediately: true }).catch(error => { initialized = null; throw error; });
  }
  return initialized;
}
const sameBytes = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
const pdfFormats = ['PDF417', 'CompactPDF417', 'MicroPDF417'];
const flightFormats = [...pdfFormats, 'Aztec', 'QRCode', 'DataMatrix', 'Code128'];
const formatsFor = type => type === 'flight' ? flightFormats : RAIL_TICKET_CODE_FORMATS;
const options = { tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: false, maxNumberOfSymbols: 8, minLineCount: 2, textMode: 'Plain' };
const boardingOptions = { ...options, formats: flightFormats };
const quickBoardingOptions = { ...boardingOptions, tryHarder: false, tryInvert: false };
// The bundled PDF417 and linear readers skip ZXing's inverted-image pass.
const pdfOptions = { ...options, formats: pdfFormats, tryInvert: false };
const centerBoardingOptions = { ...pdfOptions, formats: [...pdfFormats, 'QRCode'] };
const boardingStripOptions = { ...pdfOptions, formats: [...pdfFormats, 'Code128'], minLineCount: 1 };
const railStripOptions = { ...pdfOptions, formats: ['Code128'], minLineCount: 1 };
const baggageStripOptions = { ...railStripOptions, formats: ['ITF', 'Code128'] };
const stripContrast = { clip: .01, minRange: 20 };
const faintPDFContrast = { clip: .001, minRange: 8 };
const rawText = result => String.fromCharCode(...result.bytes);
const isBoardingResult = result => result.bytes.length <= MAX_CODE_BYTES && !!readBCBP(rawText(result));

export async function rebuildCodeSymbols(image, type = 'rail', { boardingPass = false, minLineCount = options.minLineCount } = {}) {
  await prepareCodeReader();
  return rebuildResults(await readBarcodes(image, { ...options, formats: formatsFor(type), minLineCount }), type, boardingPass);
}

async function rebuildResults(results, type, boardingPass) {
  const codes = [], issues = [];
  for (const result of results.filter(result => result.isValid)) {
    try {
      const compact = pdfFormats.includes(result.format) && result.format !== 'PDF417';
      const source = codeDataFromResult(compact ? { ...result, format: 'PDF417', symbologyIdentifier: ']L2' } : result);
      let expected = result.bytes;
      if (boardingPass && expected[22] !== 32 && isBoardingResult(result)) {
        expected = expected.slice();
        expected[22]=32;
        source.rawBytes=btoa(String.fromCharCode(...expected));
      }
      const data = boardingPass && source.format !== 'PDF417' ? normalizeCodeData({ ...source, format: 'PDF417', symbologyIdentifier: ']L2', parameters: { symbolVersion: '', errorCorrectionLevel: '', mask: null } }) : source;
      const symbol = symbolFromCodeData(data), redrawn = symbolImage(symbol, type);
      const checked = await readBarcodes(redrawn, { ...options, tryRotate: false, tryInvert: false, formats: [data.format], maxNumberOfSymbols: 1 });
      const match = checked.find(check => {
        if (!check.isValid || check.format !== data.format || check.symbologyIdentifier !== data.symbologyIdentifier || !sameBytes(check.bytes, expected)) return false;
        const restored = codeDataFromResult(check);
        return restored.gs1 === data.gs1 && JSON.stringify(restored.eci) === JSON.stringify(data.eci);
      });
      if (!match) throw new Error('重新编码后信息不一致，未保存该条码');
      if (codes.some(code => JSON.stringify(code.data) === JSON.stringify(data))) continue;
      codes.push({ format: data.format, data, symbol, image: redrawn, byteLength: result.bytes.length, isLink: /^https?:\/\//i.test(result.text), verified: true });
    } catch (error) { issues.push(error.message || '未能原样重建该条码'); }
  }
  return { codes, issues };
}

async function withCodeImage(source, read) {
  if (!(source instanceof Blob)) return read(source);
  if (source.size > 50 * 1024 * 1024) throw new Error('请选择50MB以内的图片');
  const url = URL.createObjectURL(source);
  try {
    const image = new Image(); image.src = url; await image.decode();
    return await read(image);
  } finally { URL.revokeObjectURL(url); }
}

function imagePixels(source, { x = 0, y = 0, width, height, edge, upscale = false, contrast, rotation = 0 } = {}) {
  width ??= source.naturalWidth || source.width;
  height ??= source.naturalHeight || source.height;
  if (!width || !height) throw new Error('图片无法读取');
  const cosine = Math.abs(Math.cos(rotation)), sine = Math.abs(Math.sin(rotation));
  const rotatedWidth = width * cosine + height * sine, rotatedHeight = height * cosine + width * sine;
  const longest = Math.max(rotatedWidth, rotatedHeight);
  const scale = Math.min(upscale ? 2 : 1, (edge ?? longest) / longest);
  const capture = !rotation && scale === 1 ? source.getContext?.('2d') : null;
  if (capture?.getContextAttributes?.()?.alpha === false) {
    const pixels = capture.getImageData(x, y, width, height);
    return contrast ? stretchCodeContrast(pixels, contrast) : pixels;
  }
  const canvas = (source.ownerDocument || document).createElement('canvas');
  canvas.width = Math.max(1, Math.round(rotatedWidth * scale)); canvas.height = Math.max(1, Math.round(rotatedHeight * scale));
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    // Interpolation can erase narrow bars when enlarging a camera crop.
    if (scale > 1) context.imageSmoothingEnabled = false;
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    if (rotation) {
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate(rotation);
      context.drawImage(source, x, y, width, height, -width * scale / 2, -height * scale / 2, width * scale, height * scale);
    } else context.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return contrast ? stretchCodeContrast(pixels, contrast) : pixels;
  } finally { canvas.width = canvas.height = 1; }
}

function stretchCodeContrast(pixels, { clip, minRange }) {
  const { data } = pixels, histogram = new Uint32Array(256);
  const luminance = i => (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
  for (let i = 0; i < data.length; i += 16) histogram[luminance(i)]++;
  const cutoff = Math.floor(Math.ceil(data.length / 16) * clip);
  let low = 0, high = 255, count = 0;
  while (low < high && (count += histogram[low]) <= cutoff) low++;
  count = 0;
  while (high > low && (count += histogram[high]) <= cutoff) high--;
  if (high - low < minRange) return pixels;
  const scale = 255 / (high - low);
  const levels = Uint8ClampedArray.from({ length: 256 }, (_, light) => (light - low) * scale);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = levels[luminance(i)];
  return pixels;
}

function centeredBarcodeFrames(width, height) {
  const stripWidth = Math.ceil(width / 2), stripHeight = Math.ceil(height / 2);
  const longest = Math.max(width, height);
  const enhanced = { edge: longest <= 1200 ? longest * 2 : 2400, upscale: longest <= 1200, contrast: stripContrast };
  // Keep both ends and quiet zones visible for a horizontal or vertical strip.
  return [
    { ...enhanced, width, y: Math.floor((height - stripHeight) / 2), height: stripHeight },
    { ...enhanced, x: Math.floor((width - stripWidth) / 2), width: stripWidth, height }
  ];
}

function* recoveryPixels(image, cameraFrame) {
  const full = imagePixels(image, { edge: 2400 });
  const geometry = barcodeRecoveryGeometry(full);
  if (!geometry) return;
  const { x, y, width, height, angle } = geometry;
  if (!cameraFrame || cameraFrame % 2 === 1) {
    const scaleX = (image.naturalWidth || image.width) / full.width;
    const scaleY = (image.naturalHeight || image.height) / full.height;
    const crop = { x: x * scaleX, y: y * scaleY, width: width * scaleX, height: height * scaleY, edge: 2400 };
    if (width * height < full.width * full.height * .85 || angle) {
      const pixels = imagePixels(image, { ...crop, rotation: -angle, upscale: true });
      yield { pixels };
      yield { pixels: thresholdUnevenLighting(pixels), binarizer: 'FixedThreshold' };
    }
  }
  yield { pixels: thresholdUnevenLighting(full), binarizer: 'FixedThreshold' };
}

function* scanPasses(image, frames, options, cameraFrame) {
  for (const { reader = options, ...frame } of frames) {
    yield { pixels: imagePixels(image, frame), reader };
  }
  for (const { pixels, binarizer } of recoveryPixels(image, cameraFrame)) {
    yield { pixels, reader: binarizer ? { ...options, binarizer } : options };
  }
}

function baggageNumbers(results) {
  return [...new Set(results.filter(result => result.isValid && result.bytes.length === 10)
    .map(rawText).filter(number => /^\d{10}$/.test(number)))];
}

export async function readBaggageTagsFromImage(source, { cameraFrame = 0 } = {}) {
  await prepareCodeReader();
  return withCodeImage(source, async image => {
    const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
    if (width * height > 24_000_000) throw new Error('图片尺寸过大');
    const frames = [{ edge: 1800 }, ...centeredBarcodeFrames(width, height)];
    if (cameraFrame % 4 === 0) frames.push({ edge: 2400, upscale: true, contrast: stripContrast });
    for (const { pixels, reader } of scanPasses(image, frames, baggageStripOptions, cameraFrame)) {
      const numbers = baggageNumbers(await readBarcodes(pixels, reader));
      if (numbers.length) return numbers;
    }
    return [];
  });
}

function* boardingFrames(source, cameraFrame) {
  const width = source.naturalWidth || source.width, height = source.naturalHeight || source.height;
  const longest = Math.max(width, height);
  const centerWidth = Math.ceil(width * .65), centerHeight = Math.ceil(height * .65);
  // Start live scans where users aim and preserve the fine bars at native resolution.
  const center = { x: Math.floor((width - centerWidth) / 2), y: Math.floor((height - centerHeight) / 2),
    width: centerWidth, height: centerHeight, edge: 2400, contrast: faintPDFContrast, reader: pdfOptions };
  const centerFirst = cameraFrame && longest >= 1100;
  if (centerFirst) {
    yield { ...center, reader: centerBoardingOptions };
    yield { reader: quickBoardingOptions };
  }
  yield { edge: 1800, reader: boardingOptions };
  if (!centerFirst) yield center;
  yield* centeredBarcodeFrames(width, height);

  // Keep the full width or height so a long code does not get split across tiles.
  const stripHeight = Math.ceil(height * .67), stripWidth = Math.ceil(width * .67);
  const extra = [
    ...(longest > 1100 ? [{ edge: 1100 }] : []),
    ...(longest > 1800 ? [{ edge: 2600 }] : []),
    ...(longest < 1800 ? [{ edge: 1800, upscale: true }] : []),
    { edge: Math.min(2400, Math.round(longest * 1.5)), upscale: true, contrast: stripContrast },
    { width, height: stripHeight, edge: 1800 },
    { y: height - stripHeight, width, height: stripHeight, edge: 1800 },
    { width: stripWidth, height, edge: 1800 },
    { x: width - stripWidth, width: stripWidth, height, edge: 1800 }
  ];
  // Spread deeper retries across live frames so a miss does not delay the next image.
  if (cameraFrame) yield extra[(cameraFrame - 1) % extra.length];
  else yield* extra;
}

async function readFlightImage(source, cameraFrame = 0) {
  await prepareCodeReader();
  return withCodeImage(source, async image => {
    let fallback = [], issues = [];
    for (const { pixels, reader } of scanPasses(image, boardingFrames(image, cameraFrame), boardingStripOptions, cameraFrame)) {
      const results = (await readBarcodes(pixels, reader)).filter(result => result.isValid);
      if (!cameraFrame && reader === boardingOptions) fallback = results;
      const boarding = results.filter(isBoardingResult);
      if (!boarding.length) continue;
      const rebuilt = await rebuildResults(boarding, 'flight', true);
      if (rebuilt.codes.length) return rebuilt;
      issues.push(...rebuilt.issues);
    }
    if (!fallback.length) return { codes: [], issues };
    return rebuildResults(fallback, 'flight', true);
  });
}

export async function rebuildCodesFromImage(source, type = 'rail', { cameraFrame } = {}) {
  const result = type === 'flight' ? await readFlightImage(source, cameraFrame) :
    await withCodeImage(source, async image => {
      const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
      if (width * height > 24_000_000) throw new Error('图片尺寸过大，请选择原始票据截图');
      const first = await rebuildCodeSymbols(imagePixels(image), type, { minLineCount: cameraFrame ? 1 : undefined });
      if (first.codes.length) return first;
      const frames = centeredBarcodeFrames(width, height);
      if (!cameraFrame || cameraFrame % 4 === 0) frames.push({ edge: 2400, upscale: true, contrast: stripContrast });
      for (const { pixels, reader } of scanPasses(image, frames, railStripOptions, cameraFrame)) {
        const codes = await readBarcodes(pixels, reader);
        if (!codes.length) continue;
        const rebuilt = await rebuildResults(codes, type, false);
        if (rebuilt.codes.length) return rebuilt;
        first.issues.push(...rebuilt.issues);
      }
      return first;
    });
  return { ...result, codes: result.codes.map(({ format, data, byteLength, isLink, verified }) => ({ format, data, byteLength, isLink, verified })) };
}
