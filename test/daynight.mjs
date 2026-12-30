import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:2});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,1200));
// DAY, chase (default camera)
await p.screenshot({path:'/downloads/v62-day-chase.png'});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
await p.screenshot({path:'/downloads/v62-day-cockpit.png'});
// DUSK: the sun on the horizon, which is the condition his frames show
await p.evaluate(()=>{ const w=window.__world; if(w&&w.sunDir) w.sunDir.set(0.9,0.0,0.4).normalize(); });
await new Promise(r=>setTimeout(r,700));
await p.screenshot({path:'/downloads/v63-dusk-cockpit.png'});
// NIGHT: drive the daylight scalar to zero and take the world down with it
const night=await p.evaluate(()=>{
  const T=window.__truck, scene=window.__scene;
  const interior=new Set((T.cab&&T.cab.fills||[]).map(e=>e.l));
  let dimmed=0;
  scene.traverse(o=>{ if(o.isLight && !interior.has(o) && o.name!=='clusterLight'){ o.intensity=0; dimmed++; } });
  scene.environmentIntensity=0.04;
  const w=window.__world;
  if(w&&w.sunDir) w.sunDir.set(0.2,-0.15,0.9).normalize();
  return {dimmed, daylight:T.cab&&T.cab.daylight};
});
await new Promise(r=>setTimeout(r,700));
await p.screenshot({path:'/downloads/v62-night-cockpit.png'});
await p.keyboard.press('c'); await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
await p.screenshot({path:'/downloads/v62-night-chase.png'});
console.log(JSON.stringify(night));
await b.close(); srv.close();
