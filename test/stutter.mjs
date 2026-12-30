// Record the truck's rendered motion frame by frame at a steady 42 km/h and look for a cut:
// a frame where the distance travelled departs from what the speed says it should be.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
// bring it to ~42 km/h in D8
await p.keyboard.down('ArrowUp');
for(let i=0;i<200;i++){ await new Promise(r=>setTimeout(r,100)); const s=await p.evaluate(()=>({v:window.__truck.speed*3.6, g:window.__truck.dl.gear})); if(s.v>=42) break; }
await p.evaluate(()=>{
  window.__TRACE=[];
  const t=window.__truck;
  let last=performance.now();
  const tick=()=>{ const now=performance.now();
    window.__TRACE.push({t:+now.toFixed(2), dt:+(now-last).toFixed(2), z:+t.pos.z.toFixed(4), x:+t.pos.x.toFixed(4), v:+(t.speed*3.6).toFixed(3),
      g:t.dl.gear, rpm:Math.round(t.rpm), ty:+t.trailerYaw.toFixed(4), yaw:+t.yaw.toFixed(4), launching:!!t.dl.launching, shiftT:+(t.dl.shiftT||0).toFixed(3)});
    last=now; if(window.__TRACE.length<400) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
await new Promise(r=>setTimeout(r,6000));
await p.keyboard.up('ArrowUp');
const tr=await p.evaluate(()=>window.__TRACE);
const clean=tr.slice(3);
const d=[]; for(let i=1;i<clean.length;i++){ const s=clean[i], p0=clean[i-1];
  const dist=Math.hypot(s.x-p0.x, s.z-p0.z); const expect=(s.v/3.6)*(s.dt/1000);
  d.push({i, dt:s.dt, dist:+dist.toFixed(4), expect:+expect.toFixed(4), ratio:+(dist/Math.max(1e-6,expect)).toFixed(3), v:s.v, g:s.g, rpm:s.rpm, shiftT:s.shiftT}); }
const bad=d.filter(r=>r.ratio<0.75 || r.ratio>1.35);
const dts=d.map(r=>r.dt).sort((a,b)=>a-b);
console.log(JSON.stringify({frames:d.length, medianDt:dts[Math.floor(dts.length/2)], maxDt:dts[dts.length-1],
  badCount:bad.length, worst:bad.slice(0,12), vRange:[Math.min(...d.map(r=>r.v)),Math.max(...d.map(r=>r.v))], gears:[...new Set(d.map(r=>r.g))]},null,1));
await b.close(); srv.close();
