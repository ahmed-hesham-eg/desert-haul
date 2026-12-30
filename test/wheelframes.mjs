// Two frames from the driver's seat at full lock, cabin lit by a temporary key light.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean2';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
await p.evaluate(()=>{
  const THREE=window.__THREE, cab=window.__truck.cab;
  const w = cab.wheel; w.updateWorldMatrix(true,false);
  const wp = new THREE.Vector3().setFromMatrixPosition(w.matrixWorld);
  const L=new THREE.PointLight(0xffffff, 40, 2.0, 1.2); L.position.copy(wp).add(new THREE.Vector3(0, 0.25, 0.55)); cab.group.add(L);
  const L3=new THREE.PointLight(0xfff0dd, 25, 2.0, 1.2); L3.position.copy(wp).add(new THREE.Vector3(0.2, -0.1, 0.45)); cab.group.add(L3);
  if (window.__renderer) { window.__renderer.toneMappingExposure = 2.4; }
  
});
// hold the on-screen wheel at full lock so the GAME LOOP drives the cab wheel, not a manual tick
const lock=async(dir)=>{
  const w = await p.evaluate(() => { const r = document.getElementById('wheel').getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, R: r.width / 2 }; });
  await p.mouse.move(w.cx, w.cy - w.R * 0.8); await p.mouse.down();
  const sweep = dir > 0 ? 1 : -1;
  for (let i = 1; i <= 24; i++) { const a = -90 + sweep * 80 * i / 24; await p.mouse.move(w.cx + Math.cos(a*Math.PI/180)*w.R*0.8, w.cy + Math.sin(a*Math.PI/180)*w.R*0.8); await new Promise(r=>setTimeout(r,20)); }
  await new Promise(r=>setTimeout(r,700));
};
const read=()=>p.evaluate(()=>({ wheelQuat: window.__truck.cab.wheel.quaternion.toArray().map(v=>+v.toFixed(3)), steerDeg:+(window.__STATS.steer*57.3).toFixed(1), hudDeg:+(window.__STATS.wheelDeg||0).toFixed(1) }));
await lock(1); const right=await read(); await p.screenshot({path:'/tmp/lock-right.png'});
await p.mouse.up(); await new Promise(r=>setTimeout(r,600));
await lock(-1); const left=await read(); await p.screenshot({path:'/tmp/lock-left.png'});
await p.mouse.up();
console.log(JSON.stringify({right,left},null,1));
await b.close(); srv.close();
