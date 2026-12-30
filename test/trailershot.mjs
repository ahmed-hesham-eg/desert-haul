// Trailer coupling: does a dropped trailer stay put while the tractor drives away, and does a
// pickup snap square? Numbers first, then a frame from a camera that can actually see it.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,140)));
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,600));

const tpos=()=>p.evaluate(()=>{const t=window.__truck; const m=(t.parkedTrailer|| (t.trailerPivot?t.trailerPivot.matrixWorld:null)); 
  const node = t.trailerWrap || t.trailerPivot; const pw = node? new window.__THREE.Vector3().setFromMatrixPosition(node.matrixWorld) : null;
  return {coupled:t.coupled, mass:t.mass, gear:t.gear, speed:+t.speed.toFixed(2), truck:[+t.pos.x.toFixed(2),+t.pos.z.toFixed(2)],
    trailer: pw?[+pw.x.toFixed(2),+pw.y.toFixed(2),+pw.z.toFixed(2)]:null, parked: !!t.parkedTrailer};});

const shot=async(camSpec,file)=>{
  await p.evaluate((cs)=>{
    const THREE=window.__THREE, rn=window.__renderer, sc=window.__scene;
    const cam=new THREE.PerspectiveCamera(cs.fov||45,844/390,0.1,600);
    cam.position.set(cs.pos[0],cs.pos[1],cs.pos[2]); cam.lookAt(new THREE.Vector3(cs.at[0],cs.at[1],cs.at[2]));
    cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
    if(!window.__RT){ window.__RT=new THREE.WebGLRenderTarget(844,390); window.__RT.texture.colorSpace=THREE.SRGBColorSpace; window.__BUF=new Uint8Array(844*390*4); }
    const rt=window.__RT, buf=window.__BUF;
    rn.setRenderTarget(rt); rn.render(sc,cam); rn.readRenderTargetPixels(rt,0,0,844,390,buf); rn.setRenderTarget(null);
    const c2=document.createElement('canvas'); c2.width=844; c2.height=390; const ctx=c2.getContext('2d');
    const im=ctx.createImageData(844,390);
    for(let y=0;y<390;y++){ const s=(389-y)*844*4, d=y*844*4; im.data.set(buf.subarray(s,s+844*4),d); }
    ctx.putImageData(im,0,0);
    let ov=document.getElementById('__shotbg');
    if(!ov){ ov=document.createElement('img'); ov.id='__shotbg'; ov.style.cssText='position:fixed;left:0;top:0;width:844px;height:390px;z-index:0;'; document.body.insertBefore(ov,document.body.firstChild); }
    ov.src=c2.toDataURL('image/png');
    const gcv=document.querySelector('canvas'); if(gcv) gcv.style.visibility='hidden';
  },camSpec);
  await new Promise(r=>setTimeout(r,250));
  await p.screenshot({path:file});
};

// ---- 0. a 20 m radius turn: the trailer must cut inside the tractor's line
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,3500));
await p.keyboard.down('ArrowLeft'); await new Promise(r=>setTimeout(r,2600));
const turn=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck; const node=t.trailerWrap||t.trailerPivot; node.updateWorldMatrix(true,true);
  const tp=new THREE.Vector3().setFromMatrixPosition(node.matrixWorld); const f=new THREE.Vector3(Math.sin(t.yaw),0,Math.cos(t.yaw));
  const d=new THREE.Vector3().subVectors(tp,new THREE.Vector3(t.pos.x,0,t.pos.z));
  const lateral=d.x*f.z - d.z*f.x;
  return {lateral:+lateral.toFixed(2), hinge:+(t.hinge*57.3).toFixed(1), speed:+(t.speed*3.6).toFixed(1), steer:+(t.steer*57.3).toFixed(1)};});
await shot({pos:[0,60,0], at:[0,0,0], fov:45}, '/tmp/tr-turn-top.png');
await p.keyboard.up('ArrowLeft'); await p.keyboard.up('ArrowUp');
await new Promise(r=>setTimeout(r,500));
const turnPos=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck; return {x:+t.pos.x.toFixed(1), z:+t.pos.z.toFixed(1)};});
await shot({pos:[turnPos.x+20, 26, turnPos.z+22], at:[turnPos.x, 1.5, turnPos.z], fov:50}, '/tmp/tr-turn.png');

