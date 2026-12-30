// The two things the lane asked for: brakeLight gain at 10% press, and the air release firing
// once per application rather than on every pedal touch.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean2';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--autoplay-policy=no-user-gesture-required']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.waitForFunction('window.__audioDbg && window.__audioDbg().engine !== null',{timeout:30000});
const out = await p.evaluate(async () => {
  const a = window.__audio;
  const tick = (brake, speed) => { a.update(1400, 0.6, speed, undefined, brake); };
  const dbg = () => window.__audioDbg();
  // 1. 10 percent press at speed
  for (let i = 0; i < 8; i++) { tick(0, 15); await new Promise(r => setTimeout(r, 20)); }
  const idleGain = dbg().layers.brakeLight;
  for (let i = 0; i < 40; i++) { tick(0.1, 15); await new Promise(r => setTimeout(r, 25)); }
  const at10 = dbg().layers.brakeLight;
  for (let i = 0; i < 40; i++) { tick(0.42, 15); await new Promise(r => setTimeout(r, 25)); }
  const at42 = dbg().layers.brakeLight;
  // 2. one release per application: hold the brake and watch duckStart
  for (let i = 0; i < 6; i++) { tick(0, 15); await new Promise(r => setTimeout(r, 30)); }
  tick(0.5, 15); await new Promise(r => setTimeout(r, 60));
  const d1 = dbg().duckStart;
  for (let i = 0; i < 12; i++) { tick(0.5, 15); await new Promise(r => setTimeout(r, 40)); }
  const d2 = dbg().duckStart;          // holding: must not change
  tick(0, 15); await new Promise(r => setTimeout(r, 60));
  tick(0.5, 15); await new Promise(r => setTimeout(r, 60));
  const d3 = dbg().duckStart;          // released and pressed again: must change
  return { idleGain, at10, at42, duckStartAfterFirstPress: d1, whileHeld: d2, afterReleaseAndPress: d3,
    missing: dbg().missing, releaseLoaded: dbg().hasRelease };
});
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.close();
