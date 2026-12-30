// measurement inputs for the six-target solve: the dash-top hit, the cluster, the hub, the eye
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
const out = await p.evaluate(() => {
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390;
  const proj=(v)=>{const q=v.clone().project(cam); return [(q.x*0.5+0.5)*W, (-q.y*0.5+0.5)*H];};
  // dash top: first row down the centre column whose first hit belongs to the cab
  const isCab=(o)=>{let n=o;while(n){if(n.name==='cabInterior')return true;n=n.parent;}return false;};
  const rc=new THREE.Raycaster(); rc.far=4000; let dash=null;
  for(let pct=20;pct<=95;pct+=0.25){
    rc.setFromCamera(new THREE.Vector2(0,1-2*(pct/100)), cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    if(!h) continue;
    if(isCab(h.object)){ dash={pct:+pct.toFixed(2), point:h.point.toArray().map(v=>+v.toFixed(3)), mesh:h.object.name, dist:+h.distance.toFixed(3)}; break; }
  }
  // cluster world box
  let cw=null, cb=null;
  scene.traverse(o=>{ if(!o.isMesh||!o.geometry||!o.geometry.attributes) return; let n=o,nm=''; while(n&&!nm){nm=n.name||'';n=n.parent;}
    if(nm!=='Gauge_Faces') return;
    const bx=new THREE.Box3().setFromObject(o); const c=bx.getCenter(new THREE.Vector3());
    const pos=o.geometry.attributes.position; const v=new THREE.Vector3(); let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(let i=0;i<pos.count;i+=2){ v.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld); const s=proj(v);
      x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]); }
    cw={centre:c.toArray().map(v=>+v.toFixed(3)), min:bx.min.toArray().map(v=>+v.toFixed(3)), max:bx.max.toArray().map(v=>+v.toFixed(3))};
    cb={top:+y0.toFixed(1),bottom:+y1.toFixed(1),left:+x0.toFixed(1),right:+x1.toFixed(1)};
  });
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  const hub=rim.getWorldPosition(new THREE.Vector3());
  const pos=rim.geometry.attributes.position; const v=new THREE.Vector3();
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld); const s=proj(v);
    x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]); }
  const eye=window.__truck.eye.getWorldPosition(new THREE.Vector3());
  const tgt=window.__truck.eyeTarget.getWorldPosition(new THREE.Vector3());
  const fwd=new THREE.Vector3(); cam.getWorldDirection(fwd);
  return { fov:cam.fov, aspect:+cam.aspect.toFixed(4), camPos:cam.position.toArray().map(v=>+v.toFixed(3)),
    pitchDeg:+(Math.asin(-fwd.y)*57.29578).toFixed(3),
    eye:eye.toArray().map(v=>+v.toFixed(3)), eyeTarget:tgt.toArray().map(v=>+v.toFixed(3)),
    hub:hub.toArray().map(v=>+v.toFixed(3)), hubDist:+eye.distanceTo(hub).toFixed(4),
    rimScreen:{top:+y0.toFixed(1),bottom:+y1.toFixed(1),left:+x0.toFixed(1),right:+x1.toFixed(1)},
    dash, clusterWorld:cw, clusterScreen:cb };
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
