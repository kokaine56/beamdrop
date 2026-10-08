/**
 * Diagnostic: send files between two paired pages and dump timeline states
 * + console output to find where transfers stall.
 * Usage:
 *   node scripts/_diag.mjs [--size=16]              single file
 *   node scripts/_diag.mjs --small=1000             N small files
 *   node scripts/_diag.mjs --gb=1                   N×1 GB file
 *   node scripts/_diag.mjs --trace=6                N small files, per-state timing
 */
import puppeteer from 'puppeteer';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.BENCH_BASE || 'http://localhost:5173';

const argv = process.argv.slice(2);
const num = (name, def) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : def;
};
const SIZE_MB = num('size', 16);
const SMALL = argv.find((a) => a.startsWith('--small=')) ? num('small', 1000) : 0;
const GB = argv.find((a) => a.startsWith('--gb=')) ? num('gb', 1) : 0;
const TRACE = argv.find((a) => a.startsWith('--trace=')) ? num('trace', 6) : 0;
const WATCH_MS = SMALL ? 300000 : GB ? 600000 : 60000;

const logs = { host: [], guest: [] };
const errors = [];

async function newPage(browser, tag) {
  const p = await browser.newPage();
  p.setDefaultTimeout(60000);
  p.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  p.on('console', (m) => {
    const line = `[${m.type()}] ${m.text()}`;
    logs[tag].push(line);
    if (logs[tag].length > 400) logs[tag].shift();
    if (m.type() === 'error') console.log(`  console ${tag} ${line}`);
  });
  return p;
}

const timeline = (p) =>
  p.evaluate(() => {
    const entries = window.__timelineStore
      .getState()
      .entries.filter((e) => e.type === 'file_transfer');
    const counts = {};
    for (const e of entries) counts[e.state] = (counts[e.state] || 0) + 1;
    const bad = entries
      .filter((e) => ['failed', 'cancelled'].includes(e.state))
      .slice(0, 5)
      .map((e) => ({ n: e.fileName, s: e.state, err: e.error }));
    const sample = entries.slice(-3).map((e) => ({ n: e.fileName, s: e.state, p: Number((e.progress ?? 0).toFixed(3)) }));
    return { total: entries.length, counts, bad, sample };
  });

const diagState = (p) =>
  p.evaluate(() => {
    const s = window.__appStore.getState();
    return {
      conn: s.isConnected,
      err: s.error,
      opfs: !!(navigator.storage && navigator.storage.getDirectory),
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
    };
  });

function print(name, t) {
  console.log(`${name}: total=${t.total} counts=${JSON.stringify(t.counts)}${t.bad.length ? ' bad=' + JSON.stringify(t.bad) : ''} last=${JSON.stringify(t.sample)}`);
}

