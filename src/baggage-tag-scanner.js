import { bindCodeCamera, codeCameraMarkup } from './code-camera.js';

export function baggageTagScannerMarkup() {
  return `<div data-baggage-tag-scanner>
    <div class="code-actions">
      <button type="button" class="button small secondary" data-code-start>扫描行李条码</button>
      <button type="button" class="button small secondary" data-baggage-tag-upload>上传条码图片</button>
      <input type="file" accept="image/png,image/jpeg,image/webp" data-baggage-tag-photo hidden />
    </div>
    ${codeCameraMarkup('baggage-camera-zoom-stops')}
    <p data-baggage-tag-status role="status" hidden></p>
  </div>`;
}

function hasBaggageTag(value, number) {
  const tags = value.normalize('NFKC').matchAll(/(?<!\d)(\d{10})(?!\d)(?:\s*[-–—]\s*(\d{10})(?!\d))?/g);
  for (const [, first, last] of tags) if (number === first || (last && first <= number && number <= last)) return true;
  return false;
}

export function bindBaggageTagScanner(form, {
  isCurrent = () => true, onStart = () => {}, cameraOptions,
  loadReader = async () => (await import('./code-reader.js')).readBaggageTagsFromImage
} = {}) {
  const section = form.querySelector('[data-baggage-tag-scanner]');
  if (!section) return null;
  const input = form.elements.baggageTagNumbers;
  const photo = section.querySelector('[data-baggage-tag-photo]');
  const status = section.querySelector('[data-baggage-tag-status]');
  const upload = section.querySelector('[data-baggage-tag-upload]');
  const win = form.ownerDocument.defaultView;
  let generation = 0, reading = false;

  function show(text) {
    status.textContent = text;
    status.hidden = !text;
  }
  function reset() {
    generation++;
    reading = false;
    show('');
  }
  async function read(image, options = {}) {
    if (!isCurrent()) return false;
    const request = generation;
    const explicit = !options.cameraFrame;
    if (explicit) {
      reading = true;
      show('正在识别行李条码…');
    }
    try {
      const decode = await loadReader();
      const numbers = await decode(image, options);
      if (request !== generation || !section.isConnected || !isCurrent()) return false;
      if (!numbers.length) {
        if (explicit) show('未识别到 10 位行李牌号');
        return false;
      }
      if (numbers.length > 1) {
        show('读到多个编号，请一次识别一张行李牌');
        return false;
      }
      const [number] = numbers;
      const value = input.value.trim();
      if (hasBaggageTag(value, number)) {
        show('已录入此行李牌号');
        return true;
      }
      input.value = value ? value + ' / ' + number : number;
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
      show('已录入行李牌号 ' + number);
      return true;
    } catch (error) {
      if (request === generation && section.isConnected && isCurrent()) show(error.message || '行李条码读取失败');
      return false;
    } finally {
      if (request === generation && explicit) reading = false;
    }
  }
  const camera = bindCodeCamera(section, read, {
    ...cameraOptions,
    onStart() { reset(); onStart(); },
    onCancel: reset
  });
  const submit = event => {
    if (!reading) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    show('正在识别行李条码，请稍候');
  };
  form.addEventListener('submit', submit, true);
  upload.addEventListener('click', () => photo.click());
  photo.addEventListener('change', () => {
    const file = photo.files?.[0];
    photo.value = '';
    if (!file || !isCurrent()) return;
    camera.stop();
    onStart();
    void read(file);
  });
  return {
    stop: camera.stop,
    dispose() {
      reset();
      camera.dispose();
      form.removeEventListener('submit', submit, true);
    }
  };
}
