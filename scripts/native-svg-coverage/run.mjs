// Run from the repository root with Node 24 and Chromium.
import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {cpus, tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';

const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium'].find(path => path && existsSync(path));
if (!chrome) throw Error('Set CHROME_BIN to a Chromium executable.');

const enrollment = process.argv.includes('--enrollment');
const {outputFiles} = await build({
  entryPoints: [enrollment ? 'scripts/native-svg-coverage/enrollment.tsx' : 'scripts/native-svg-coverage/fixture.tsx'],
  outfile: 'fixture.js', write: false, bundle: true, jsx: 'automatic', format: 'esm',
});
const script = outputFiles.find(file => file.path.endsWith('.js')).contents;
const wheelStyles = outputFiles.find(file => file.path.endsWith('.css')).text;
const styles = ['src/composer/runtime/ui/radialMenu.css', 'src/composer/runtime/host.css']
  .map(path => readFileSync(path, 'utf8')).join('\n') + wheelStyles;
const favicon = readFileSync('public/favicon.svg');
const server = createServer((request, response) => {
  if (request.url === '/fixture.js') {
    response.setHeader('content-type', 'text/javascript');
    response.end(script);
  } else if (request.url === '/favicon.svg') {
    response.setHeader('content-type', 'image/svg+xml');
    response.end(favicon);
  } else {
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><meta charset="utf-8"><style>' + styles
      + 'html,body{background:transparent!important;margin:0}</style><div id="fixture"></div><script type="module" src="/fixture.js"></script>');
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const profile = mkdtempSync(join(tmpdir(), 'omnium-svg-'));
const timeLimit = setTimeout(() => {
  console.error('Chromium experiment timed out.');
  browser.kill();
  process.exitCode = 1;
}, 90_000).unref();
const browser = spawn(chrome, [
  '--headless', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking',
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, url,
], {stdio: 'ignore'});
let socket;
try {
  let tab;
  for (let attempt = 0; attempt < 100 && !tab; attempt++) {
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      tab = pages.find(page => page.type === 'page');
    } catch { await delay(100); }
  }
  if (!tab) throw Error('Chromium debugging endpoint did not start.');
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  const pending = new Map();
  let next = 0;
  socket.onmessage = ({data}) => {
    const {id, result, error} = JSON.parse(data);
    if (!pending.has(id)) return;
    const {resolve, reject} = pending.get(id);
    pending.delete(id);
    if (error) reject(Error(error.message)); else resolve(result);
  };
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.onclose = () => {
    for (const {reject} of pending.values()) reject(Error('Chromium disconnected.'));
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, {resolve, reject});
    socket.send(JSON.stringify({id, method, params}));
  });
  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  await call('Page.enable');
  await call('Emulation.setDefaultBackgroundColorOverride', {color: {r: 0, g: 0, b: 0, a: 0}});
  const ready = enrollment ? '!!window.productionEnrollment' : '!!window.svgCoverage';
  for (let attempt = 0; attempt < 100 && !await evaluate(ready); attempt++) await delay(100);
  if (!await evaluate(ready)) throw Error('SVG fixture did not load.');
  if (enrollment) {
    for (const ratio of [1, 2]) {
      await call('Emulation.setDeviceMetricsOverride', {width:800,height:600,deviceScaleFactor:ratio,mobile:false});
      console.log(JSON.stringify({ratio, ...await evaluate('productionEnrollment()')},null,2));
    }
  } else {
    const report = {browser: await evaluate('navigator.userAgent'), cpu: cpus()[0]?.model, results: []};
    for (const ratio of [1, 2]) {
      await call('Emulation.setDeviceMetricsOverride', {width: 800, height: 600, deviceScaleFactor: ratio, mobile: false});
      for (const name of ['appearance-eye', 'selector-symbol', 'axis-wheel', 'favicon', 'local-use', 'external-image', 'embedded-image',
        'axis-wheel-coverage', 'css-pixel-viewport']) {
        const bounds = await evaluate(`svgCoverage.mount(${JSON.stringify(name)})`);
        const {data} = await call('Page.captureScreenshot', {format: 'png', fromSurface: true, clip: {...bounds, scale: 1}});
        const result = await evaluate(`svgCoverage.verify(${JSON.stringify(name)},${JSON.stringify(data)})`);
        report.results.push({name, ratio, ...result});
      }
    }
    report.lifecycle = await evaluate('svgCoverage.lifecycle()');
    const heap = async () => {
      await call('HeapProfiler.collectGarbage');
      return call('Runtime.getHeapUsage');
    };
    await evaluate('svgCoverage.holdSnapshots(1)');
    await evaluate('svgCoverage.holdSnapshots(0)');
    const before = await heap();
    const held = await evaluate('svgCoverage.holdSnapshots(32)');
    const during = await heap();
    await evaluate('svgCoverage.holdSnapshots(0)');
    report.heap = {held, before, during, after: await heap()};
    console.log(JSON.stringify(report, null, 2));
  }
} finally {
  clearTimeout(timeLimit);
  socket?.close();
  const stopped = new Promise(resolve => browser.once('exit', resolve));
  if (browser.exitCode === null && browser.signalCode === null) {
    browser.kill();
    await Promise.race([stopped, delay(2000, undefined, {ref: false})]);
  }
  server.close();
  rmSync(profile, {recursive: true, force: true});
}
