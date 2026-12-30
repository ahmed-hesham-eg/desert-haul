// Where does the frame time go? Physics step vs everything else, measured in the page.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean';
const Q = process.argv[2] || '';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage();
await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html${Q}`,{waitUntil:'domcontentloaded',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const el=document.getElementById('go');const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.evaluate(() => {
  const t = window.__truck; const orig = t.update.bind(t);
  window.__prof = { steps: 0, stepMs: 0, maxStepMs: 0 };
  t.update = (h, i) => { const a = performance.now(); orig(h, i); const d = performance.now() - a;
    window.__prof.steps++; window.__prof.stepMs += d; if (d > window.__prof.maxStepMs) window.__prof.maxStepMs = d; };
});
await new Promise(r=>setTimeout(r,6000));
const out = await p.evaluate(() => ({ prof: window.__prof, ft: window.__STATS.ft, calls: window.__STATS.calls, tris: window.__STATS.tris, fps: window.__STATS.fps }));
const perStep = out.prof.stepMs / Math.max(1, out.prof.steps);
console.log(JSON.stringify({ query: Q, fps: out.fps, frameP50: out.ft.p50, frameP95: out.ft.p95, frameP99: out.ft.p99,
  longPct: out.ft.long, steps: out.prof.steps, msPerStep: +perStep.toFixed(3), maxStepMs: +out.prof.maxStepMs.toFixed(1),
  stepsPerFrame: +(out.prof.steps / Math.max(1, 6000 / out.ft.p50)).toFixed(2), calls: out.calls, tris: out.tris }, null, 1));
await b.close(); srv.close();
