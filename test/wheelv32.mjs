// The drawn wheels must carry the SAME Ackermann pair the hidden semi.glb wheels carry,
// and must not double it through an animated child. Full lock, measured, then photographed.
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
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,800));

const read = () => p.evaluate(() => {
  const T = window.__truck, D = 57.29578;
  const rows = [];
  const semi = T.wheels || [];
  for (const w of semi) if (w.steer) rows.push({ set: 'semi', name: w.node.name || '(node)', steerDeg: +(w.node.rotation.y * D).toFixed(2) });
  for (const w of (T.scaniaWheels || [])) rows.push({ set: 'drawn', name: w.pivot.name || '(node)', steerDeg: +(w.pivot.rotation.y * D).toFixed(2), children: w.pivot.children.length });
  return { roadDeg: +(T.steer * D).toFixed(2), lockDeg: +(T.steerLock * D).toFixed(2), steerIn: window.__STATS.steerIn, kmh: +(Math.abs(T.speed)*3.6).toFixed(2), rows };
});
const out = {};
out.centre = await read();
// full lock, through the game's own key path
await p.keyboard.down('ArrowRight'); await new Promise(r=>setTimeout(r,16000)); await p.keyboard.up('ArrowRight');
await new Promise(r=>setTimeout(r,400));
out.lockRight = await read();
out.childRotations = await p.evaluate(() => {
  const T = window.__truck, D = 57.29578, res = [];
  for (const w of (T.scaniaWheels || [])) {
    if (!w.steer) continue;
    const kids = [];
    w.pivot.traverse(o => { if (o === w.pivot) return; if (Math.abs(o.rotation.y) > 1e-6) kids.push({ n: o.name || '(unnamed)', yDeg: +(o.rotation.y * D).toFixed(2) }); });
    res.push({ wheel: w.pivot.name, animatedChildren: kids });
  }
  return res;
});
// chase, full lock
await p.screenshot({ path: '/downloads/v32-lock-chase.png' });
// side and front-close, camera placed by hand
await p.evaluate(() => window.__setCam(6.2, 1.15, 1.4, 0.2, 0.85, 2.0));
await new Promise(r=>setTimeout(r,600));
await p.screenshot({ path: '/downloads/v32-lock-side.png' });
await p.evaluate(() => window.__setCam(2.6, 1.35, 7.4, 0.6, 0.75, 1.6));
await new Promise(r=>setTimeout(r,600));
await p.screenshot({ path: '/downloads/v32-lock-front.png' });
await p.evaluate(() => window.__setCam(-4.8, 1.1, 4.6, 0.0, 0.8, 2.0));
await new Promise(r=>setTimeout(r,600));
await p.screenshot({ path: '/downloads/v32-lock-frontleft.png' });
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.close();
