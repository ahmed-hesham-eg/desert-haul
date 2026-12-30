// world-space boxes of the drawn rig, for the geometry table: ours vs real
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
await new Promise(r=>setTimeout(r,600));
const out = await p.evaluate(() => {
  const T=window.__truck, THREE=window.__THREE, r3=(x)=>+x.toFixed(3);
  const box=(o)=>{ if(!o) return null; o.updateWorldMatrix(true,true); const bb=new THREE.Box3().setFromObject(o); return {z0:r3(bb.min.z),z1:r3(bb.max.z),y0:r3(bb.min.y),y1:r3(bb.max.y),x0:r3(bb.min.x),x1:r3(bb.max.x)}; };
  const wpos=(o)=>{ if(!o) return null; const v=new THREE.Vector3(); o.getWorldPosition(v); return {x:r3(v.x),y:r3(v.y),z:r3(v.z)}; };
  const fw = T.scaniaWheels.filter(w=>w.steer), rw = T.scaniaWheels.filter(w=>!w.steer);
  const tw = [];
  if (T.trailerWrap) T.trailerWrap.traverse(o=>{ if(/wheel/i.test(o.name||'') && o.isMesh) tw.push(o); });
  return {
    truckPos: wpos(T.pos ? {getWorldPosition:(v)=>v.copy(T.pos)} : null),
    scaniaBody: box(T.scaniaBody),
    cab: box(T.cab && T.cab.group),
    cabPivot: box(T.cabPivot),
    trailer: box(T.trailerWrap || T.trailerPivot),
    frontAxle: fw.map(w=>wpos(w.pivot)),
    rearAxle: rw.map(w=>wpos(w.pivot)),
    hitchBack: T.constructor.HITCH_BACK, 
    trailerWheels: tw.length,
    visible: (function(){ const res=[]; const walk=(o,d)=>{ if(!o) return; if(/wheel_(FL|FR|RL|RR)|semi-truck/.test(o.name||'')) res.push({n:o.name, vis:o.visible}); o.children.forEach(c=>walk(c,d+1)); }; walk(window.__scene,0); return res; })(),
  };
});
// side-on frame, same angle as the reference: camera square to the rig's left flank
await p.evaluate(() => { const T=window.__truck; window.__setCam(T.pos.x+9.5, 1.9, T.pos.z-2.0, T.pos.x, 1.6, T.pos.z-2.0); });
await new Promise(r=>setTimeout(r,700));
await p.screenshot({path:'/downloads/geom-side-after.png'});
await p.evaluate(() => { const T=window.__truck; window.__setCam(T.pos.x+6.0, 2.6, T.pos.z-9.5, T.pos.x, 1.4, T.pos.z-2.0); });
await new Promise(r=>setTimeout(r,700));
await p.screenshot({path:'/downloads/geom-rear-after.png'});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
