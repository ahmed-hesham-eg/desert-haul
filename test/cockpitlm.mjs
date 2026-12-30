// the two landmarks, measured: horizon from the pitch, dash top by raycast row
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
  const THREE=window.__THREE, cam=window.__camera, scene=window.__scene;
  const rc=new THREE.Raycaster(); rc.far=4000;
  const isCab = (o)=>{ let n=o; while(n){ if(n.name==='cabInterior') return true; n=n.parent; } return false; };
  let dashTop=null, wheelTop=null;
  for (let pct=20; pct<=95; pct+=0.25) {
    const ndcY = 1 - 2*(pct/100);
    rc.setFromCamera(new THREE.Vector2(0, ndcY), cam);
    const hits = rc.intersectObjects(scene.children, true).filter(h=>h.object.visible);
    if (!hits.length) continue;
    const h0=hits[0];
    if (!dashTop && isCab(h0.object)) dashTop = { pct:+pct.toFixed(2), mesh:h0.object.name, dist:+h0.distance.toFixed(2) };
    if (!wheelTop && /SteeringWheel/.test((function(o){let n=o;while(n){if(/SteeringWheel/.test(n.name||''))return n.name;n=n.parent;}return '';})(h0.object)||'')) { wheelTop={pct:+pct.toFixed(2), mesh:h0.object.name}; }
  }
  // the horizon is exact from the pitch: fraction = 50 - pitch/vFov*100
  const T=window.__truck;
  const rigQ=new THREE.Quaternion(); (T.eyeRig||T.cabPivot).getWorldQuaternion(rigQ);
  const fwd=new THREE.Vector3(); cam.getWorldDirection(fwd);
  const pitchDeg = Math.asin(-fwd.y)*57.29578;
  const horizon = 50 - (pitchDeg/cam.fov)*100;
  return { fov:cam.fov, pitchDeg:+pitchDeg.toFixed(2), horizonPct:+horizon.toFixed(1), dashTop, wheelTop, eyeY:+T.eye.getWorldPosition(new THREE.Vector3()).y.toFixed(3) };
});
// the HUD is DOM and sits over the 3D: hide it before measuring, or every scan reads the dials
await p.evaluate(() => { document.querySelectorAll('#wheel, #hud, .dh-steer, #hitch, #gearsel, .panel, #panel, .topright, #topright').forEach(e => { e.style.display = 'none'; }); });
await new Promise(r=>setTimeout(r,400));
await p.screenshot({path:'/downloads/cockpit-nohud.png'});
await p.evaluate(() => { document.querySelectorAll('#wheel, #hud, .dh-steer, #hitch, #gearsel, .panel, #panel, .topright, #topright').forEach(e => { e.style.display = ''; }); });
await new Promise(r=>setTimeout(r,300));
await p.screenshot({path:'/downloads/cockpit-candidate.png'});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
