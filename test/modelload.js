// Model load evidence for the batch table.
//   node test/modelload.js cold <N>      N cold loads, how many reach ready without a hang
//   node test/modelload.js stall         block the GLB so it never answers, and time the states
// A cold load gets a fresh incognito context, so nothing is served from the previous run.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = '/workspace/tp-clean';
const MODE = process.argv[2] || 'cold';
const N = Number(process.argv[3] || 3);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function coldLoad(i) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setCacheEnabled(false);
  const t0 = Date.now();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/index.html?cb=${t0}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  let stage = null, readyMs = null, failedMs = null;
  for (let k = 0; k < 240; k++) {
    stage = await page.evaluate(() => (window.__BOOT && window.__BOOT.stage) || null).catch(() => null);
    if (stage === 'ready') { readyMs = Date.now() - t0; break; }
    if (stage === 'failed' || stage === 'stalled') { failedMs = Date.now() - t0; break; }
    await sleep(250);
  }
  const out = { i, stage, readyMs, failedMs, errs: errs.slice(0, 2) };
  await ctx.close();
  return out;
}

// a transient stall: the first GLB request is held for N ms, so the deadline fires and the
// retry goes out; the retry is answered normally. That is the case the retry exists for, and
// the figure he asked for is the time from the deadline to a usable model.
async function delay(firstMs) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setRequestInterception(true);
  let seen = 0;
  page.on('request', (req) => {
    if (/\.glb(\?|$)/.test(req.url())) {
      seen++;
      if (seen === 1) { setTimeout(() => req.continue().catch(() => {}), firstMs); return; }
      req.continue().catch(() => {});
      return;
    }
    req.continue().catch(() => {});
  });
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const marks = [];
  let last = '', deadlineMs = null, readyMs = null, failedMs = null;
  for (let k = 0; k < 300; k++) {
    const s = await page.evaluate(() => ({ stage: (window.__BOOT && window.__BOOT.stage) || null,
      tex: (window.__BOOT && window.__BOOT.tex) || null })).catch(() => null);
    if (!s) { await sleep(200); continue; }
    const tag = s.stage + '|' + s.tex;
    if (tag !== last) { marks.push({ ms: Date.now() - t0, ...s }); last = tag; }
    if (/retry/.test(s.tex || '') && deadlineMs === null) deadlineMs = Date.now() - t0;
    if (s.stage === 'ready') { readyMs = Date.now() - t0; break; }
    if (s.stage === 'failed') { failedMs = Date.now() - t0; break; }
    await sleep(200);
  }
  const out = { firstRequestHeldMs: firstMs, glbRequests: seen, deadlineMs, readyMs, failedMs,
    retryToUsableMs: deadlineMs && readyMs ? readyMs - deadlineMs : null, marks: marks.slice(0, 12) };
  await ctx.close();
  return out;
}

async function stall() {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setRequestInterception(true);
  let blocked = 0;
  page.on('request', (req) => {
    if (/\.glb(\?|$)/.test(req.url())) { blocked++; return; }   // never answered: the hang case
    req.continue().catch(() => {});
  });
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const marks = [];
  let last = '';
  let failedMs = null, retryVisibleMs = null, stalledMs = null;
  for (let k = 0; k < 340; k++) {
    const s = await page.evaluate(() => ({
      stage: (window.__BOOT && window.__BOOT.stage) || null,
      tex: (window.__BOOT && window.__BOOT.tex) || null,
      retry: !!document.querySelector('#loading .retry'),
      err: (window.__BOOT && window.__BOOT.err) || null,
    })).catch(() => null);
    if (!s) { await sleep(250); continue; }
    const tag = `${s.stage}|${s.tex}|${s.retry}`;
    if (tag !== last) { marks.push({ ms: Date.now() - t0, ...s }); last = tag; }
    if (s.stage === 'stalled' && stalledMs === null) stalledMs = Date.now() - t0;
    if (s.stage === 'failed' && failedMs === null) failedMs = Date.now() - t0;
    if (s.retry && retryVisibleMs === null) retryVisibleMs = Date.now() - t0;
    if (failedMs && retryVisibleMs) break;
    await sleep(250);
  }
  const out = { blockedRequests: blocked, failedMs, retryVisibleMs, stalledMs, marks: marks.slice(0, 24) };
  await ctx.close();
  return out;
}

if (MODE === 'stall') console.log(JSON.stringify(await stall(), null, 1));
else if (MODE === 'delay') console.log(JSON.stringify(await delay(Number(process.argv[3] || 22000)), null, 1));
else {
  const rows = [];
  for (let i = 0; i < N; i++) rows.push(await coldLoad(i));
  const ok = rows.filter((r) => r.stage === 'ready').length;
  console.log(JSON.stringify({ attempts: N, completedWithoutHang: ok, rows }, null, 1));
}
await browser.close();
server.close();
