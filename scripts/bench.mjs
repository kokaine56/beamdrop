/**
 * BeamDrop automated benchmark harness (Step 1 — bottleneck finder).
 *
 * Runs two Chrome pages (host + guest) on this machine, pairs them over the
 * real signaling flow, then runs:
 *   perf    — link speed test + full pipeline test (both directions)
 *   sweep   — link test across chunk sizes (transport tuning, 2C.2)
 *   verify  — correctness suite (text latency, cancel, small files, heap, hash)
 *
 * Usage:
 *   node scripts/bench.mjs perf --size=64 --label=baseline
 *   node scripts/bench.mjs sweep --size=64 --chunks=16,32,64,128,256 --label=chunks
 *   node scripts/bench.mjs verify --label=baseline
 *   node scripts/bench.mjs perf --size=256 --no-spawn   (servers already running)
 *
 * Results are written to docs/bench/<label>-<cmd>.json and printed as a table.
 */

import puppeteer from 'puppeteer';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT_DIR = join(ROOT, 'docs', 'bench');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const BASE = process.env.BENCH_BASE || 'http://localhost:5173';

// ─── args ───────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const CMD = argv.find((a) => !a.startsWith('--')) || 'perf';
const flag = (name, def) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : def;
};
const has = (name) => argv.includes(`--${name}`);
const SIZE_MB = Number(flag('size', '64'));
const LABEL = flag('label', 'run');
const ONLY = flag('only', 'all'); // perf: all | link | pipeline
const SET = flag('set', ''); // perf: comma-separated key:json settings (A/B) applied via updateSettings
const KNOBS = flag('knobs', ''); // perf: comma-separated key:value localStorage knobs (A/B) applied directly
const CHUNKS_KIB = String(flag('chunks', '16,32,64,128,256'))
  .split(',')
  .map((n) => Number(n) * 1024);

// ─── servers ────────────────────────────────────────────────────────────────

