import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const base = option('--base-url', 'http://127.0.0.1:18080');
const reportPath = option('--report', resolve(here, 'browser-results.json'));
const screenshotDir = option('--screenshots', null);
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const tests = [];
const pageErrors = [];
let server;
let browser;
let originalSchema;
let serverLog = '';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function api(path, method = 'GET', body) {
  const response = await fetch(base + '/api' + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}
async function eventually(check, message, timeout = 7000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { await check(); return; } catch (error) { last = error; }
    await pause(60);
  }
  throw new Error(message + ': ' + last?.message);
}
async function state(page, id) {
  await eventually(async () => assert.equal(await page.getByTestId('current-state').getAttribute('aria-label'), `Текущее состояние: ${id}`), `Expected state ${id}`);
}
const idOf = page => page.evaluate(() => sessionStorage.getItem('state-machine.instance-id'));
async function send(page, event) {
  await page.getByLabel('Событие', { exact: true }).fill(event);
  const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/events'));
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  return (await response).json();
}
async function publish(page, source) {
  await page.getByLabel('Текст схемы').fill(source);
  const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/schema'));
  await page.getByRole('button', { name: 'Опубликовать схему', exact: true }).click();
  const result = await response;
  return { status: result.status(), data: await result.json() };
}
async function test(name, run) {
  const started = Date.now();
  try { await run(); tests.push({ name, status: 'passed', durationMs: Date.now() - started }); console.log('PASS', name); }
  catch (error) { tests.push({ name, status: 'failed', message: error.message }); console.error('FAIL', name, error.message); throw error; }
}
function watch(page) { page.on('pageerror', error => pageErrors.push(error.message)); }

