// CENTRE / RIGHT / LEFT of the steering wheel, one camera, one light, one size.
// The game's own cockpit camera sits so low that the wheel's centre is below the frame and
// a rim marker leaves the picture at lock. So each frame is rendered with a camera placed on
// the driver's eye line, aimed at the wheel, and then drawn under the live HUD DOM so the
// HUD wheel appears in the same frame. Two dots ride the rim (red at 12 o'clock, white
// opposite) so the rotation is visible and measurable. The dots and the light do not ship.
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

const setup=await p.evaluate(()=>{
  const THREE=window.__THREE, cab=window.__truck.cab, w=cab.wheel, sc=window.__scene;
  w.updateWorldMatrix(true,true);
  const box=new THREE.Box3().setFromObject(w);
  const C=new THREE.Vector3(); w.getWorldPosition(C);
  const R=0.5*box.getSize(new THREE.Vector3()).length();
  window.__C=C; window.__R=R;

  // key light on the wheel, same in every frame
  const L=new THREE.PointLight(0xffffff,30,3.0,1.2); L.position.copy(C).add(new THREE.Vector3(0,0.4,0.8)); sc.add(L);
  const L2=new THREE.PointLight(0xfff0dd,18,3.0,1.2); L2.position.copy(C).add(new THREE.Vector3(0.5,-0.2,0.7)); sc.add(L2);
  if(window.__renderer){ window.__renderer.toneMappingExposure=2.2; }

  // the wheel spins about its own local Z; the markers live in the plane perpendicular to it
  const qW=new THREE.Quaternion(); w.getWorldQuaternion(qW);
  const axisW=new THREE.Vector3(0,0,1).applyQuaternion(qW).normalize();
  const upW=new THREE.Vector3(0,1,0);
  const inPlane=upW.clone().sub(axisW.clone().multiplyScalar(upW.dot(axisW))).normalize();
  window.__AXISW=axisW; window.__INPLANE=inPlane;

  const ws=new THREE.Vector3(); w.getWorldScale(ws);
  // the dots proved impossible to place without the wheel's own geometry swallowing them;
  // the rotation is measured from the pixels instead, so they are switched off
  window.__NO_DOTS=true;
  const mk=(worldPos,col,radWorld)=>{ const m=new THREE.Mesh(new THREE.SphereGeometry(radWorld/Math.max(1e-6,ws.x),16,16), new THREE.MeshBasicMaterial({color:col}));
    m.position.copy(w.worldToLocal(worldPos.clone())); m.visible=false; w.add(m); return m; };
  const r=0.86*R;
  window.__MARK={ red: mk(C.clone().add(inPlane.clone().multiplyScalar(r)), 0xff1f3d, 0.085),
                  white: mk(C.clone().sub(inPlane.clone().multiplyScalar(r)), 0xffffff, 0.07) };

  // The camera: the game's own cockpit camera, pitched down so the wheel is fully in frame.
  // Same pose in all three frames; only the steering input changes.
  const gcam=window.__camera;
  const cam=new THREE.PerspectiveCamera(gcam.fov,844/390,gcam.near,gcam.far);
  cam.position.copy(gcam.position);
  const pitchTo=(p)=>{ cam.quaternion.copy(gcam.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-p));
    cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
    const c=C.clone().project(cam); return (-c.y*0.5+0.5)*390; };
  let lo=0, hi=0.95;
  for(let i=0;i<40;i++){ const mid=(lo+hi)/2; if(pitchTo(mid)>215) lo=mid; else hi=mid; }
  const pitchUsed=pitchTo((lo+hi)/2), pv=(lo+hi)/2; pitchTo(pv);
  window.__SHOTCAM=cam;
  // marker distance in 3D chosen so the dots land ~130 px from the wheel centre on screen
  const proj1=(v)=>{const c=v.clone().project(cam); return {x:((c.x*0.5+0.5)*844), y:((-c.y*0.5+0.5)*390)};};
  const p0=proj1(C), p1=proj1(C.clone().add(inPlane.clone().multiplyScalar(0.1)));
  const pxPerUnit=Math.hypot(p1.x-p0.x,p1.y-p0.y)/0.1;
  const wantDist=118/Math.max(1e-6,pxPerUnit);
  // lift the dots off the wheel's surface toward the driver, or the wheel's own geometry
  // swallows them
  const off=axisW.clone().multiplyScalar(0.0);
  window.__MARK.red.position.copy(w.worldToLocal(C.clone().add(inPlane.clone().multiplyScalar(wantDist)).add(off)));
  window.__MARK.white.position.copy(w.worldToLocal(C.clone().sub(inPlane.clone().multiplyScalar(wantDist)).add(off)));
  const camInfo={ pitchRad:+pv.toFixed(3), hubPxY:+pitchUsed.toFixed(1), fov:cam.fov, camPos:cam.position.toArray().map(x=>+x.toFixed(2)), pxPerUnit:+pxPerUnit.toFixed(1), markerDist:+wantDist.toFixed(3),
    centrePx:{x:+p0.x.toFixed(1), y:+p0.y.toFixed(1)}, axisWorld:axisW.toArray().map(x=>+x.toFixed(3)) };
  const rt=new THREE.WebGLRenderTarget(844,390);
  rt.texture.colorSpace=THREE.SRGBColorSpace;
  window.__RT=rt; window.__BUF=new Uint8Array(844*390*4);

  return { wheelWorldCentre:C.toArray().map(x=>+x.toFixed(2)), wheelWorldRadius:+R.toFixed(2),
    inPlane:inPlane.toArray().map(x=>+x.toFixed(3)), ...camInfo };
});