function httpOk(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServers(ms = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const web = await httpOk(BASE);
    const sig = await httpOk('http://localhost:3001');
    if (web && sig) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

let serverProc = null;
async function ensureServers() {
  if ((await httpOk(BASE)) && (await httpOk('http://localhost:3001'))) return;
  if (has('no-spawn')) throw new Error('Servers not running and --no-spawn given');
  console.log('[bench] starting dev servers (npm run dev)...');
  serverProc = spawn('npm', ['run', 'dev'], {
    cwd: ROOT,
    shell: true,
    stdio: 'ignore',
    detached: false,
  });
  if (!(await waitForServers())) throw new Error('Dev servers did not come up on 5173/3001');
  console.log('[bench] servers up');
}

function stopServers() {
  if (serverProc) {
    try {
      serverProc.kill();
    } catch {
      /* ignore */
    }
    serverProc = null;
  }
}

// ─── browser ────────────────────────────────────────────────────────────────

async function launch() {
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(join(OUT_DIR, 'downloads'), { recursive: true });
  const executablePath = existsSync(CHROME_PATH) ? CHROME_PATH : undefined;
  return puppeteer.launch({
    headless: 'new',
    executablePath,
    protocolTimeout: 1200000,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
}

async function pair(browser, hostQuery = '?debug=1') {
  const hostPage = await browser.newPage();
  const guestPage = await browser.newPage();
  const cdps = [];
  for (const p of [hostPage, guestPage]) {
    p.setDefaultTimeout(60000);
    const cdp = await p.createCDPSession();
    cdps.push(cdp);
    try {
      await cdp.send('Performance.enable');
    } catch {
      /* optional domain */
    }
    await cdp.send('Page.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: join(OUT_DIR, 'downloads'),
    });
    p.on('pageerror', (e) => console.log('[pageerror]', e.message));
    p.on('console', (m) => {
      const t = m.text();
      const interesting =
        m.type() === 'error' ||
        m.type() === 'warning' ||
        t.includes('[RTC]') ||
        t.includes('[Session]') ||
        t.startsWith('[Transfer]') ||
        t.startsWith('[Metrics/1s]');
      if (process.env.BENCH_VERBOSE && interesting) console.log(`[${m.type()}]`, t);
    });
  }

  console.log('[bench] loading host...');
  await hostPage.goto(`${BASE}/${hostQuery.replace(/^\//, '')}`, { waitUntil: 'domcontentloaded' });
  await hostPage.waitForFunction(() => !!window.__session);
  await hostPage.evaluate(() => window.__session.startAsHost());
  await hostPage.waitForFunction(() => !!window.__appStore.getState().qrUrl, { timeout: 120000 });
  const qrUrl = await hostPage.evaluate(() => {
    const u = window.__appStore.getState().qrUrl;
    if (!u) {
      const s = window.__appStore.getState();
      return `__NO_QR__ ss=${s.sessionState} err=${s.error} load=${s.isLoading}`;
    }
    return u;
  });
  if (qrUrl.startsWith('__NO_QR__')) throw new Error(`No QR URL: ${qrUrl}`);
  const [qrBase, qrHash] = qrUrl.replace(/http:\/\/[^/]+/, BASE).split('#');
  const joinUrl = `${qrBase}?debug=1${qrHash ? '#' + qrHash : ''}`;
  console.log('[bench] joining guest:', joinUrl);

  await guestPage.goto(joinUrl, { waitUntil: 'domcontentloaded' });
  await guestPage.waitForFunction(() => !!window.__session);
  // host must observe the guest's claim before we approve
  for (let i = 0; i < 30; i++) {
    const state = await hostPage.evaluate(() => {
      const s = window.__appStore.getState();
      return { ss: s.sessionState, err: s.error, conn: s.isConnected };
    });
    if (state.ss === 'claimed') break;
    if (i === 29) {
      console.log('[pair] host never saw claim:', JSON.stringify(state));
      throw new Error('Timed out waiting for guest claim');
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log('[bench] approving guest...');
  await hostPage.evaluate(() => window.__session.approveGuest());

  const readState = (p) =>
    p.evaluate(() => {
      const s = window.__appStore.getState();
      return {
        conn: s.isConnected,
        rtc: s.webRTCState,
        ss: s.sessionState,
        err: s.error,
        ct: s.connectionType,
      };
    });
  let ok = false;
  for (let i = 0; i < 45; i++) {
    const h = await readState(hostPage);
    const g = await readState(guestPage);
    console.log(`[poll ${i}] host=${JSON.stringify(h)} guest=${JSON.stringify(g)}`);
    if (h.conn && g.conn) {
      ok = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!ok) throw new Error('Timed out waiting for both sides to connect');
  console.log('[bench] connected');

  // let ICE settle on the final pair
  await new Promise((r) => setTimeout(r, 1500));
  return { hostPage, guestPage, hostCdp: cdps[0], guestCdp: cdps[1] };
}

// ─── collection helpers ─────────────────────────────────────────────────────

const collect = (page) =>
  page.evaluate(() => {
    const heap =
      performance.memory && performance.memory.usedJSHeapSize
        ? Math.round(performance.memory.usedJSHeapSize / (1024 * 1024))
        : null;
    const snap = window.__beamdropMetrics?.snapshot?.() || null;
    return {
      heapMB: heap,
      metrics: snap,
      totals: window.__beamdropMetrics?.totals?.() || null,
      results: window.__bench?.getResults?.() || [],
      connectionType: window.__appStore.getState().connectionType,
      maxMessageSize: window.__webrtc?.peerConnection?.sctp?.maxMessageSize ?? 0,
      state: {
        sent: window.__timelineStore
          .getState()
          .entries.filter((e) => e.type === 'file_transfer' && e.direction === 'sent')
          .map((e) => ({ name: e.fileName, size: e.fileSize, state: e.state, speed: e.speed, sha256: e.sha256 })),
        received: window.__timelineStore
          .getState()
          .entries.filter((e) => e.type === 'file_transfer' && e.direction === 'received')
          .map((e) => ({ name: e.fileName, size: e.fileSize, state: e.state, speed: e.speed, sha256: e.sha256 })),
      },
    };
  });

function resetAfter(page) {
  return page.evaluate(() => {
    window.__bench.clearResults();
    window.__beamdropMetrics.resetAll();
    window.__timelineStore.getState().clear();
  });
}

// ─── CPU sampling (CDP Performance domain) ─────────────────────────────────

async function cpuSnap(cdp) {
  try {
    const { metrics } = await cdp.send('Performance.getMetrics');
    const get = (n) => metrics.find((m) => m.name === n)?.value ?? 0;
    return {
      task: get('TaskDuration'),
      script: get('ScriptDuration'),
      layout: get('LayoutDuration'),
      style: get('RecalcStyleDuration'),
      compile: get('V8CompileDuration'),
    };
  } catch {
    return null;
  }
}

function cpuDiff(a, b) {
  if (!a || !b) return null;
  const ms = (k) => Math.round((b[k] - a[k]) * 1000);
  return { taskMs: ms('task'), scriptMs: ms('script'), layoutMs: ms('layout'), styleMs: ms('style'), compileMs: ms('compile') };
}

async function cpuPair(cdpA, cdpB) {
  return [await cpuSnap(cdpA), await cpuSnap(cdpB)];
}

function cpuPairDiff(before, after) {
  return { host: cpuDiff(before[0], after[0]), guest: cpuDiff(before[1], after[1]) };
}

function save(name, data) {
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(join(OUT_DIR, 'downloads'), { recursive: true });
  const file = join(OUT_DIR, `${LABEL}-${name}.json`);
  writeFileSync(file, JSON.stringify(data, null, 2));
  console.log(`[bench] wrote ${file}`);
}

function table(rows) {
  const w = [26, 14, 14, 14, 14];
  const line = (cells) => cells.map((c, i) => String(c).padEnd(w[i])).join(' | ');
  console.log(line(['metric', 'MB/s (tx)', 'MB/s (rx)', 'wall ms', 'heap MB']));
  console.log(w.map((n) => '-'.repeat(n)).join('-+-'));
  for (const r of rows) console.log(line(r));
}

// ─── commands ───────────────────────────────────────────────────────────────

async function cmdPerf() {
  await ensureServers();
  const browser = await launch();
  const { hostPage, guestPage, hostCdp, guestCdp } = await pair(browser);
  const bytes = SIZE_MB * 1024 * 1024;
  const out = { label: LABEL, cmd: 'perf', sizeMB: SIZE_MB, ts: new Date().toISOString(), only: ONLY };
  const rows = [];

  try {
    // warmup (JIT + connection ramp), then clear
    console.log(`[bench] warmup link 8 MB...`);
    await hostPage.evaluate((b) => window.__bench.runLinkTest(b), 8 * 1024 * 1024);
    await resetAfter(hostPage);
    await resetAfter(guestPage);

    // optional A/B settings (e.g. --set=enableHash:false)
    if (SET) {
      const kvs = Object.fromEntries(
        SET.split(',').map((s) => {
          const [k, ...v] = s.split(':');
          return [k.trim(), JSON.parse(v.join(':').trim())];
        })
      );
      out.settings = kvs;
      console.log('[bench] applying settings:', JSON.stringify(kvs));
      for (const page of [hostPage, guestPage]) {
        await page.evaluate((kv) => window.__appStore.getState().updateSettings(kv), kvs);
      }
    }

    // optional A/B localStorage knobs (e.g. --knobs=beamdrop_uiupdates:750,beamdrop_file_channels:3)
    if (KNOBS) {
      const entries = Object.fromEntries(
        KNOBS.split(',').map((s) => {
          const [k, ...v] = s.split(':');
          return [k.trim(), v.join(':').trim()];
        })
      );
      out.knobs = entries;
      console.log('[bench] applying knobs:', JSON.stringify(entries));
      await setKnobs({ hostPage, guestPage }, entries);
    }

    // 1. link test: host → guest
    if (ONLY !== 'pipeline') {
      console.log(`[bench] link test ${SIZE_MB} MB host→guest...`);
      const cpu0 = await cpuPair(hostCdp, guestCdp);
      const linkHG = await hostPage.evaluate((b) => window.__bench.runLinkTest(b), bytes);
      const cpu1 = await cpuPair(hostCdp, guestCdp);
      let hostCol = await collect(hostPage);
      let guestCol = await collect(guestPage);
      out.linkHostToGuest = { tx: linkHG, host: hostCol, guest: guestCol, cpu: cpuPairDiff(cpu0, cpu1) };
      rows.push([
        'link host→guest',
        linkHG.mbps.toFixed(1),
        guestCol.results.find((r) => r.mode === 'link' && r.role === 'receiver')?.mbps.toFixed(1) ?? '-',
        linkHG.sendMs,
        guestCol.heapMB ?? '-',
      ]);
      await resetAfter(hostPage);
      await resetAfter(guestPage);

      // 2. link test: guest → host (reverse direction)
      console.log(`[bench] link test ${SIZE_MB} MB guest→host...`);
      const cpu2 = await cpuPair(hostCdp, guestCdp);
      const linkGH = await guestPage.evaluate((b) => window.__bench.runLinkTest(b), bytes);
      const cpu3 = await cpuPair(hostCdp, guestCdp);
      hostCol = await collect(hostPage);
      guestCol = await collect(guestPage);
      out.linkGuestToHost = { tx: linkGH, host: hostCol, guest: guestCol, cpu: cpuPairDiff(cpu2, cpu3) };
      rows.push([
        'link guest→host',
        linkGH.mbps.toFixed(1),
        hostCol.results.find((r) => r.mode === 'link' && r.role === 'receiver')?.mbps.toFixed(1) ?? '-',
        linkGH.sendMs,
        hostCol.heapMB ?? '-',
      ]);
      await resetAfter(hostPage);
      await resetAfter(guestPage);
    }

    // 3. pipeline test: host → guest through the real path
    let pipe = null;
    let hostCol;
    let guestCol;
    if (ONLY !== 'link') {
      console.log(`[bench] pipeline test ${SIZE_MB} MB host→guest...`);
      const cpu4 = await cpuPair(hostCdp, guestCdp);
      pipe = await hostPage.evaluate((b) => window.__bench.runPipelineTest(b), bytes);
      // wait for receiver-side completion record on guest
      await guestPage.waitForFunction(
        () => window.__bench.getResults().some((r) => r.mode === 'pipeline' && r.role === 'receiver'),
        { timeout: 180000 }
      );
      const cpu5 = await cpuPair(hostCdp, guestCdp);
      hostCol = await collect(hostPage);
      guestCol = await collect(guestPage);
      const pipeRx = guestCol.results.find((r) => r.mode === 'pipeline' && r.role === 'receiver');
      out.pipeline = { tx: pipe, host: hostCol, guest: guestCol, cpu: cpuPairDiff(cpu4, cpu5) };
      rows.push([
        'pipeline host→guest',
        pipe.mbps.toFixed(1),
        pipeRx ? pipeRx.mbps.toFixed(1) : '-',
        pipe.sendMs,
        guestCol.heapMB ?? '-',
      ]);
    }

    // bottleneck interpretation
    if (out.linkHostToGuest && pipe) {
      const linkMbps = out.linkHostToGuest.tx.mbps;
      const pipeMbps = pipe.mbps;
      out.interpretation = {
        linkMbps,
        pipelineMbps: pipeMbps,
        gapPct: Math.round((1 - pipeMbps / Math.max(0.01, linkMbps)) * 100),
        maxMessageSize: hostCol.maxMessageSize,
        path: hostCol.connectionType,
        rttMs: hostCol.metrics?.rttMs ?? null,
        senderLongTaskMs: hostCol.metrics?.longTaskMs ?? null,
        senderReadMsPerS: hostCol.metrics?.fileReadMs ?? null,
        receiverHeapMB: guestCol.heapMB,
        senderTotals: hostCol.totals,
        receiverTotals: guestCol.totals,
        ttfbMs: out.pipeline.tx
          ? guestCol.results.find((r) => r.mode === 'pipeline' && r.role === 'receiver')?.firstByteMs ?? null
          : null,
      };
    } else if (pipe) {
      out.interpretation = {
        pipelineMbps: pipe.mbps,
        senderTotals: hostCol.totals,
        receiverTotals: guestCol.totals,
        receiverHeapMB: guestCol.heapMB,
        ttfbMs:
          guestCol.results.find((r) => r.mode === 'pipeline' && r.role === 'receiver')?.firstByteMs ?? null,
      };
    }
  } finally {
    table(rows);
    save(`perf`, out);
    await browser.close();
    stopServers();
  }
  return out;
}

async function cmdSweep() {
  await ensureServers();
  const browser = await launch();
  const { hostPage, guestPage, hostCdp, guestCdp } = await pair(browser);
  const bytes = SIZE_MB * 1024 * 1024;
  const mode = flag('mode', 'link'); // link | pipeline
  const out = { label: LABEL, cmd: 'sweep', mode, sizeMB: SIZE_MB, points: [], ts: new Date().toISOString() };

  try {
    await hostPage.evaluate((b) => window.__bench.runLinkTest(b), 8 * 1024 * 1024);
    await resetAfter(hostPage);
    await resetAfter(guestPage);

    for (const chunk of CHUNKS_KIB) {
      if (mode === 'pipeline') {
        console.log(`[bench] pipeline test ${SIZE_MB} MB @ chunk ${chunk / 1024} KiB...`);
        await hostPage.evaluate((s) => localStorage.setItem('beamdrop_tuned_chunk', String(s)), chunk + 4);
        await resetAfter(hostPage);
        await resetAfter(guestPage);
        const cpu0 = await cpuPair(hostCdp, guestCdp);
        const r = await hostPage.evaluate((b) => window.__bench.runPipelineTest(b), bytes);
        await guestPage.waitForFunction(
          () => window.__bench.getResults().some((x) => x.mode === 'pipeline' && x.role === 'receiver'),
          { timeout: pipelineTimeout(bytes) }
        );
        const cpu1 = await cpuPair(hostCdp, guestCdp);
        const g = await collect(guestPage);
        const h = await collect(hostPage);
        const rx = g.results.find((x) => x.mode === 'pipeline' && x.role === 'receiver');
        out.points.push({
          chunkKiB: chunk / 1024,
          txMbps: r.mbps,
          rxMbps: rx?.mbps ?? null,
          sendMs: r.sendMs,
          ttfbMs: rx?.firstByteMs ?? null,
          senderTotals: h.totals,
          receiverTotals: g.totals,
          cpu: cpuPairDiff(cpu0, cpu1),
          guestHeapMB: g.heapMB,
        });
        console.log(`   → tx ${r.mbps} MB/s, rx ${rx?.mbps ?? '-'} MB/s, ttfb ${rx?.firstByteMs ?? '-'} ms`);
      } else {
        console.log(`[bench] link test ${SIZE_MB} MB @ chunk ${chunk / 1024} KiB...`);
        const r = await hostPage.evaluate(
          (b, c) => window.__bench.runLinkTest(b, c),
          bytes,
          chunk
        );
        const g = await collect(guestPage);
        const rx = g.results.find((x) => x.mode === 'link' && x.role === 'receiver');
        out.points.push({ chunkKiB: chunk / 1024, txMbps: r.mbps, rxMbps: rx?.mbps ?? null, sendMs: r.sendMs });
        console.log(`   → tx ${r.mbps} MB/s, rx ${rx?.mbps ?? '-'} MB/s`);
      }
      await resetAfter(hostPage);
      await resetAfter(guestPage);
      await new Promise((res) => setTimeout(res, 500));
    }

    // Store the winning message size (payload + 4-byte header) so actual
    // transfers use the tuned chunk size for this browser pair.
    if (out.points.length > 0 && mode === 'link') {
      const best = out.points.reduce((a, b) => (b.txMbps > a.txMbps ? b : a), out.points[0]);
      const msgSize = best.chunkKiB * 1024 + 4;
      out.tunedMessageSize = msgSize;
      for (const page of [hostPage, guestPage]) {
        await page.evaluate((s) => localStorage.setItem('beamdrop_tuned_chunk', String(s)), msgSize);
      }
      console.log(`[bench] tuned message size stored: ${msgSize} bytes (${best.chunkKiB} KiB payload)`);
    }
  } finally {
    save('sweep', out);
    await browser.close();
    stopServers();
  }
  return out;
}

// ─── shared pipeline helpers ────────────────────────────────────────────────

/** Adaptive wait: floor 7.5 min, scale at 8 MB/s worst case (mirrors benchmark.ts). */
function pipelineTimeout(bytes) {
  return Math.max(450000, Math.round((bytes / (8 * 1024 * 1024)) * 1000));
}

async function setKnobs(ctx, entries) {
  for (const page of [ctx.hostPage, ctx.guestPage]) {
    await page.evaluate((e) => {
      for (const [k, v] of Object.entries(e)) {
        if (v === null) localStorage.removeItem(k);
        else localStorage.setItem(k, v);
      }
    }, entries);
  }
}

/** One instrumented pipeline run: CPU, stage totals, TTFB, heaps, sha. */
async function pipelineOnce(ctx, bytes, extra = {}) {
  const { hostPage, guestPage, hostCdp, guestCdp } = ctx;
  await resetAfter(hostPage);
  await resetAfter(guestPage);
  const cpu0 = await cpuPair(hostCdp, guestCdp);
  const tx = await hostPage.evaluate((b) => window.__bench.runPipelineTest(b), bytes);
  await guestPage.waitForFunction(
    () => window.__bench.getResults().some((r) => r.mode === 'pipeline' && r.role === 'receiver'),
    { timeout: pipelineTimeout(bytes) }
  );
  const cpu1 = await cpuPair(hostCdp, guestCdp);
  const host = await collect(hostPage);
  const guest = await collect(guestPage);
  const rx = guest.results.find((r) => r.mode === 'pipeline' && r.role === 'receiver');
  return {
    ...extra,
    txMbps: tx.mbps,
    rxMbps: rx?.mbps ?? null,
    sendMs: tx.sendMs,
    ttfbMs: rx?.firstByteMs ?? null,
    sha256: host.state.sent.find((s) => s.state === 'completed')?.sha256 ?? null,
    hostHeapMB: host.heapMB,
    guestHeapMB: guest.heapMB,
    cpu: cpuPairDiff(cpu0, cpu1),
    senderTotals: host.totals,
    receiverTotals: guest.totals,
    rttMs: host.metrics?.rttMs ?? null,
    candidateType: host.connectionType,
  };
}

async function warmupLink(ctx) {
  await ctx.hostPage.evaluate((b) => window.__bench.runLinkTest(b), 8 * 1024 * 1024);
  await resetAfter(ctx.hostPage);
  await resetAfter(ctx.guestPage);
}

/** Generic knob sweep over pipeline runs: parse --points, set knob fn. */
async function knobSweep(cmd, knobKey, pointsCsv, formatValue) {
  await ensureServers();
  const browser = await launch();
  const ctx = await pair(browser);
  const bytes = SIZE_MB * 1024 * 1024;
  const points = String(pointsCsv).split(',').map((s) => s.trim()).filter(Boolean);
  const out = { label: LABEL, cmd, sizeMB: SIZE_MB, points: [], ts: new Date().toISOString() };
  try {
    await warmupLink(ctx);
    for (const p of points) {
      const value = formatValue(Number(p));
      console.log(`[bench] ${cmd}: ${knobKey}=${value} (${SIZE_MB} MB)...`);
      await setKnobs(ctx, { [knobKey]: value });
      const r = await pipelineOnce(ctx, bytes, { point: p });
      out.points.push(r);
      console.log(
        `   → tx ${r.txMbps} MB/s, rx ${r.rxMbps ?? '-'} MB/s, ttfb ${r.ttfbMs ?? '-'} ms, ` +
          `hostCPU ${r.cpu?.host?.taskMs ?? '-'} ms, guestCPU ${r.cpu?.guest?.taskMs ?? '-'} ms`
      );
    }
  } finally {
    await setKnobs(ctx, { [knobKey]: null }).catch(() => {});
    save(cmd, out);
    await browser.close();
    stopServers();
  }
  return out;
}

async function cmdChannels() {
  return knobSweep('channels', 'beamdrop_file_channels', flag('n', '1,2,3,4'), (n) => String(n));
}

async function cmdBp() {
  return knobSweep('bp', 'beamdrop_bp', flag('points', '1,2,4,8,16,32,64'), (mib) => `${mib},${Math.max(0.25, mib / 4)}`);
}

async function cmdCredits() {
  return knobSweep('credits', 'beamdrop_credits', flag('n', '1,2,4,8'), (n) => String(n));
}

async function cmdUi() {
  return knobSweep('ui', 'beamdrop_uiupdates', flag('ms', '80,250,500'), (n) => String(Number(n)));
}

/** Phase 13: pipeline throughput vs file size (32 MB … up to 10 GB). */
async function cmdSizes() {
  await ensureServers();
  const browser = await launch();
  const ctx = await pair(browser);
  const sizes = String(flag('list', '32,100,512,1024,2048,5128')).split(',').map(Number);
  const out = { label: LABEL, cmd: 'sizes', points: [], ts: new Date().toISOString() };
  try {
    await warmupLink(ctx);
    for (const mb of sizes) {
      console.log(`[bench] pipeline ${mb} MB...`);
      const r = await pipelineOnce(ctx, mb * 1024 * 1024, { sizeMB: mb });
      out.points.push(r);
      console.log(
        `   → tx ${r.txMbps} MB/s, send ${r.sendMs} ms, ttfb ${r.ttfbMs ?? '-'} ms, ` +
          `heap g ${r.guestHeapMB} MB, sha ${r.sha256 ? r.sha256.slice(0, 12) : 'none'}`
      );
    }
  } finally {
    save('sizes', out);
    await browser.close();
    stopServers();
  }
  return out;
}

/** Phase 14: N concurrent transfers — aggregate throughput + receiver heap. */
async function cmdConc() {
  await ensureServers();
  const browser = await launch();
  const ctx = await pair(browser);
  const { hostPage, guestPage, hostCdp, guestCdp } = ctx;
  const list = String(flag('files', '2')).split(',').map((s) => Number(s.trim())).filter(Number.isFinite);
  const bytes = SIZE_MB * 1024 * 1024;
  const out = { label: LABEL, cmd: 'conc', files: list, sizeMB: SIZE_MB, ts: new Date().toISOString(), points: [] };
  try {
    await warmupLink(ctx);
    for (const files of list) {
      await resetAfter(hostPage);
      await resetAfter(guestPage);
      console.log(`[bench] ${files} × ${SIZE_MB} MB concurrent...`);
      const cpu0 = await cpuPair(hostCdp, guestCdp);
      const t0 = Date.now();
      await hostPage.evaluate(
        ({ b, n }) => {
          const PART = 8 * 1024 * 1024;
          const part = new Uint8Array(PART);
          for (let i = 0; i < PART; i += 4) part[i] = (i * 17) & 0xff;
          for (let f = 0; f < n; f++) {
            const parts = [];
            for (let rem = b; rem > 0; rem -= PART) parts.push(part.slice(0, Math.min(PART, rem)));
            void window.__transferEngine
              .sendFile(new File(parts, `bench-conc-${f}.bin`), undefined, { skipDownload: true })
              .catch((e) => console.error('[conc]', f, e));
          }
        },
        { b: bytes, n: files }
      );
      await guestPage.waitForFunction(
        (n) => {
          const done = window.__timelineStore
            .getState()
            .entries.filter(
              (e) => e.type === 'file_transfer' && e.fileName.startsWith('bench-conc-') && e.state === 'completed'
            ).length;
          return done >= n;
        },
        { timeout: pipelineTimeout(bytes * files) },
        files
      );
      const wallMs = Date.now() - t0;
      const cpu1 = await cpuPair(hostCdp, guestCdp);
      const host = await collect(hostPage);
      const guest = await collect(guestPage);
      out.points.push({
        files,
        wallMs,
        aggregateMbps: Number(((bytes * files) / (wallMs / 1000) / (1024 * 1024)).toFixed(2)),
        cpu: cpuPairDiff(cpu0, cpu1),
        hostHeapMB: host.heapMB,
        guestHeapMB: guest.heapMB,
        senderTotals: host.totals,
        receiverTotals: guest.totals,
        completed: guest.state.received.filter((s) => s.name.startsWith('bench-conc-') && s.state === 'completed').length,
        shas: guest.state.received
          .filter((s) => s.name.startsWith('bench-conc-'))
          .map((s) => ({ name: s.name, sha: s.sha256 })),
      });
      const r = out.points.at(-1);
      console.log(
        `   → ${r.files} files in ${r.wallMs} ms → ${r.aggregateMbps} MB/s aggregate, heaps h ${r.hostHeapMB} g ${r.guestHeapMB} MB`
      );
    }
  } finally {
    save('conc', out);
    await browser.close();
    stopServers();
  }
  return out;
}

/** Phase 11: force TURN relay (?relay=1) and measure link + pipeline. */
async function cmdRelay() {
  await ensureServers();
  const browser = await launch();
  const bytes = SIZE_MB * 1024 * 1024;
  const out = { label: LABEL, cmd: 'relay', sizeMB: SIZE_MB, ts: new Date().toISOString(), connected: false };
  let ctx;
  try {
    ctx = await pair(browser, '?debug=1&relay=1').catch((err) => {
      out.reason = String(err?.message || err).slice(0, 300);
      return null;
    });
    if (!ctx) return out;
    out.connected = true;
    const { hostPage, guestPage, hostCdp, guestCdp } = ctx;
    const link = await hostPage.evaluate((b) => window.__bench.runLinkTest(b), bytes);
    const hostCol = await collect(hostPage);
    out.link = { tx: link, connectionType: hostCol.connectionType, cpu: null };
    out.connectionType = hostCol.connectionType;
    console.log(`[bench] relay link: ${link.mbps} MB/s (path=${hostCol.connectionType})`);
    await resetAfter(hostPage);
    await resetAfter(guestPage);
    out.pipeline = await pipelineOnce(ctx, bytes, { mode: 'pipeline' });
    console.log(`[bench] relay pipeline: ${out.pipeline.txMbps} MB/s, ttfb ${out.pipeline.ttfbMs ?? '-'} ms`);
    void hostCdp;
    void guestCdp;
  } finally {
    save('relay', out);
    await browser.close();
    stopServers();
  }
  return out;
}

/**
 * Aggregate all v2-*.json evidence into docs/bench/transfer-performance.json
 * (offline — no servers/browser needed). Run after the bench suite.
 */
async function cmdMatrix() {
  const read = (file) => {
    const p = join(OUT_DIR, file);
    return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
  };
  const pipe = (label) => {
    const d = read(`${label}-perf.json`);
    if (!d?.pipeline?.tx) return null;
    const rx = d.pipeline.guest?.results?.find((r) => r.mode === 'pipeline' && r.role === 'receiver');
    return {
      txMbps: d.pipeline.tx.mbps,
      rxMbps: rx?.mbps ?? null,
      wallMs: d.pipeline.tx.sendMs,
      ttfbMs: rx?.firstByteMs ?? null,
      heapMB: { host: d.pipeline.host?.heapMB ?? null, guest: d.pipeline.guest?.heapMB ?? null },
      totals: { sender: d.pipeline.host?.totals ?? null, receiver: d.pipeline.guest?.totals ?? null },
      cpu: d.pipeline.cpu ?? null,
      knobs: d.knobs ?? null,
      settings: d.settings ?? null,
    };
  };
  const link = (label) => {
    const d = read(`${label}-perf.json`);
    if (!d?.linkHostToGuest?.tx) return null;
    return { txMbps: d.linkHostToGuest.tx.mbps, heapMB: d.linkHostToGuest.host?.heapMB ?? null };
  };
  const verify = (label) => {
    const d = read(`${label}-verify.json`);
    return d?.checks ?? null;
  };
  const points = (label, cmd) => read(`${label}-${cmd}.json`)?.points ?? null;

  const matrix = {
    ts: new Date().toISOString(),
    generatedBy: 'node scripts/bench.mjs matrix',
    environment: {
      note: 'headless Chrome host+guest pair on one machine over a USB-tethered LAN (direct candidate); flaky wire, treat ±10% as run noise',
      baselineConfig: 'pre-change defaults: chunk 64 KiB, channels 2, credits 2, progress UI 80 ms',
    },
    baseline: {
      link256: link('v2-b256'),
      link100: link('v2-b100'),
      pipeline: { '32MB': pipe('v2-b32'), '100MB': pipe('v2-b100'), '256MB': pipe('v2-b256') },
      verify: verify('v2-bverify'),
      verify1GbMbps: read('v2-bverify-verify.json')?.gb1?.mbps ?? null,
    },
    attribution256: pipe('v2-parity'),
    experiments: {
      hashOff256: pipe('v2-nohash'),
      chunkSweep: points('v2-psweep', 'sweep'),
      channels: points('v2-ch', 'channels'),
      backpressure: points('v2-bp', 'bp'),
      credits: points('v2-cr', 'credits'),
      uiThrottle: [...(points('v2-ui', 'ui') ?? []), ...(points('v2-ui2', 'ui') ?? [])],
      stack256: {
        ui750: pipe('v2-ui750x256'),
        ui750Credits4Chunk256: pipe('v2-ck05'),
        ui750Channels3: pipe('v2-ck06'),
        fullStackKnobs: pipe('v2-stackx256'),
      },
    },
    changes: [
      {
        file: 'apps/web/src/core/transfer.ts',
        change: 'progressTick UI budget 80 ms → 750 ms (UI_UPDATE_DEFAULT_MS)',
        why: 'receiver/sender React re-renders were the only saturated stage (guest task 10.2 s of 22.8 s wall)',
        evidence: ['docs/bench/v2-ui-ui.json', 'docs/bench/v2-ui2-ui.json (11.4→14.6 MB/s, guestCPU 2818→610 ms)', 'docs/bench/v2-ui750x256-perf.json'],
      },
      {
        file: 'apps/web/src/core/transfer.ts',
        change: 'initial sender-worker credits 2 → 4 (initialCredits())',
        why: 'worker idle 75% waiting on credit grants',
        evidence: ['docs/bench/v2-cr-credits.json (10.5→11.5 MB/s)'],
      },
      {
        file: 'apps/web/src/core/transfer.ts',
        change: 'file channels 2 → 3 (fileChannelCount())',
        why: 'extra striped SCTP stream raises sustained fill',
        evidence: ['docs/bench/v2-ck06-perf.json', 'docs/bench/v2-stackx256-perf.json'],
      },
      {
        file: 'packages/protocol/src/constants.ts',
        change: 'DEFAULT_CHUNK_SIZE 64 KiB → 256 KiB',
        why: 'fewer SCTP datagrams per MiB; peak of chunk sweep, better TTFB',
        evidence: ['docs/bench/v2-psweep-sweep.json (12.4 @256 KiB vs 12.06 @64, ttfb 168→109 ms)'],
      },
      {
        file: 'apps/web/src/core/webrtc.ts',
        change: "SCTP priorities: control channel 'high', file channels 'low'",
        why: 'text latency spiked to 700 ms once the deeper file pipeline queued ahead of control messages; restores it to ~234 ms without giving up throughput',
        evidence: ['docs/bench/v2-verify-final-verify.json (B FAIL 700 ms)', 'docs/bench/v2-verify-final2-verify.json (B PASS 234 ms)'],
      },
      {
        file: 'apps/web/src/core/transfer.ts',
        change: 'receiver worker ready timeout scales 3 s + 2 s/GiB (cap 15 s)',
        why: 'OPFS sync-handle create/truncate on ≥2 GB files exceeded the fixed 3 s window → memory fallback → transfer failed',
        evidence: ['docs/bench/v2-sizes-sizes.json (2048/3072 MB pass after fix)'],
      },
    ],
    finalDefaults: {
      pipeline256: pipe('v2-defaults256'),
      verify: verify('v2-verify-vfinal') ?? verify('v2-verify-final2'),
      verify1GbMbps: read('v2-verify-vfinal-verify.json')?.checks?.['1gb-hash-verify']?.detail
        ?? read('v2-verify-final2-verify.json')?.checks?.['1gb-hash-verify']?.detail ?? null,
      sizes: points('v2-sizes', 'sizes'),
      concurrency: points('v2-conc', 'conc'),
    },
    failedExperiments: {
      backpressureGe16MiB: 'buffering beyond the per-channel SCTP send queue throws OperationError "RTCDataChannel send queue is full" and kills the transfer — keep high ≤ 8 MiB (docs/bench/v2-bp-bp.json)',
      relayOnly: read('v2-relay-relay.json'),
      relayNote: 'iceTransportPolicy relay fails without a TURN server; not testable on this LAN — data path identical once connected',
    },
    headline: null,
  };

  const base = matrix.baseline.pipeline['256MB']?.txMbps ?? null;
  const fin = matrix.finalDefaults.pipeline256?.txMbps ?? null;
  matrix.headline = {
    pipeline256BaselineMbps: base,
    pipeline256FinalMbps: fin,
    gainPct: base && fin ? Math.round((fin / base - 1) * 100) : null,
    verify1GbBaselineMbps: matrix.baseline.verify1GbMbps,
    verify1GbFinalDetail: matrix.finalDefaults.verify1GbMbps,
  };

  const file = join(OUT_DIR, 'transfer-performance.json');
  writeFileSync(file, JSON.stringify(matrix, null, 2));
  console.log(`[bench] wrote ${file}`);
  console.log('[bench] headline:', JSON.stringify(matrix.headline));
  return matrix;
}

async function cmdVerify() {
  await ensureServers();
  const browser = await launch();
  const { hostPage, guestPage } = await pair(browser);
  const out = { label: LABEL, cmd: 'verify', checks: {}, ts: new Date().toISOString() };

  const check = (name, ok, detail = '') => {
    out.checks[name] = { ok: !!ok, detail };
    console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + detail : ''}`);
  };

  try {
    // A. small file transfer with hash verification
    console.log('[verify] A: 32 MB file with integrity...');
    await hostPage.evaluate(async () => {
      const size = 32 * 1024 * 1024;
      const buf = new Uint8Array(size);
      for (let i = 0; i < size; i++) buf[i] = (i * 31 + 7) & 0xff;
      await window.__transferEngine.sendFile(new File([buf], 'bench-verify-32mb.bin'), undefined, {
        skipDownload: true,
      });
    });
    await guestPage.waitForFunction(
      () =>
        window.__timelineStore
          .getState()
          .entries.some(
            (e) => e.type === 'file_transfer' && e.fileName === 'bench-verify-32mb.bin' && e.state === 'completed'
          ),
      { timeout: 60000 }
    );
    const a = await collect(hostPage);
    const b = await collect(guestPage);
    const sent = a.state.sent.find((s) => s.name === 'bench-verify-32mb.bin');
    const recv = b.state.received.find((s) => s.name === 'bench-verify-32mb.bin');
    if (sent?.sha256 && recv?.sha256) {
      check('hash-verify-32mb', sent.sha256 === recv.sha256, `sha256 ${sent.sha256.slice(0, 16)}…`);
    } else {
      check('hash-verify-32mb', false, `no sha256 (sent=${!!sent?.sha256} recv=${!!recv?.sha256})`);
    }

    // B. text message latency mid-transfer
    console.log('[verify] B: text latency during transfer...');
    const latency = await (async () => {
      // start a transfer, then send text guest→host while it streams
      const p = hostPage.evaluate(async () => {
        const size = 128 * 1024 * 1024;
        const buf = new Uint8Array(size);
        for (let i = 0; i < size; i += 4) buf[i] = i & 0xff;
        await window.__transferEngine.sendFile(new File([buf], 'bench-latency.bin'), undefined, {
          skipDownload: true,
        });
      });
      await new Promise((r) => setTimeout(r, 400));
      await guestPage.evaluate(() => window.__session.sendText('latency-ping'));
      const t0 = Date.now();
      const ok = await hostPage.waitForFunction(
        () =>
          window.__timelineStore
            .getState()
            .entries.some((e) => e.type === 'text_message' && e.text === 'latency-ping'),
        { timeout: 5000 }
      ).then(() => true, () => false);
      const t1 = Date.now();
      await p.catch(() => {});
      await hostPage.waitForFunction(
        () =>
          window.__timelineStore
            .getState()
            .entries.some(
              (e) => e.type === 'file_transfer' && e.fileName === 'bench-latency.bin' && e.state === 'completed'
            ),
        { timeout: 120000 }
      ).catch(() => {});
      return ok ? t1 - t0 : null;
    })();
    check('text-latency-during-transfer', latency !== null && latency < 500, `${latency} ms`);

    // C. cancel mid-transfer
    console.log('[verify] C: cancel mid-transfer...');
    const cancelOk = await (async () => {
      await hostPage.evaluate(async () => {
        const size = 512 * 1024 * 1024;
        const buf = new Uint8Array(size);
        await window.__transferEngine.sendFile(new File([buf], 'bench-cancel.bin'), undefined, {
          skipDownload: true,
        });
      });
      await new Promise((r) => setTimeout(r, 300));
      await hostPage.evaluate(() => {
        const e = window.__timelineStore
          .getState()
          .entries.find((x) => x.type === 'file_transfer' && x.fileName === 'bench-cancel.bin');
        window.__transferEngine.cancelTransfer(e.transferId);
      });
      await new Promise((r) => setTimeout(r, 1500));
      const s = await hostPage.evaluate(() => {
        const e = window.__timelineStore
          .getState()
          .entries.find((x) => x.type === 'file_transfer' && x.fileName === 'bench-cancel.bin');
        return e?.state;
      });
      if (s !== 'cancelled') return false;
      // channel must still work afterwards
      await hostPage.evaluate(async () => {
        const buf = new Uint8Array(1024 * 1024);
        await window.__transferEngine.sendFile(new File([buf], 'bench-after-cancel.bin'), undefined, {
          skipDownload: true,
        });
      });
      await guestPage.waitForFunction(
        () =>
          window.__timelineStore
            .getState()
            .entries.some(
              (e) => e.type === 'file_transfer' && e.fileName === 'bench-after-cancel.bin' && e.state === 'completed'
            ),
        { timeout: 30000 }
      );
      return true;
    })().catch((e) => {
      console.log('[verify] cancel error', e.message);
      return false;
    });
    check('cancel-then-recover', cancelOk);

    // D. 1000 small files
    console.log('[verify] D: 1000 small files...');
    const smallT0 = Date.now();
    const smallOk = await (async () => {
      await hostPage.evaluate(async () => {
        const files = [];
        for (let i = 0; i < 1000; i++) {
          const buf = new Uint8Array(2048 + (i % 512));
          for (let j = 0; j < buf.length; j++) buf[j] = (i + j) & 0xff;
          files.push(new File([buf], `bench-small-${String(i).padStart(4, '0')}.bin`));
        }
        await window.__transferEngine.sendFiles(files);
      });
      await guestPage.waitForFunction(
        () => {
          const done = window.__timelineStore
            .getState()
            .entries.filter(
              (e) => e.type === 'file_transfer' && e.fileName.startsWith('bench-small-') && e.state === 'completed'
            ).length;
          if (done > 0 && done % 200 === 0) console.log('small files done:', done);
          return done >= 1000;
        },
        { timeout: 300000, polling: 500 }
      );
      return true;
    })().catch(() => false);
    const smallMs = Date.now() - smallT0;
    check('1000-small-files', smallOk, `${(smallMs / 1000).toFixed(1)} s`);

    // E. heap after all the above
    const heap = await collect(guestPage);
    check('receiver-heap-under-300MB', (heap.heapMB ?? 0) < 300, `${heap.heapMB} MB`);
    out.receiverHeapMB = heap.heapMB;

    // F. 1 GB transfer + hash verify (skip with --fast)
    if (!has('fast')) {
      console.log('[verify] F: 1 GB transfer with hash...');
      await hostPage.evaluate(async () => {
        const PART = 8 * 1024 * 1024;
        const part = new Uint8Array(PART);
        for (let i = 0; i < PART; i += 4) part[i] = (i * 13) & 0xff;
        const parts = [];
        for (let r = 0; r < 128; r++) parts.push(part.slice());
        await window.__transferEngine.sendFile(new File(parts, 'bench-1gb.bin'), undefined, {
          skipDownload: true,
        });
      });
      const t0 = Date.now();
      await guestPage.waitForFunction(
        () =>
          window.__timelineStore
            .getState()
            .entries.some(
              (e) => e.type === 'file_transfer' && e.fileName === 'bench-1gb.bin' && e.state === 'completed'
            ),
        { timeout: 600000, polling: 1000 }
      );
      const ms = Date.now() - t0;
      const ga = await collect(hostPage);
      const gb = await collect(guestPage);
      const s1 = ga.state.sent.find((s) => s.name === 'bench-1gb.bin');
      const r1 = gb.state.received.find((s) => s.name === 'bench-1gb.bin');
      check(
        '1gb-hash-verify',
        !!s1?.sha256 && s1.sha256 === r1?.sha256,
        s1?.sha256 ? `${(1024 / (ms / 1000)).toFixed(1)} MB/s, sha ${s1.sha256.slice(0, 16)}…` : 'no sha256'
      );
      check('1gb-heap-under-300MB', (gb.heapMB ?? 0) < 300, `${gb.heapMB} MB`);
      out.gb1 = { ms, mbps: Number((1024 / (ms / 1000)).toFixed(1)), heapMB: gb.heapMB };
    }
  } finally {
    save('verify', out);
    await browser.close();
    stopServers();
  }
  return out;
}

// ─── main ───────────────────────────────────────────────────────────────────

const commands = {
  perf: cmdPerf,
  sweep: cmdSweep,
  verify: cmdVerify,
  channels: cmdChannels,
  bp: cmdBp,
  credits: cmdCredits,
  ui: cmdUi,
  sizes: cmdSizes,
  conc: cmdConc,
  relay: cmdRelay,
  matrix: cmdMatrix,
};
const fn = commands[CMD];
if (!fn) {
  console.error(
    `Unknown command "${CMD}". Use: perf | sweep | verify | channels | bp | credits | ui | sizes | conc | relay | matrix`
  );
  process.exit(2);
}

fn()
  .then((out) => {
    if (CMD === 'verify') {
      const failed = Object.entries(out.checks).filter(([, v]) => !v.ok);
      process.exit(failed.length ? 1 : 0);
    }
    process.exit(0);
  })
  .catch((err) => {
    console.error('[bench] failed:', err);
    stopServers();
    process.exit(1);
  });
