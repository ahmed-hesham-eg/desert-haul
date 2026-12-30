import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean2';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
const out = await p.evaluate(async () => {
  const t = window.__truck;
  const before = { hasWheel: !!t.cab.wheel, wheelName: t.cab.wheel && t.cab.wheel.name, hasSpin: !!t.cab.wheelSpin,
    spinName: t.cab.wheelSpin && t.cab.wheelSpin.name, baseQ: t.cab.wheelBaseQ ? t.cab.wheelBaseQ.toArray().map(v=>+v.toFixed(3)) : null };
  for (let i=0;i<60;i++) t.update(1/60,{throttle:0,brake:0,steer:1,steerAngle:t.steerLock});
  const right = { q: t.cab.wheel.quaternion.toArray().map(v=>+v.toFixed(3)), baseQ: t.cab.wheelBaseQ ? t.cab.wheelBaseQ.toArray().map(v=>+v.toFixed(3)) : null,
    spinQ: t.cab.wheelSpinQ ? t.cab.wheelSpinQ.toArray().map(v=>+v.toFixed(3)) : null, steer: +t.steer.toFixed(3), lock: +t.steerLock.toFixed(3) };
  for (let i=0;i<60;i++) t.update(1/60,{throttle:0,brake:0,steer:-1,steerAngle:-t.steerLock});
  const left = { q: t.cab.wheel.quaternion.toArray().map(v=>+v.toFixed(3)), spinQ: t.cab.wheelSpinQ ? t.cab.wheelSpinQ.toArray().map(v=>+v.toFixed(3)) : null, steer: +t.steer.toFixed(3) };
  return { before, right, left };
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
