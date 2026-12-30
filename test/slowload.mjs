// The watchdog must not fire while a slow download is still moving.
// Throttle to a fixed rate, load, and watch for the stalled state.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean';
const MBPS = Number(process.argv[2] || 2);
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage();
await p.setCacheEnabled(false);
const cdp = await p.createCDPSession();
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline:false, latency:120, downloadThroughput: Math.round(MBPS*125000), uploadThroughput: 400000 });
let bytes = 0;
p.on('response', (r) => { const h = r.headers()['content-length']; if (h) bytes += Number(h); });
const t0 = Date.now();
const marks = [];
let last = '';
for (let k = 0; k < 300; k++) {
  const s = await p.evaluate(() => (window.__BOOT && window.__BOOT.stage) || 'none').catch(() => 'nav');
  if (s !== last) { marks.push({ ms: Date.now() - t0, stage: s }); last = s; }
  if (s === 'ready' || s === 'failed' || s === 'stalled') break;
  if (k === 0) p.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 120000 }).catch(()=>{});
  await new Promise(r => setTimeout(r, 400));
}
const out = { mbps: MBPS, finalStage: last, ms: Date.now() - t0, bytesDeclared: bytes, marks };
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.close();