async function main() {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
    protocolTimeout: 700000,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const hostPage = await newPage(browser, 'host');
    const guestPage = await newPage(browser, 'guest');

    await hostPage.goto(`${BASE}/?debug=1`, { waitUntil: 'domcontentloaded' });
    await hostPage.waitForFunction(() => !!window.__session);
    await hostPage.evaluate(() => window.__session.startAsHost());
    await hostPage.waitForFunction(() => !!window.__appStore.getState().qrUrl, { timeout: 30000 });
    const qrUrl = await hostPage.evaluate(() => window.__appStore.getState().qrUrl);
    const [qrBase, qrHash] = qrUrl.replace(/http:\/\/[^/]+/, BASE).split('#');
    const joinUrl = `${qrBase}?debug=1${qrHash ? '#' + qrHash : ''}`;

    await guestPage.goto(joinUrl, { waitUntil: 'domcontentloaded' });
    await guestPage.waitForFunction(() => !!window.__session);
    await hostPage.waitForFunction(() => window.__appStore.getState().sessionState === 'claimed', { timeout: 30000 });
    await hostPage.evaluate(() => window.__session.approveGuest());
    for (let i = 0; i < 45; i++) {
      const h = await diagState(hostPage);
      const g = await diagState(guestPage);
      if (h.conn && g.conn) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    await new Promise((r) => setTimeout(r, 1500));

    if (TRACE) {
      console.log(`tracing ${TRACE} small files at 50ms resolution...`);
      await hostPage.evaluate(async (n) => {
        const files = [];
        for (let i = 0; i < n; i++) {
          const buf = new Uint8Array(2048 + (i % 512));
          for (let j = 0; j < buf.length; j++) buf[j] = (i + j) & 0xff;
          files.push(new File([buf], `trace-${String(i).padStart(4, '0')}.bin`));
        }
        await window.__transferEngine.sendFiles(files);
      }, TRACE).catch((e) => errors.push(`sendFiles threw: ${e.message}`));

      const snaps = [];
      const t0 = Date.now();
      while (Date.now() - t0 < 60000) {
        const t = Date.now() - t0;
        const snap = await hostPage.evaluate(() => {
          const f = (dir) =>
            window.__timelineStore
              .getState()
              .entries.filter((e) => e.type === 'file_transfer' && e.direction === dir)
              .map((e) => `${e.fileName}:${e.state}`);
          return { h: f('sent'), g: f('received') };
        });
        snaps.push({ t, ...snap });
        const hDone = snap.h.filter((s) => s.endsWith(':completed')).length >= TRACE;
        const gDone = snap.g.filter((s) => s.endsWith(':completed')).length >= TRACE;
        if (hDone && gDone) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      // Derive per-file state residence times
      for (const dir of ['h', 'g']) {
        const first = {};
        const last = {};
        for (const s of snaps) {
          for (const item of s[dir]) {
            const idx = item.lastIndexOf(':');
            const name = item.slice(0, idx);
            const st = item.slice(idx + 1);
            if (!first[name]) first[name] = {};
            if (!(st in first[name])) first[name][st] = s.t;
            last[name] = last[name] || {};
            last[name][st] = s.t;
          }
        }
        console.log(dir === 'h' ? '--- sender states (ms)' : '--- receiver states (ms)');
        for (const [name, states] of Object.entries(first)) {
          const order = ['offered', 'accepted', 'transferring', 'verifying', 'completed'];
          const parts = order
            .filter((st) => st in states)
            .map((st, i, arr) => {
              const start = states[st];
              const nextSt = arr[i + 1];
              const end = nextSt ? states[nextSt] : (last[name][st] ?? start);
              return `${st}=${end - start}`;
            });
          console.log(`  ${name}: ${parts.join(' ')}`);
        }
      }
      return;
    }

    if (SMALL) {
      console.log(`sending ${SMALL} small files...`);
      await hostPage.evaluate(async (n) => {
        const files = [];
        for (let i = 0; i < n; i++) {
          const buf = new Uint8Array(2048 + (i % 512));
          for (let j = 0; j < buf.length; j++) buf[j] = (i + j) & 0xff;
          files.push(new File([buf], `diag-small-${String(i).padStart(4, '0')}.bin`));
        }
        await window.__transferEngine.sendFiles(files);
      }, SMALL).catch((e) => errors.push(`sendFiles threw: ${e.message}`));
    } else if (GB) {
      console.log(`sending ${GB} GB file...`);
      await hostPage.evaluate(async (gbs) => {
        const PART = 8 * 1024 * 1024;
        const part = new Uint8Array(PART);
        for (let i = 0; i < PART; i += 4) part[i] = (i * 13) & 0xff;
        const parts = [];
        for (let r = 0; r < (gbs * 1024) / 8; r++) parts.push(part.slice());
        await window.__transferEngine.sendFile(new File(parts, 'diag-1gb.bin'), undefined, { skipDownload: true });
      }, GB).catch((e) => errors.push(`sendFile threw: ${e.message}`));
    } else {
      console.log(`sending ${SIZE_MB} MB file...`);
      await hostPage.evaluate(async (sz) => {
        const buf = new Uint8Array(sz);
        for (let i = 0; i < sz; i += 4096) buf[i] = i & 0xff;
        await window.__transferEngine.sendFile(new File([buf], 'diag.bin'), undefined, { skipDownload: true });
      }, SIZE_MB * 1024 * 1024).catch((e) => errors.push(`sendFile threw: ${e.message}`));
    }

    const expect = SMALL || 1;
    const t0 = Date.now();
    let allDone = false;
    while (Date.now() - t0 < WATCH_MS) {
      const h = await timeline(hostPage).catch((e) => ({ err: e.message }));
      const g = await timeline(guestPage).catch((e) => ({ err: e.message }));
      if (h.err || g.err) {
        console.log(`timeline error: host=${h.err} guest=${g.err}`);
        break;
      }
      const el = ((Date.now() - t0) / 1000).toFixed(0);
      console.log(`--- t=${el}s`);
      print('  host  ', h);
      print('  guest ', g);
      const hDone = (h.counts.completed || 0) >= expect && !(h.counts.transferring || h.counts.offered || h.counts.verifying);
      const gDone = (g.counts.completed || 0) >= expect && !(g.counts.transferring || g.counts.accepted || g.counts.offered);
      if (hDone && gDone) {
        allDone = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
    console.log(allDone ? 'RESULT: all finished' : 'RESULT: TIMED OUT (stalled)');
    console.log('host diag:', JSON.stringify(await hostPage.evaluate(() => ({})) && await diagState(hostPage)));
    console.log('guest diag:', JSON.stringify(await diagState(guestPage)));
    if (errors.length) console.log('errors:\n' + errors.join('\n'));
    const tail = (arr) => arr.slice(-30).join('\n');
    console.log('--- host console tail ---\n' + tail(logs.host));
    console.log('--- guest console tail ---\n' + tail(logs.guest));
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error('diag failed:', e);
  process.exit(1);
});