const capture=()=>p.evaluate(()=>{
  const THREE=window.__THREE, rn=window.__renderer, sc=window.__scene, cam=window.__SHOTCAM, rt=window.__RT, buf=window.__BUF;
  const cab=window.__truck.cab, w=cab.wheel;
  w.updateWorldMatrix(true,true);
  rn.setRenderTarget(rt); rn.render(sc,cam); rn.readRenderTargetPixels(rt,0,0,844,390,buf); rn.setRenderTarget(null);
  const c2=document.createElement('canvas'); c2.width=844; c2.height=390;
  const ctx=c2.getContext('2d'); const im=ctx.createImageData(844,390);
  for(let y=0;y<390;y++){ const s=(389-y)*844*4, d=y*844*4; im.data.set(buf.subarray(s,s+844*4),d); }
  ctx.putImageData(im,0,0);
  let ov=document.getElementById('__shotbg');
  if(!ov){ ov=document.createElement('img'); ov.id='__shotbg';
    ov.style.cssText='position:fixed;left:0;top:0;width:844px;height:390px;z-index:0;';
    document.body.insertBefore(ov, document.body.firstChild); }
  ov.src=c2.toDataURL('image/png');
  // the live canvas paints above anything inserted before it: hide it so the frame under
  // test is the one this camera rendered, with the HUD DOM still on top.
  const gcv=document.querySelector('canvas'); if(gcv) gcv.style.visibility='hidden';

  // screen positions through the shot camera
  const proj=v=>{const c=v.clone().project(cam); return {x:+((c.x*0.5+0.5)*844).toFixed(1), y:+((-c.y*0.5+0.5)*390).toFixed(1)};};
  const hub=proj(window.__C);
  const redW=new THREE.Vector3(); window.__MARK.red.getWorldPosition(redW);
  const whtW=new THREE.Vector3(); window.__MARK.white.getWorldPosition(whtW);
  const red=proj(redW), wht=proj(whtW);
  const ang=a=>{const dx=a.x-hub.x, dy=a.y-hub.y; return +(Math.atan2(dx,-dy)*180/Math.PI).toFixed(1);};
  return { wheelDeg:+(window.__STATS.wheelDeg||0).toFixed(1), steerIn:+(window.__STATS.steerIn||0).toFixed(3),
    roadDeg:+(window.__STATS.roadDeg||0).toFixed(2), speed:+(window.__STATS.speed||0).toFixed(2),
    quat:w.quaternion.toArray().map(v=>+v.toFixed(4)),
    quatEqualsBase: cab.wheelBaseQ ? w.quaternion.angleTo(cab.wheelBaseQ)<1e-9 : null,
    hub, red, white:wht, redDeg:ang(red), whiteDeg:ang(wht),
    hudKnob:(()=>{const e=document.getElementById('wheelInner'); return e?e.style.transform:null;})() };
});

const shot=async(tag,file)=>{
  const s=await capture();
  await new Promise(r=>setTimeout(r,180));
  const s2=await capture();                       // second render after the overlay exists
  await p.screenshot({path:file});
  return {...s2, tag};
};

const out={setup};
out.centre=await shot('centre','/tmp/wc-centre.png');
await p.keyboard.down('ArrowRight');
for(let i=0;i<70;i++){ await new Promise(r=>setTimeout(r,100)); const s=await p.evaluate(()=>Math.abs(window.__STATS.steerIn||0)); if(s>=0.999) break; }
await new Promise(r=>setTimeout(r,300));
out.right=await shot('right','/tmp/wc-right.png');
await p.keyboard.up('ArrowRight'); await new Promise(r=>setTimeout(r,1600));
out.afterRight=await capture();
await p.keyboard.down('ArrowLeft');
for(let i=0;i<70;i++){ await new Promise(r=>setTimeout(r,100)); const s=await p.evaluate(()=>Math.abs(window.__STATS.steerIn||0)); if(s>=0.999) break; }
await new Promise(r=>setTimeout(r,300));
out.left=await shot('left','/tmp/wc-left.png');
await p.keyboard.up('ArrowLeft'); await new Promise(r=>setTimeout(r,1600));
out.afterLeft=await capture();
fs.writeFileSync('/tmp/wc3.json',JSON.stringify(out,null,1));
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
