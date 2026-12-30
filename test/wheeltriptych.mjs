// CENTRE / RIGHT / LEFT from the driver's seat, same camera, same light, same size.
// Two diagnostic markers ride on the wheel so the rotation is visible and measurable:
// a red dot at the rim's 12 o'clock and a white dot opposite it. Neither ships.
// Steering is driven through the game's own key handling (ArrowRight / ArrowLeft held to
// full lock), so the frames show the real input path, not a value written into the model.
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
  const THREE=window.__THREE, cab=window.__truck.cab, w=cab.wheel;
  w.updateWorldMatrix(true,false);
  const wp=new THREE.Vector3().setFromMatrixPosition(w.matrixWorld);
  const L=new THREE.PointLight(0xffffff,40,2.0,1.2); L.position.copy(wp).add(new THREE.Vector3(0,0.25,0.55)); cab.group.add(L);
  const L3=new THREE.PointLight(0xfff0dd,25,2.0,1.2); L3.position.copy(wp).add(new THREE.Vector3(0.2,-0.1,0.45)); cab.group.add(L3);
  if(window.__renderer) window.__renderer.toneMappingExposure=2.4;

  // rim centre and radius from the biggest mesh in the wheel subtree (the rim itself),
  // measured in the wheel's own frame
  const inv=new THREE.Matrix4().copy(w.matrixWorld).invert();
  const meshes=[];
  w.traverse(o=>{ if(!o.isMesh||!o.geometry) return; o.geometry.computeBoundingSphere();
    const bs=o.geometry.boundingSphere; const m=new THREE.Matrix4().multiplyMatrices(inv,o.matrixWorld);
    const c=bs.center.clone().applyMatrix4(m); const sc=new THREE.Vector3(); m.decompose(new THREE.Vector3(),new THREE.Quaternion(),sc);
    meshes.push({name:o.name||'(mesh)', r:bs.radius*Math.max(sc.x,sc.y,sc.z), c:c.toArray().map(x=>+x.toFixed(2))}); });
  meshes.sort((a,b)=>b.r-a.r);
  const rim=meshes[0];
  const ctr=new THREE.Vector3().fromArray(rim.c);
  const R=rim.r;
  const axis=new THREE.Vector3(0,0,1);
  const upW=new THREE.Vector3(0,1,0);
  const qW=new THREE.Quaternion(); w.getWorldQuaternion(qW);
  const axisW=axis.clone().applyQuaternion(qW).normalize();
  const inPlane=upW.clone().sub(axisW.clone().multiplyScalar(upW.dot(axisW))).normalize();
  const qInv=qW.clone().invert();
  const uLocal=inPlane.clone().applyQuaternion(qInv).normalize();
  const r=0.65*R;
  // markers ride the rim CENTRE, not the node origin: the node sits at the bottom of the
  // column, so orbiting it walks the markers out of frame at lock.
  const mk=(dir,col,rad)=>{ const m=new THREE.Mesh(new THREE.SphereGeometry(rad,14,14), new THREE.MeshBasicMaterial({color:col}));
    m.position.copy(ctr.clone().add(dir.clone().multiplyScalar(r))); w.add(m); return m; };
  window.__MARK={red:mk(uLocal,0xff1f3d,0.30*R*0.22), white:mk(uLocal.clone().negate(),0xffffff,0.30*R*0.22)};
  window.__RIMCTR=ctr.clone();
  return { rimMesh:rim.name, rimCentre:ctr.toArray().map(x=>+x.toFixed(2)), rimRadius:+R.toFixed(2), meshes:meshes.slice(0,4),
    axisW:axisW.toArray().map(x=>+x.toFixed(3)), uLocal:uLocal.toArray().map(x=>+x.toFixed(3)),
    markerDist:+r.toFixed(3), wheelName:w.name, wheelParent:w.parent?w.parent.name:'' };
});

