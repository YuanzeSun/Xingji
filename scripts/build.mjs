import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { resolve, relative, join } from 'node:path';
import { extensionArchive } from './package-extension.mjs';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'dist');
const builtAt = Date.now();
const { version: packageVersion } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
let revision = process.env.GITHUB_SHA;
if (!revision) {
  try { revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { revision = ''; }
}
const webVersion = 'v' + packageVersion + (revision ? ' · ' + revision.slice(0, 7) : '');
if (relative(root, out) !== 'dist') throw new Error('Refusing to clean outside the build directory');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(join(root, 'public'), out, { recursive: true });
await cp(join(root, 'LICENSE'), join(out, 'LICENSE'));
await mkdir(join(out, 'licenses'), { recursive: true });
for (const name of ['SOARING-SYMBOLS-MIT.txt', 'Arnie97-rail-qr-MIT.txt', 'airline-logos.json']) await cp(join(root, 'licenses', name), join(out, 'licenses', name));
await mkdir(join(out, 'downloads'), { recursive: true });
await writeFile(join(out, 'downloads/xingji-connector-extension.zip'), await extensionArchive(root));
await mkdir(join(out, 'src'), { recursive: true });
const styles = await readFile(join(root, 'src/styles.css'));
const cssPath = `src/styles-${createHash('sha256').update(styles).digest('hex').slice(0, 12)}.css`;
await writeFile(join(out, cssPath), styles);
const bundled = await build({ absWorkingDir: root, entryPoints: [join(root, 'src/app.js')], bundle: true, splitting: true, format: 'esm', outdir: join(out, 'src'), entryNames: '[name]-[hash]', metafile: true, minify: true, target: 'es2022', chunkNames: 'chunks/[name]-[hash]', define: { XINGJI_WEB_VERSION: JSON.stringify(webVersion) }, logLevel: 'info' });
const entry = Object.entries(bundled.metafile.outputs).find(([, metadata]) => metadata.entryPoint && resolve(root, metadata.entryPoint) === join(root, 'src/app.js'));
if (!entry) throw new Error('Application entry point is missing from the build');
const assetPath = file => './' + relative(out, file).replaceAll('\\', '/');
const appPath = assetPath(resolve(root, entry[0]));
const html = (await readFile(join(root, 'index.html'), 'utf8'))
  .replace('./src/app.js', appPath)
  .replace('./src/styles.css', './' + cssPath)
  .replace('</head>', `  <meta name="xingji-build" content="${builtAt}" />\n  </head>`);
const shellPage = `./index-${createHash('sha256').update(html).digest('hex').slice(0, 12)}.html`;
await writeFile(join(out, 'index.html'), html);
await writeFile(join(out, shellPage), html);
await mkdir(join(out, 'vendor'), { recursive: true });
const copyVendorFile = (source, name) => cp(join(root, source), join(out, 'vendor', name));
await copyVendorFile('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'zxing_reader.wasm');
await copyVendorFile('node_modules/bwip-js/LICENSE', 'BWIP-JS-LICENSE.txt');
await copyVendorFile('node_modules/zxing-wasm/LICENSE', 'ZXING-WASM-LICENSE.txt');
await copyVendorFile('licenses/ZXING-CPP-LICENSE.txt', 'ZXING-CPP-LICENSE.txt');
const paddleSource = join(root, 'node_modules/@paddleocr/paddleocr-js/dist');
const paddleOut = join(out, 'vendor/paddle');
await mkdir(join(paddleOut, 'assets'), { recursive: true });
await build({
  entryPoints: [join(paddleSource, 'index.mjs')], outfile: join(paddleOut, 'index.mjs'),
  bundle: true, format: 'esm', minify: true, target: 'es2022', external: ['fs', 'path']
});
for (const file of await readdir(join(paddleSource, 'assets'))) {
  if (file.endsWith('.js')) await cp(join(paddleSource, 'assets', file), join(paddleOut, 'assets', file));
}
for (const extension of ['mjs', 'wasm']) {
  const name = 'ort-wasm-simd-threaded.jsep.' + extension;
  await copyVendorFile('node_modules/onnxruntime-web/dist/' + name, 'paddle/' + name);
}
for (const name of ['PADDLEOCR-APACHE-2.0.txt', 'PADDLEOCR-NOTICES.txt', 'ONNXRUNTIME-MIT.txt', 'ONNXRUNTIME-THIRD-PARTY.txt']) {
  await copyVendorFile('licenses/' + name, 'paddle/' + name);
}
await copyVendorFile('node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js');
const core = join(root, 'node_modules/tesseract.js-core');
for (const file of await readdir(core)) if (file.endsWith('.wasm') || file.endsWith('.wasm.js')) await cp(join(core, file), join(out, 'vendor', file));
await copyVendorFile('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs');
await cp(join(root, 'node_modules/pdfjs-dist/cmaps'), join(out, 'vendor/cmaps'), { recursive: true });
await cp(join(root, 'node_modules/pdfjs-dist/standard_fonts'), join(out, 'vendor/standard_fonts'), { recursive: true });
for (const [name, source] of [['FFLATE-LICENSE.txt', 'node_modules/fflate/LICENSE'], ['PDF-LIB-LICENSE.txt', 'node_modules/pdf-lib/LICENSE.md'], ['TESSERACT-LICENSE.txt', 'node_modules/tesseract.js/LICENSE.md'], ['TESSERACT-CORE-LICENSE.txt', 'node_modules/tesseract.js-core/LICENSE'], ['PDFJS-LICENSE.txt', 'node_modules/pdfjs-dist/LICENSE']]) {
  await copyVendorFile(source, name);
}
async function fingerprint(paths) {
  const hash = createHash('sha256');
  for (const path of paths) {
    hash.update(path + '\0');
    hash.update(await readFile(join(out, path)));
  }
  return hash.digest('hex').slice(0, 12);
}

const outputFiles = (await readdir(out, { recursive: true, withFileTypes: true }))
  .filter(entry => !entry.isDirectory()).map(entry => assetPath(join(entry.parentPath, entry.name))).sort();
const onDemand = new Set(['./rail-playground/network.json.gz', './place-footprints/regions.json.gz', './flight-waypoints/airspace.json']);
const shell = outputFiles.filter(p => p !== './index.html' && !p.startsWith('./vendor/') && !p.startsWith('./ocr/') && !onDemand.has(p) && !p.endsWith('sw.js'));
const ocrFiles = outputFiles.filter(p =>
  (p.startsWith('./ocr/') && !p.endsWith('.txt')) ||
  (p.startsWith('./vendor/paddle/') && /\.(?:m?js|wasm)$/.test(p)) ||
  p === './vendor/worker.min.js' || p.startsWith('./vendor/tesseract-core')
);
const [version, ocrVersion] = await Promise.all([fingerprint(shell), fingerprint(ocrFiles)]);
const sw = (await readFile(join(root, 'src/sw.template.js'), 'utf8'))
  .replace('__VERSION__', version).replace('__BUILT_AT__', String(builtAt))
  .replace('__SHELL_PAGE__', JSON.stringify(shellPage)).replace('__APP_ENTRY__', JSON.stringify(appPath)).replace('__SHELL__', JSON.stringify(shell))
  .replace('__OCR_VERSION__', ocrVersion).replace('__OCR_FILES__', JSON.stringify(ocrFiles));
await writeFile(join(out, 'sw.js'), sw);
console.log(`Built ${shell.length} offline app files (${version}). OCR assets are cached when first used.`);
