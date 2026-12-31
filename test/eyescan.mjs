import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1600,height:720,deviceScaleFactor:1});
const logs=[]; p.on('console',m=>logs.push(m.text().slice(0,220))); p.on('pageerror',e=>logs.push('ERR '+String(e).slice(0,200)));
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,1600));
const out = await p.evaluate(() => {
  const THREE=window.__THREE, cam=window.__camera, scene=window.__scene, T=window.__truck;
  const fwd=new THREE.Vector3(); cam.getWorldDirection(fwd);
  const pitchDeg=Math.asin(-fwd.y)*57.29578;
  const R={camPos:cam.position.toArray().map(n=>+n.toFixed(3)), fov:+cam.fov.toFixed(2),
           pitchDeg:+pitchDeg.toFixed(3), horizonPct:+(50-pitchDeg/cam.fov*100).toFixed(1),
           speed:+(T.speed||0).toFixed(3)};
  const bb=o=>{const x=new THREE.Box3().setFromObject(o);const c=x.getCenter(new THREE.Vector3());const s=x.getSize(new THREE.Vector3());
    return {c:c.toArray().map(n=>+n.toFixed(3)), s:s.toArray().map(n=>+n.toFixed(3)), vis:o.visible};};
  if(T.eye) R.eyeWorld=T.eye.getWorldPosition(new THREE.Vector3()).toArray().map(n=>+n.toFixed(3));
  if(T.eyeRig) R.eyeRigLocal={p:T.eyeRig.position.toArray().map(n=>+n.toFixed(3)), rotX:+(T.eyeRig.rotation.x*57.29578).toFixed(3)};
  const byName=n=>{const o=scene.getObjectByName(n); return o?bb(o):null;};
  R.modelWheel=byName('Object_6'); R.kitWheel=byName('steeringRim');
  // every mesh in the cabTrim group with world x extents, to find the door cards
  const cards=[]; const trim=scene.getObjectByName('cabTrim');
  if(trim) trim.traverse(o=>{ if(o.isMesh && /door|card/i.test(o.name||'')) cards.push({name:o.name, ...bb(o)}); });
  R.doorCards=cards.slice(0,6);
  if(trim) R.trimBox=bb(trim);
  const mg=scene.getObjectByName('interiorMirrorGlass'); R.mirrorGlass=mg?bb(mg):null;
  const shell=[]; const hold=T.cabKit&&T.cabKit.holder?T.cabKit.holder:null; if(hold) hold.traverse(o=>{if(o.isMesh){const b=bb(o); shell.push({n:o.name||'(unnamed)',tris:Math.round((o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)/3),s:b.s,c:b.c});}}); shell.sort((a,b)=>b.tris-a.tris); R.holderTop=shell.slice(0,6);
  return R;
});
await p.evaluate(()=>{document.querySelectorAll('#wheel, #hud, .dh-steer, #hitch, #gearsel, .panel, #panel, .topright, #topright').forEach(e=>{e.style.display='none';});});
await new Promise(r=>setTimeout(r,500));
await p.screenshot({path:'/downloads/cockpit-v99-1600.png'});
const pick=/ROOFCUT|dressed|rror|ail|arn|CABKIT dressed|MIRROR GLASS|WHEEL world|CLEARAROUND|ERR/;
console.log(JSON.stringify({measure:out, logs:logs},null,1));
await b.close(); srv.close();