const read=()=>p.evaluate(()=>{
  const THREE=window.__THREE, cab=window.__truck.cab, cam=window.__camera, w=cab.wheel;
  w.updateWorldMatrix(true,true);
  const proj=q=>{const c=q.clone().project(cam); return {x:+((c.x*0.5+0.5)*844).toFixed(1), y:+((-c.y*0.5+0.5)*390).toFixed(1)};};
  const hub=proj(window.__RIMCTR.clone().applyMatrix4(w.matrixWorld));
  const redW=new THREE.Vector3(); window.__MARK.red.getWorldPosition(redW);
  const whtW=new THREE.Vector3(); window.__MARK.white.getWorldPosition(whtW);
  const red=proj(redW), wht=proj(whtW);
  const ang=(a)=>{const dx=a.x-hub.x, dy=a.y-hub.y; return +(Math.atan2(dx,-dy)*180/Math.PI).toFixed(1);};
  return {
    wheelDeg:+(window.__STATS.wheelDeg||0).toFixed(1),          // input.steerAngle in degrees
    steerIn:+(window.__STATS.steerIn||0).toFixed(3),            // -1..1 the road wheels get
    roadDeg:+(window.__STATS.roadDeg||0).toFixed(2),
    quat: w.quaternion.toArray().map(v=>+v.toFixed(4)),
    quatEqualsBase: cab.wheelBaseQ ? w.quaternion.angleTo(cab.wheelBaseQ) < 1e-9 : null,
    hub, red, white: wht,
    redDeg: ang(red), whiteDeg: ang(wht),
    hudKnob: (()=>{ const e=document.getElementById('wheelInner'); return e? e.style.transform : null; })(),
    speed:+(window.__STATS.speed||0).toFixed(2)
  };
});

const samples=[];
const snap=async(tag)=>{const s=await read(); samples.push({tag,...s}); return s;};

// CENTRE
await new Promise(r=>setTimeout(r,400));
const centre=await snap('centre');
await p.screenshot({path:'/tmp/wc-centre.png'});

// full lock right, through the game's own key handling
const holdToLock=async(key,tag,file)=>{
  await p.keyboard.down(key);
  let s=null, i=0;
  for(;i<60;i++){ await new Promise(r=>setTimeout(r,120)); s=await snap(tag); if(Math.abs(s.steerIn)>=0.999) break; }
  await new Promise(r=>setTimeout(r,250));
  s=await snap(tag); await p.screenshot({path:file}); await p.keyboard.up(key);
  return {settled:s, iters:i};
};
const R=await holdToLock('ArrowRight','right','/tmp/wc-right.png');
await new Promise(r=>setTimeout(r,1500)); const afterR=await snap('after-right');
const Lf=await holdToLock('ArrowLeft','left','/tmp/wc-left.png');
await p.keyboard.up('ArrowLeft');
await new Promise(r=>setTimeout(r,1500)); const afterL=await snap('after-left');

const out={setup, centre, right:R.settled, rightIters:R.iters, afterRight:afterR, left:Lf.settled, leftIters:Lf.iters, afterLeft:afterL, samples};
fs.writeFileSync('/tmp/wc2.json',JSON.stringify(out,null,1));
console.log(JSON.stringify({setup, centre:{wheelDeg:centre.wheelDeg,steerIn:centre.steerIn,quatEqualsBase:centre.quatEqualsBase,redDeg:centre.redDeg,red:centre.red,hub:centre.hub,hudKnob:centre.hudKnob},
  right:{wheelDeg:R.settled.wheelDeg,steerIn:R.settled.steerIn,quat:R.settled.quat,redDeg:R.settled.redDeg,red:R.settled.red,hudKnob:R.settled.hudKnob,iters:R.iters},
  afterRight:{wheelDeg:afterR.wheelDeg,steerIn:afterR.steerIn,quatEqualsBase:afterR.quatEqualsBase},
  left:{wheelDeg:Lf.settled.wheelDeg,steerIn:Lf.settled.steerIn,quat:Lf.settled.quat,redDeg:Lf.settled.redDeg,red:Lf.settled.red,hudKnob:Lf.settled.hudKnob,iters:Lf.iters},
  afterLeft:{wheelDeg:afterL.wheelDeg,steerIn:afterL.steerIn,quatEqualsBase:afterL.quatEqualsBase}},null,1));
await b.close(); srv.close();