// ---- 1. drive, drop, drive away
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,5000)); await p.keyboard.up('ArrowUp');
await new Promise(r=>setTimeout(r,300));
const before=await tpos();
const dropRes=await p.evaluate(()=>window.__truck.setCoupled(false));
const atDrop=await tpos();
const series=[];
await p.keyboard.down('ArrowUp');
for(let i=0;i<28;i++){ await new Promise(r=>setTimeout(r,220)); series.push(await tpos()); }
await p.keyboard.up('ArrowUp');
const last=series[series.length-1];
const t0=atDrop.trailer, drift=Math.max(...series.map(s=>s.trailer?Math.hypot(s.trailer[0]-t0[0], s.trailer[2]-t0[2]):0));
const travelled=Math.hypot(last.truck[0]-atDrop.truck[0], last.truck[1]-atDrop.truck[1]);
const gapToTrailer=Math.hypot(last.truck[0]-t0[0], last.truck[1]-t0[2]);
const mid=(t0[2]+last.truck[1])/2; await shot({pos:[0, 150, mid], at:[0, 0, mid], fov:45}, '/tmp/tr-top.png'); await shot({pos:[46, 12, mid], at:[0, 1.2, mid], fov:55}, '/tmp/tr-dropped.png');
await shot({pos:[0, 120, last.truck[1]], at:[0, 0, last.truck[1]], fov:45}, '/tmp/tr-trucktop.png');
const parkWorld=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck;
  const node=t.trailerWrap||t.trailerPivot; node.updateWorldMatrix(true,true);
  const v=new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
  let meshes=0, vis=0; const box=new THREE.Box3();
  node.traverse(o=>{ if(o.isMesh){ meshes++; if(o.visible && o.parent.visible!==false){ vis++; const b=new THREE.Box3().setFromObject(o); if(!b.isEmpty()) box.union(b);} } });
  const c=box.isEmpty()?null:box.getCenter(new THREE.Vector3());
  return {pivot:[+v.x.toFixed(2),+v.z.toFixed(2)], meshes, visibleMeshes:vis, visBoxCentre:c?[+c.x.toFixed(2),+c.z.toFixed(2)]:null, pivotVisible:node.visible, usingWrap:!!t.trailerWrap, parent:t.trailerPivot.parent?t.trailerPivot.parent.name:'none', childCount:t.trailerPivot.children.length};});

// stop before anything else: the pickup refuses above 2 m/s
await p.keyboard.down('s');
for(let i=0;i<40;i++){ await new Promise(r=>setTimeout(r,150)); const s2=await tpos(); if(Math.abs(s2.speed)<0.3) break; }
await p.keyboard.up('s'); await new Promise(r=>setTimeout(r,600));
const stopped=await tpos();
const parkedSeries=[]; for(let i=0;i<10;i++){ await new Promise(r=>setTimeout(r,300)); parkedSeries.push((await tpos()).trailer); }
const parkDrift=Math.max(...parkedSeries.map(t=>Math.hypot(t[0]-stopped.trailer[0], t[2]-stopped.trailer[2])));

// ---- 2. pickup from far away must be refused
const farPick=await p.evaluate(()=>window.__truck.setCoupled(true));
const afterFar=await tpos();

// ---- 3. put the tractor beside the kingpin and collect
const near=await p.evaluate(()=>{
  const t=window.__truck, pt=t.parkedTrailer;
  const px=pt.elements[12], pz=pt.elements[14];
  const HITCH=2.20;
  t.pos.set(px + Math.sin(0)*HITCH, 0, pz + Math.cos(0)*HITCH + 4.0);   // 4 m short of the kingpin
  t.yaw=0; t.speed=0; t.trailerYaw=0; t.trailerYawRate=0;
  const kx=t.pos.x - Math.sin(t.yaw)*HITCH, kz=t.pos.z - Math.cos(t.yaw)*HITCH;
  return {kx:+kx.toFixed(2), kz:+kz.toFixed(2), px:+px.toFixed(2), pz:+pz.toFixed(2), d:+Math.hypot(kx-px,kz-pz).toFixed(2)};
});
await new Promise(r=>setTimeout(r,400));
const preYaw=await p.evaluate(()=>({trailerYaw:+window.__truck.trailerYaw.toFixed(3), yaw:+window.__truck.yaw.toFixed(3)}));
const pickRes=await p.evaluate(()=>window.__truck.setCoupled(true));
await new Promise(r=>setTimeout(r,500));
const afterPick=await tpos();
const pickState=await p.evaluate(()=>({speed:+window.__truck.speed.toFixed(2)}));
const postYaw=await p.evaluate(()=>({trailerYaw:+window.__truck.trailerYaw.toFixed(3), yaw:+window.__truck.yaw.toFixed(3), mass:window.__truck.mass, gear:window.__truck.gear}));
await shot({pos:[near.px+12, 8, near.pz+20], at:[near.px, 1.2, near.pz+2], fov:50}, '/tmp/tr-picked.png');

console.log(JSON.stringify({before, dropRes, atDrop, driftMax:+drift.toFixed(3), travelled:+travelled.toFixed(2), gapToTrailer:+gapToTrailer.toFixed(2),
  turn, turnPos, stopped:{speed:stopped.speed, trailer:stopped.trailer}, parkDrift:+parkDrift.toFixed(3), pickState,
  parkWorld, t0, lastTruck:last.truck, mid:((atDrop.trailer[2]+series[series.length-1].truck[1])/2),
  farPick, afterFarCoupled:afterFar.coupled, near, preYaw, pickRes, afterPick:{coupled:afterPick.coupled,mass:afterPick.mass,trailer:afterPick.trailer}, postYaw, errs:errs.slice(0,3)},null,1));
await b.close(); srv.close();
