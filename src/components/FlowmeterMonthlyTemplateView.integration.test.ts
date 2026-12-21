import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import test from 'node:test';

const chromiumPath = process.env.CHROMIUM_BIN || 'chromium';
const chromiumAvailable = spawnSync(chromiumPath, ['--version'], { stdio: 'ignore' }).status === 0;

type CdpResponse = { id?: number; result?: unknown; error?: { message: string } };

class CdpClient {
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (value: CdpResponse) => void; reject: (error: Error) => void }>();

  constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as CdpResponse;
      if (!message.id) return;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message);
    });
  }

  async command(method: string, params: Record<string, unknown> = {}): Promise<CdpResponse> {
    const id = this.nextId++;
    const response = new Promise<CdpResponse>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`CDP command timed out: ${method}`));
      }, 15_000).unref();
    });
    this.socket.send(JSON.stringify({ id, method, params }));
    return response;
  }

  async evaluate<T>(expression: string): Promise<T> {
    const response = await this.command('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    const result = (response.result as { result?: { value?: T; exceptionDetails?: { text?: string } } }).result;
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Browser evaluation failed');
    return result?.value as T;
  }
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForHttp(url: string, child: ChildProcess, timeoutMs = 30_000): Promise<Response> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`Browser/server exited early (${child.exitCode}): ${(child as ChildProcess & { diagnostic?: string }).diagnostic || ''}`);
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch { /* wait for service */ }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function setInput(client: CdpClient, testId: string, value: string): Promise<void> {
  await client.evaluate(`(() => {
    const el = document.querySelector('[data-testid="${testId}"]');
    if (!el) throw new Error('Missing input ${testId}');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function uploadLocalPhoto(client: CdpClient): Promise<void> {
  await client.evaluate(`(() => {
    const input = document.querySelector('input[aria-label="صورة القراءة"]');
    if (!input) throw new Error('Missing photo input');
    const canvas = document.createElement('canvas');
    canvas.width = 12; canvas.height = 12;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is unavailable');
    context.fillStyle = '#fff'; context.fillRect(0, 0, 12, 12);
    context.fillStyle = '#000'; context.font = '8px sans-serif'; context.fillText('8', 2, 10);
    canvas.toBlob((blob) => {
      if (!blob) throw new Error('Could not generate local test PNG');
      const file = new File([blob], 'local-test-meter.png', { type: 'image/png' });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, 'image/png');
  })()`);
}

async function pickRegion(client: CdpClient, region: string): Promise<void> {
  await client.evaluate(`(() => {
    const input = document.querySelector('[data-testid="flowmeter-form-region"]');
    if (!input) throw new Error('Missing region field');
    input.focus();
    input.click();
  })()`);
  const optionExpression = `(() => {
    const option = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent.trim() === ${JSON.stringify(region)});
    if (!option) throw new Error('Missing region option: ' + ${JSON.stringify(region)});
    option.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
    return document.querySelector('[data-testid="flowmeter-form-region"]').value;
  })()`;
  await client.evaluate(optionExpression);
  await waitFor(client, `document.querySelector('[data-testid="flowmeter-form-region"]').value`, region);
}

async function waitFor<T>(client: CdpClient, expression: string, expected: T, timeoutMs = 8_000): Promise<T> {
  const started = Date.now();
  let actual: T;
  do {
    actual = await client.evaluate<T>(expression);
    if (actual === expected) return actual;
    await new Promise((resolve) => setTimeout(resolve, 80));
  } while (Date.now() - started < timeoutMs);
  assert.equal(actual!, expected);
  return actual!;
}

async function stopProcess(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise<void>((resolve) => child.once('exit', () => resolve())),
    new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
  ]);
  if (child.exitCode === null) {
    child.kill('SIGKILL');
    await new Promise<void>((resolve) => child.once('exit', () => resolve()));
  }
}

test('FlowmeterMonthlyTemplateView: meter rollover, edits, ambiguous photo choices, local OCR, and stale-read protection',
  { skip: !chromiumAvailable && `Chromium is unavailable (${chromiumPath})`, timeout: 120_000 },
  async () => {
    const vitePort = await freePort();
    const cdpPort = await freePort();
    const profileDir = await mkdtemp(path.join(tmpdir(), 'flowmeter-monthly-chromium-'));
    let vite: ChildProcess | undefined;
    let browser: ChildProcess | undefined;
    let socket: WebSocket | undefined;
    try {
      vite = spawn(process.execPath, [
        path.resolve('node_modules/vite/bin/vite.js'),
        '--host', '127.0.0.1', '--port', String(vitePort), '--strictPort', '--bypass-lock',
      ], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
      let viteDiagnostic = '';
      vite.stdout?.on('data', (chunk: Buffer) => {
        viteDiagnostic += chunk.toString();
        (vite as ChildProcess & { diagnostic?: string }).diagnostic = viteDiagnostic;
      });
      vite.stderr?.on('data', (chunk: Buffer) => {
        viteDiagnostic += chunk.toString();
        (vite as ChildProcess & { diagnostic?: string }).diagnostic = viteDiagnostic;
      });
      (vite as ChildProcess & { diagnostic?: string }).diagnostic = viteDiagnostic;
      await waitForHttp(`http://127.0.0.1:${vitePort}/`, vite);

      browser = spawn(chromiumPath, [
        '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
        '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${cdpPort}`, 'about:blank',
      ], { stdio: 'ignore' });
      await waitForHttp(`http://127.0.0.1:${cdpPort}/json/version`, browser);
      const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' });
      assert.ok(targetResponse.ok, `Chromium target creation failed: ${targetResponse.status}`);
      const target = await targetResponse.json() as { webSocketDebuggerUrl: string };
      socket = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise<void>((resolve, reject) => {
        socket!.addEventListener('open', () => resolve(), { once: true });
        socket!.addEventListener('error', () => reject(new Error('Could not connect to Chromium DevTools')), { once: true });
      });
      const client = new CdpClient(socket);
      let cloudOcrConsentDeclined = false;
      await client.command('Page.enable');
      await client.command('Runtime.enable');
      const mockOcrModule = `window.__flowmeterOcrPending ||= [];
export async function readFlowmeterPhoto() {
  return await new Promise((resolve) => window.__flowmeterOcrPending.push(resolve));
}`;
      socket.addEventListener('message', (event) => {
        const message = JSON.parse(String(event.data)) as {
          method?: string;
          params?: { requestId?: string; request?: { url?: string } };
        };
        if (message.method === 'Page.javascriptDialogOpening') {
          cloudOcrConsentDeclined = true;
          void client.command('Page.handleJavaScriptDialog', { accept: false });
          return;
        }
        if (message.method !== 'Fetch.requestPaused' || !message.params?.requestId) return;
        const requestId = message.params.requestId;
        const url = message.params.request?.url || '';
        if (url.includes('flowmeterOcr')) {
          void client.command('Fetch.fulfillRequest', {
            requestId,
            responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'application/javascript' }],
            body: Buffer.from(mockOcrModule).toString('base64'),
          });
        } else if (url.startsWith(`http://127.0.0.1:${vitePort}/`)) {
          void client.command('Fetch.continueRequest', { requestId });
        } else {
          // Do not permit photo bytes or any other browser request to leave the local test.
          void client.command('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        }
      });
      await client.command('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      await client.command('Page.navigate', {
        url: `http://127.0.0.1:${vitePort}/src/components/flowmeterMonthlyTemplateView.integration.html`,
      });
      await waitFor(client, `Boolean(document.querySelector('[data-testid="flowmeter-reading-form"]'))`, true);
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-readings-list"]')?.textContent.includes('الغزالة FS')`, true);
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-monthly-view"]').dir`), 'rtl');
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-monthly-view"]').lang`), 'ar');
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-language-toggle"]').click()`);
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-monthly-view"]').dir`, 'ltr');
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-monthly-view"]').lang`), 'en');
      assert.equal(await client.evaluate<string>(`[...document.querySelectorAll('[data-testid="flowmeter-monthly-view"] label')].find((el) => el.textContent.trim() === 'Month')?.textContent.trim() || ''`), 'Month');
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-language-toggle"]').click()`);
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-monthly-view"]').dir`, 'rtl');
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-monthly-view"]').lang`), 'ar');

      const dayValues = await client.evaluate<{ today: string; yesterday: string }>(`(() => {
        const date = new Date();
        const today = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
        const fmt = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
        return { today: fmt(today), yesterday: fmt(yesterday) };
      })()`);
      await setInput(client, 'flowmeter-form-date', dayValues.today);

      // The previous calendar day wins even when its record was edited earlier than the older day's entry.
      await pickRegion(client, 'ارينبه المنخفضة');
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-form-before"]').value`, '500');
      assert.match(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-auto-before-hint"]').textContent`), /2026|\d{4}/);

      // Explicit manual input is retained when the operator changes the selected place.
      await setInput(client, 'flowmeter-form-before', '515');
      await pickRegion(client, 'العوشزيه المنخفضة');
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-form-before"]').value`, '515');

      // A newly selected shared-meter place with no earlier reading must not inherit the old automatic value.
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-form-clear-btn"]').click()`);
      await pickRegion(client, 'ارينبه المنخفضة');
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-form-before"]').value`, '500');
      await pickRegion(client, 'الهويدى المرتفعة');
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-form-before"]').value`, '');
      assert.equal(await client.evaluate<boolean>(`Boolean(document.querySelector('[data-testid="flowmeter-auto-before-hint"]'))`), false);

      // Open an existing row, change it, and save: update the open record rather than create a duplicate.
      const editId = `flowmeter-reading-edit-الغزالة FS-${dayValues.yesterday}`;
      await client.evaluate(`(() => {
        const button = document.querySelector('[data-testid=' + JSON.stringify(${JSON.stringify(editId)}) + ']');
        if (!button) throw new Error('Saved reading edit button not found');
        button.click();
      })()`);
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-form-before"]').value`, '100');
      await setInput(client, 'flowmeter-form-before', '110');
      await setInput(client, 'flowmeter-form-after', '215');
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-form-save-btn"]').click()`);
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-reading-edit-الغزالة FS-${dayValues.yesterday}"]')?.closest('tr')?.textContent.includes('215')`, true);
      const finalRows = await client.evaluate<number>(`document.querySelectorAll('[data-testid="flowmeter-reading-edit-الغزالة FS-${dayValues.yesterday}"]').length`);
      assert.equal(finalRows, 1, 'editing and saving leaves exactly one row for that place/day');
      const cells = await client.evaluate<string[]>(`[...document.querySelector('[data-testid="flowmeter-reading-edit-الغزالة FS-${dayValues.yesterday}"]').closest('tr').querySelectorAll('td')].map((td) => td.textContent.trim())`);
      assert.ok(cells.includes('110'));
      assert.ok(cells.includes('215'));
      assert.ok(cells.includes('105'));

      // Ambiguous values are displayed as unconfirmed choices and never auto-fill.
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-form-clear-btn"]').click()`);
      await uploadLocalPhoto(client);
      await waitFor(client, `window.__flowmeterOcrPending?.length`, 1);
      assert.equal(cloudOcrConsentDeclined, true, 'cloud OCR consent is explicitly declined during the local-only test');
      await client.evaluate(`window.__flowmeterOcrPending[0]({ value: null, candidates: [123, 128] })`);
      await waitFor(client, `Boolean(document.querySelector('[data-testid="flowmeter-photo-candidates"]'))`, true);
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-form-after"]').value`), '');
      assert.match(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-photo-candidates"]').textContent`), /غير مؤكدة/);
      assert.equal(await client.evaluate<boolean>(`Boolean(document.querySelector('[data-testid="flowmeter-photo-manual-btn"]'))`), true);
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-photo-candidate-128"]').click()`);
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-form-after"]').value`, '128');
      assert.equal(await client.evaluate<boolean>(`Boolean(document.querySelector('[data-testid="flowmeter-photo-selected"]'))`), true);

      // A delayed confident result cannot overwrite an operator's manual after-reading.
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-form-clear-btn"]').click()`);
      await uploadLocalPhoto(client);
      await waitFor(client, `window.__flowmeterOcrPending?.length`, 2);
      await setInput(client, 'flowmeter-form-after', '777');
      await client.evaluate(`window.__flowmeterOcrPending[1]({ value: 444, candidates: [444] })`);
      await waitFor(client, `!document.querySelector('[data-testid="flowmeter-photo-reading"]') && document.querySelector('[data-testid="flowmeter-form-after"]').value === '777'`, true);
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-form-after"]').value`), '777');

      // Replacing an image invalidates the previous read; only the new image's alternatives remain.
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-form-clear-btn"]').click()`);
      await uploadLocalPhoto(client);
      await waitFor(client, `window.__flowmeterOcrPending?.length`, 3);
      await uploadLocalPhoto(client);
      await waitFor(client, `window.__flowmeterOcrPending?.length`, 4);
      await client.evaluate(`window.__flowmeterOcrPending[2]({ value: 999, candidates: [999] })`);
      await client.evaluate(`window.__flowmeterOcrPending[3]({ value: null, candidates: [211, 212] })`);
      await waitFor(client, `Boolean(document.querySelector('[data-testid="flowmeter-photo-candidate-211"]'))`, true);
      assert.equal(await client.evaluate<boolean>(`Boolean(document.querySelector('[data-testid="flowmeter-photo-candidate-999"]'))`), false);
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-form-after"]').value`), '');

      // Removing the active photo, clearing the form, or opening another record cancels its pending result.
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-form-photo-remove"]').click()`);
      await client.evaluate(`window.__flowmeterOcrPending[3]({ value: 555, candidates: [555] })`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-form-after"]').value`), '');
      assert.equal(await client.evaluate<boolean>(`Boolean(document.querySelector('[data-testid="flowmeter-photo-candidates"]'))`), false);

      await uploadLocalPhoto(client);
      await waitFor(client, `window.__flowmeterOcrPending?.length`, 5);
      await client.evaluate(`document.querySelector('[data-testid="flowmeter-form-clear-btn"]').click()`);
      await client.evaluate(`window.__flowmeterOcrPending[4]({ value: 666, candidates: [666] })`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-form-after"]').value`), '');

      await uploadLocalPhoto(client);
      await waitFor(client, `window.__flowmeterOcrPending?.length`, 6);
      await client.evaluate(`(() => {
        const button = document.querySelector('[data-testid=' + JSON.stringify(${JSON.stringify(editId)}) + ']');
        if (!button) throw new Error('Saved reading edit button not found for stale-read test');
        button.click();
      })()`);
      await waitFor(client, `document.querySelector('[data-testid="flowmeter-form-after"]').value`, '215');
      await client.evaluate(`window.__flowmeterOcrPending[5]({ value: 888, candidates: [888] })`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await client.evaluate<string>(`document.querySelector('[data-testid="flowmeter-form-after"]').value`), '215');
      assert.equal(await client.evaluate<boolean>(`Boolean(document.querySelector('[data-testid="flowmeter-photo-candidates"]'))`), false);
    } finally {
      socket?.close();
      await stopProcess(browser);
      await stopProcess(vite);
      await rm(profileDir, { recursive: true, force: true });
    }
  }
);
