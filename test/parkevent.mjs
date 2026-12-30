// The park-brake release: does the decision fire once per application, and does the counter
// distinguish "did not fire" from "fired with no buffer"?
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
  const a = window.__audio, d = () => window.__audioDbg();
  const step = (speed, brake, ms) => new Promise((r) => setTimeout(() => { a.update(1400, 0.3, speed, undefined, brake); r(); }, ms));
  // ramp 70 km/h down to 0 with the pedal held, then a full second past zero
  for (let v = 19.4; v > 0; v -= 1.2) await step(v, 1, 40);
  for (let i = 0; i < 10; i++) await step(0, 1, 100);      // 1 s stopped, pedal down
  const atStop = { releases: d().releases, last: d().lastRelease };
  for (let i = 0; i < 20; i++) await step(0, 1, 100);      // 2 more seconds, still stopped
  const stillStopped = { releases: d().releases, last: d().lastRelease };
  await step(2, 1, 120);                                    // lift above 0.5 m/s
  await new Promise((r) => setTimeout(r, 200));
  const afterLift = { releases: d().releases, last: d().lastRelease };
  return { atStop, stillStopped, afterLift };
});
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.close();
