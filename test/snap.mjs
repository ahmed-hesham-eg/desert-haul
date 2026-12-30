// Drop the trailer, drive to ~8 m short and off to one side, hook, then measure where the
// drawn trailer sits relative to the fifth wheel.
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
await new Promise(r=>setTimeout(r,500));
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,4000)); await p.keyboard.up('ArrowUp');
await p.keyboard.down('s'); for(let i=0;i<30;i++){ await new Promise(r=>setTimeout(r,150)); const v=await p.evaluate(()=>Math.abs(window.__truck.speed)); if(v<0.2) break; } await p.keyboard.up('s');
const drop=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck; const n=t.trailerWrap; const ok=t.setCoupled(false); n.updateWorldMatrix(true,true);
  const v=new THREE.Vector3().setFromMatrixPosition(n.matrixWorld); return {ok, coupled:t.coupled, pos:[+v.x.toFixed(2),+v.z.toFixed(2)]};});
// place the tractor 8 m short and 3 m off to one side, facing away, then hook
const place=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck; const pt=t.parkedTrailer; const px=pt.elements[12], pz=pt.elements[14];
  const H=2.20; t.pos.set(px+3.0, 0, pz+H+8.0); t.yaw=0; t.speed=0; t.trailerYaw=0; t.trailerYawRate=0; t.dl.v=0;
  const kx=t.pos.x-Math.sin(t.yaw)*H, kz=t.pos.z-Math.cos(t.yaw)*H; return {gap:+Math.hypot(kx-px,kz-pz).toFixed(2), lateral:+3.0};});
await new Promise(r=>setTimeout(r,400));
const before=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck; const n=t.trailerWrap; n.updateWorldMatrix(true,true);
  const v=new THREE.Vector3().setFromMatrixPosition(n.matrixWorld); const H=2.20; const kx=t.pos.x-Math.sin(t.yaw)*H, kz=t.pos.z-Math.cos(t.yaw)*H;
  return {trailer:[+v.x.toFixed(2),+v.z.toFixed(2)], kingpin:[+kx.toFixed(2),+kz.toFixed(2)], offset:+Math.hypot(v.x-kx, v.z-kz).toFixed(2)};});
const hook=await p.evaluate(()=>{const t=window.__truck; const ok=t.setCoupled(true); return {ok, coupled:t.coupled, mass:t.mass, trailerYaw:+t.trailerYaw.toFixed(3), yaw:+t.yaw.toFixed(3)};});
await new Promise(r=>setTimeout(r,500));
const after=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck; const n=t.trailerWrap; n.updateWorldMatrix(true,true);
  const v=new THREE.Vector3().setFromMatrixPosition(n.matrixWorld); const H=2.20; const kx=t.pos.x-Math.sin(t.yaw)*H, kz=t.pos.z-Math.cos(t.yaw)*H;
  const q=new THREE.Quaternion(); n.getWorldQuaternion(q); const yawW=Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.y*q.y+q.x*q.x));
  return {trailer:[+v.x.toFixed(2),+v.z.toFixed(2)], kingpin:[+kx.toFixed(2),+kz.toFixed(2)], offset:+Math.hypot(v.x-kx, v.z-kz).toFixed(2),
    trailerWorldYawDeg:+(yawW*57.2958).toFixed(2), truckYawDeg:+(t.yaw*57.2958).toFixed(2), mass:t.mass};});
await p.screenshot({path:'/tmp/snap-after.png'});
console.log(JSON.stringify({drop, place, before, hook, after},null,1));
await b.close(); srv.close();