try {
  if (args.includes('--start-server')) {
    const port = new URL(base).port || '80';
    server = spawn(process.env.STATE_MACHINE_BIN || resolve(root, 'bin/state-machine'), [], {
      cwd: root,
      env: { ...process.env, LISTEN_ADDR: `127.0.0.1:${port}`, PORT: port, FRONTEND_DIR: resolve(root, 'web/dist') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.on('error', error => { serverLog += error.message; });
    server.stderr.on('data', chunk => { serverLog += chunk.toString(); });
  }
  await eventually(async () => assert.equal((await api('/health')).status, 200), 'Server did not start', 15000);
  originalSchema = (await api('/schema')).data;
  const launch = { headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] };
  if (process.env.CHROMIUM_EXECUTABLE) launch.executablePath = process.env.CHROMIUM_EXECUTABLE;
  if (process.env.CHROMIUM_PACKAGE_PATH) {
    const binary = (await import(pathToFileURL(process.env.CHROMIUM_PACKAGE_PATH).href)).default;
    launch.executablePath = await binary.executablePath();
    launch.args = binary.args;
  }
  browser = await chromium.launch(launch);
  const aContext = await browser.newContext({ viewport: { width: 1440, height: 1080 }, locale: 'ru-RU' });
  const bContext = await browser.newContext({ viewport: { width: 1440, height: 1080 }, locale: 'ru-RU' });
  const a = await aContext.newPage();
  const b = await bContext.newPage();
  watch(a); watch(b);
  let creates = 0;
  a.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/instances')) creates++; });
  let aId;
  let bId;
  const complex = (await readFile(resolve(root, 'examples/three-states.txt'), 'utf8')).trim();

  await test('Initial page, built-in editor text, one process per client, complete state table', async () => {
    await Promise.all([a.goto(base), b.goto(base)]);
    await state(a, '1'); await state(b, '1');
    assert.equal(await a.title(), 'State Machine');
    assert.equal(await a.getByRole('heading', { level: 1 }).innerText(), 'State Machine');
    assert.equal(await a.getByLabel('Текст схемы').isVisible(), false);
    await eventually(async () => assert.equal(await a.getByLabel('Текст схемы').inputValue(), originalSchema.source), 'Editor initialization');
    aId = await idOf(a); bId = await idOf(b);
    assert.ok(aId && bId && aId !== bId);
    assert.equal(creates, 1);
    assert.equal(await a.locator('.state-table tbody tr').count(), 3);
    assert.equal(await a.locator('.current-state-row .state-id').first().innerText(), '1');
    if (screenshotDir) { await mkdir(screenshotDir, { recursive: true }); await a.screenshot({ path: resolve(screenshotDir, 'desktop.png'), fullPage: true }); }
  });
  await test('Legal transition, successful self-loop, client isolation and Illegal', async () => {
    assert.equal((await send(a, 'login')).status, 'ok'); await state(a, '2'); await state(b, '1');
    assert.equal((await send(a, 'show')).instance.revision, 2); await state(a, '2');
    const result = await send(a, 'does-not-exist');
    assert.equal(result.status, 'Illegal'); assert.equal(result.instance.revision, 2);
    await a.getByText('Illegal', { exact: true }).waitFor(); await state(a, '2');
    assert.equal((await api(`/instances/${bId}`)).data.revision, 0);
  });
  await test('Browser refresh preserves instance, state and revision', async () => {
    await a.reload(); await state(a, '2');
    assert.equal(await idOf(a), aId); assert.equal(creates, 1);
    assert.equal((await api(`/instances/${aId}`)).data.revision, 2);
  });
  await test('TXT loads into editor without publishing; publishing pins existing clients', async () => {
    const before = (await api('/schema')).data.version;
    await a.locator('summary').filter({ hasText: 'Редактор схемы' }).click();
    await a.getByLabel('Загрузить TXT-файл').setInputFiles(resolve(root, 'examples/three-states.txt'));
    await eventually(async () => assert.equal((await a.getByLabel('Текст схемы').inputValue()).trim(), complex), 'TXT loaded');
    assert.equal((await api('/schema')).data.version, before);
    const result = await publish(a, complex); assert.equal(result.status, 200);
    await state(a, '2');
    assert.equal(await a.locator('.state-table tbody tr').count(), 3);
    assert.equal((await api(`/instances/${aId}`)).data.schemaVersion, before);
    assert.equal((await api(`/instances/${bId}`)).data.schemaVersion, before);
  });
  await test('Three processes in one tab run independently, resume, restart and close', async () => {
    await b.bringToFront();
    const add = b.getByRole('button', { name: 'Добавить процесс' });
    const processView = number => b.getByRole('region', { name: `Процесс ${number}`, exact: true });
    const extraIds = [];
    for (const number of [2, 3]) {
      const created = b.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/instances'));
      await add.click();
      extraIds.push((await (await created).json()).id);
      await state(processView(number), '1');
    }
    assert.equal(new Set([bId, ...extraIds]).size, 3);
    await eventually(async () => {
      assert.equal(await b.locator('.schema-version').innerText(), `v${originalSchema.version + 1}`);
    }, 'Editor adopts the newer published version used by the added processes');
    // Hold one real request while the second process completes its transition.
    const firstEvent = base + `/api/instances/${bId}/events`;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await b.route(firstEvent, async route => { await gate; await route.continue(); }, { times: 1 });
    try {
      const pending = b.waitForRequest(firstEvent);
      await processView(1).getByRole('button', { name: 'login', exact: true }).click();
      await pending;
      await processView(2).getByRole('button', { name: 'login', exact: true }).click();
      await state(processView(2), '3');
    } finally {
      release();
    }
    await state(processView(1), '2');
    await state(processView(3), '1');
    if (screenshotDir) await b.screenshot({ path: resolve(screenshotDir, 'processes.png'), fullPage: true });
    await b.reload();
    for (const [number, expected] of [[1, '2'], [2, '3'], [3, '1']]) {
      await state(processView(number), expected);
    }
    const restart = b.waitForResponse(r => r.url().endsWith(`/instances/${extraIds[0]}/restart`));
    await processView(2).getByRole('button', { name: 'Перезагрузить' }).click();
    const replacement = await (await restart).json();
    await state(processView(2), '1');
    await processView(2).getByRole('button', { name: 'Завершить процесс' }).click();
    await processView(2).waitFor({ state: 'detached' });
    assert.equal((await api(`/instances/${replacement.id}`)).status, 404);
    await b.reload();
    await state(processView(1), '2');
    await state(processView(3), '1');
    assert.equal(await processView(2).count(), 0);
    assert.equal((await api(`/instances/${extraIds[1]}`)).data.revision, 0);
    await a.bringToFront();
  });
  await test('New client gets latest schema; manual restart replaces only its own process', async () => {
    const context = await browser.newContext(); const c = await context.newPage(); watch(c);
    await c.goto(base); await state(c, '1');
    assert.equal(await c.locator('.state-table tbody tr').count(), 6);
    const response = a.waitForResponse(r => r.url().endsWith('/restart') && r.request().method() === 'POST');
    await a.getByRole('button', { name: 'Перезагрузить', exact: true }).click(); await response;
    await state(a, '1');
    const oldId = aId; aId = await idOf(a); assert.notEqual(aId, oldId);
    assert.equal((await api(`/instances/${oldId}/events`, 'POST', { event: 'logout' })).status, 410);
    assert.equal((await api(`/instances/${bId}`)).data.schemaVersion, originalSchema.version);
    assert.equal(await a.locator('.state-table tbody tr').count(), 6);
    await send(a, 'login'); await state(a, '3');
    await context.close();
  });
  await test('Invalid schema reports line and keeps both server version and draft', async () => {
    const before = (await api('/schema')).data.version;
    const bad = '1:login:2\n1:login:3';
    const result = await publish(a, bad); assert.equal(result.status, 400);
    await a.locator('.schema-feedback [role=alert]').waitFor();
    const message = await a.locator('.schema-feedback [role=alert]').innerText();
    assert.match(message, /Строка 2:/); assert.doesNotMatch(message, /Строка 2: Строка 2:/);
    assert.equal(await a.getByLabel('Текст схемы').inputValue(), bad);
    assert.equal((await api('/schema')).data.version, before); await state(a, '3');
  });
  await test('External publication never overwrites an unsaved editor draft', async () => {
    const draft = '1:my-draft:1'; await a.getByLabel('Текст схемы').fill(draft);
    const next = await api('/schema', 'POST', { source: '1:external:1' }); assert.equal(next.status, 200);
    await a.evaluate(() => window.dispatchEvent(new Event('focus')));
    await a.getByRole('button', { name: 'Загрузить актуальный текст', exact: true }).waitFor();
    assert.equal(await a.getByLabel('Текст схемы').inputValue(), draft);
    await a.getByRole('button', { name: 'Загрузить актуальный текст', exact: true }).click();
    assert.equal(await a.getByLabel('Текст схемы').inputValue(), '1:external:1'); await state(a, '3');
  });
  await test('Network failure preserves process and allows retry without automatic event replay', async () => {
    const before = (await api(`/instances/${aId}`)).data.revision;
    await aContext.setOffline(true);
    await a.getByLabel('Событие', { exact: true }).fill('show');
    await a.getByRole('button', { name: 'Отправить', exact: true }).click();
    await a.getByText(/Сервер недоступен/).first().waitFor();
    await aContext.setOffline(false); await state(a, '3');
    assert.equal((await api(`/instances/${aId}`)).data.revision, before);
    assert.equal((await send(a, 'show')).instance.revision, before + 1);
  });
  await test('Expired server process recovers on refresh and starts from state 1', async () => {
    assert.equal((await api(`/instances/${aId}`, 'DELETE')).status, 204);
    await a.reload(); await state(a, '1');
    assert.notEqual(await idOf(a), aId);
    await a.getByText('Предыдущий процесс завершён. Создан новый, с состояния 1.').waitFor();
  });
  await test('Mobile layout, keyboard controls and reduced-motion default', async () => {
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'ru-RU' });
    const mobile = await mobileContext.newPage(); watch(mobile);
    await mobile.goto(base); await state(mobile, '1');
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await mobile.getByRole('button', { name: 'Включить фон', exact: true }).waitFor();
    await mobile.getByRole('button', { name: 'Включить фон', exact: true }).click();
    await mobile.waitForFunction(() => {
      const canvas = document.querySelector('.matrix-background');
      return canvas.getContext('2d').getImageData(0, 0, 1, 1).data[3] > 0;
    });
    await mobile.getByRole('button', { name: 'Добавить процесс' }).click();
    const second = mobile.getByRole('region', { name: 'Процесс 2', exact: true });
    await state(second, '1');
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (screenshotDir) await mobile.screenshot({ path: resolve(screenshotDir, 'mobile.png'), fullPage: true });
    await mobile.getByRole('button', { name: 'Остановить фон', exact: true }).click();
    await second.getByLabel('Событие', { exact: true }).fill('invalid');
    await second.getByLabel('Событие', { exact: true }).press('Enter');
    await second.getByText('Illegal', { exact: true }).waitFor();
    await mobileContext.close();
  });
  await test('No uncaught JavaScript errors', async () => assert.deepEqual(pageErrors, []));
} catch (error) {
  console.error(error.stack || error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (originalSchema) await api('/schema', 'POST', { source: originalSchema.source }).catch(() => {});
  if (server) { server.kill('SIGTERM'); await Promise.race([new Promise(resolve => server.once('exit', resolve)), pause(3000)]); }
  const report = { timestamp: new Date().toISOString(), baseURL: base, browser: 'Chromium', passed: tests.filter(t => t.status === 'passed').length, failed: tests.filter(t => t.status === 'failed').length, tests, pageErrors, ...(process.exitCode ? { serverLog } : {}) };
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, report: reportPath }));
}
