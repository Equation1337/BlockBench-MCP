import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';

const base = resolve(import.meta.dirname, '.runtime');
const origin = 'https://blockbench.invalid';
let browser, timer;
let pending = Promise.resolve();

export async function shutdown() {
  clearTimeout(timer);
  const old = browser;
  browser = undefined;
  await old?.close();
}

// A synthetic origin gives Blockbench localStorage + WebGL without a server socket.
// A new isolated profile per operation also avoids leaking tabs, history or auto-backups.
async function run(fn, input) {
  clearTimeout(timer);
  if (!existsSync(join(base, 'dist/bundle.js'))) throw Error('Run npm run setup first.');
  if (!browser?.isConnected()) {
    const binary = process.env.BB_BROWSER;
    browser = await chromium.launch({
      ...(binary ? {executablePath: binary} : {channel: 'msedge'}),
      headless: true, chromiumSandbox: true, timeout: 15000
    });
  }
  let context, deadline;
  const errors = [];
  try {
    context = await browser.newContext({
      serviceWorkers: 'block', acceptDownloads: false, viewport: {width: 1280, height: 900}
    });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
      const name = url.pathname.slice(1);
      if (!/^[a-zA-Z0-9_./-]+$/.test(name)) return route.abort();
      const file = resolve(base, name);
      const rel = relative(base, file);
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) return route.abort();
      if (!existsSync(file)) return route.fulfill({status: 404});
      await route.fulfill({path: file, headers: {
        'Content-Security-Policy': "connect-src 'self' data: blob:; object-src 'none'; frame-src 'none'"
      }});
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/index.html', {timeout: 15000, waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => window.Blockbench?.setup_successful && !!window.Codecs?.project,
      null, {timeout: 10000});
    return await Promise.race([
      page.evaluate(fn, input),
      new Promise((_, reject) => {deadline = setTimeout(() => reject(Error('Blockbench operation timed out')), 30000);})
    ]);
  } catch (e) {
    if (errors.length) e.message += ': ' + errors.slice(0, 3).join('; ');
    throw e;
  } finally {
    clearTimeout(deadline);
    await context?.close().catch(() => {});
    timer = setTimeout(() => shutdown().catch(console.error), 60000);
    timer.unref();
  }
}

export function withBlockbench(fn, input) {
  const result = pending.then(() => run(fn, input));
  pending = result.catch(() => {});
  return result;
}
