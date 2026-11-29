const luminance = (data, index) => (77 * data[index] + 150 * data[index + 1] + 29 * data[index + 2]) >> 8;

export function stretchCodeContrast({ data }, { clip, minRange }) {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 16) histogram[luminance(data, i)]++;
  const cutoff = Math.floor(Math.ceil(data.length / 16) * clip);
  let low = 0, high = 255, count = 0;
  while (low < high && (count += histogram[low]) <= cutoff) low++;
  count = 0;
  while (high > low && (count += histogram[high]) <= cutoff) high--;
  if (high - low < minRange) return;
  const scale = 255 / (high - low);
  const levels = Uint8ClampedArray.from({ length: 256 }, (_, light) => (light - low) * scale);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = levels[luminance(data, i)];
}

function edgeBounds(weights, total) {
  let low = 0, high = weights.length - 1, sum = 0;
  while (low < high && (sum += weights[low]) < total * .015) low++;
  sum = 0;
  while (high > low && (sum += weights[high]) < total * .015) high--;
  const margin = Math.max(24, Math.ceil((high - low) * .18));
  return [Math.max(0, low - margin), Math.min(weights.length, high + margin + 1)];
}

export function barcodeRecoveryGeometry({ data, width, height }) {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = luminance(data, i * 4);

  const columns = new Float64Array(width), rows = new Float64Array(height);
  let horizontal = 0, vertical = 0, weight = 0;
  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const i = y * width + x, top = i - width, bottom = i + width;
      const dx = gray[top + 1] + 2 * gray[i + 1] + gray[bottom + 1] - gray[top - 1] - 2 * gray[i - 1] - gray[bottom - 1];
      const dy = gray[bottom - 1] + 2 * gray[bottom] + gray[bottom + 1] - gray[top - 1] - 2 * gray[top] - gray[top + 1];
      const strength = dx * dx + dy * dy;
      if (strength < 16) continue;
      // A fourfold angle puts horizontal and vertical bar edges in the same orientation.
      const real = dx * dx - dy * dy, imaginary = 2 * dx * dy;
      horizontal += (real * real - imaginary * imaginary) / strength;
      vertical += 2 * real * imaginary / strength;
      weight += strength;
      columns[x] += strength;
      rows[y] += strength;
    }
  }
  if (!weight) return null;
  const [x, right] = edgeBounds(columns, weight), [y, bottom] = edgeBounds(rows, weight);
  const angle = Math.atan2(vertical, horizontal) / 4;
  const coherentTilt = Math.hypot(horizontal, vertical) >= weight * .25 && Math.abs(angle) >= Math.PI / 60;
  return { x, y, width: right - x, height: bottom - y, angle: coherentTilt ? angle : 0 };
}

export function thresholdUnevenLighting(pixels) {
  const { data, width, height } = pixels, stride = width + 1;
  const sums = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x, index = y * stride + x + 1;
      const gray = luminance(data, i * 4);
      data[i * 4] = gray;
      row += gray;
      sums[index + stride] = sums[index] + row;
    }
  }

  // Compare each pixel to its neighborhood so a paper shadow does not hide faint bars.
  const radius = 16;
  for (let y = 0; y < height; y++) {
    const top = Math.max(y - radius, 0), bottom = Math.min(y + radius + 1, height);
    for (let x = 0; x < width; x++) {
      const left = Math.max(x - radius, 0), right = Math.min(x + radius + 1, width);
      const sum = sums[bottom * stride + right] - sums[top * stride + right] - sums[bottom * stride + left] + sums[top * stride + left];
      const i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = (data[i] + 2) * (bottom - top) * (right - left) < sum ? 0 : 255;
    }
  }
  return pixels;
}
