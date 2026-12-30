// The transform chain of the cockpit wheel: what axis is wheelSpin actually rotating about,
// and where is the steering column in that space?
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
const out = await p.evaluate(() => {
  const THREE = window.__THREE;
  const cab = window.__truck.cab;
  const spin = cab.wheelSpin;
  const col = cab.group.getObjectByName('SteeringColumn');
  const wheelNode = cab.group.getObjectByName('SteeringWheel');
  const chainOf = (o) => { const c = []; let n = o; while (n) { c.push((n.name || '(unnamed)') + ':' + n.type); n = n.parent; } return c; };
  const axes = (o) => { const q = o.getWorldQuaternion(new THREE.Quaternion()); return { x: new THREE.Vector3(1,0,0).applyQuaternion(q).toArray().map(v=>+v.toFixed(3)), y: new THREE.Vector3(0,1,0).applyQuaternion(q).toArray().map(v=>+v.toFixed(3)), z: new THREE.Vector3(0,0,1).applyQuaternion(q).toArray().map(v=>+v.toFixed(3)) }; };
  const res = { spinChain: chainOf(spin), columnChain: col ? chainOf(col) : null };
  if (col) { col.updateWorldMatrix(true, false); res.columnWorldAxes = axes(col); }
  if (wheelNode) { wheelNode.updateWorldMatrix(true, false); res.wheelWorldAxes = axes(wheelNode); }
  spin.updateWorldMatrix(true, false);
  // geometry: the column's longest bbox axis, in world space
  let colAxisFromGeo = null;
  if (col) { let best = null; col.traverse((o) => { if (o.isMesh && o.geometry) { o.geometry.computeBoundingBox(); const s = new THREE.Vector3(); o.geometry.boundingBox.getSize(s);
    const i = s.toArray().indexOf(Math.max(...s.toArray())); if (!best || s.getComponent(i) > best.extent) best = { axis: i, extent: +s.getComponent(i).toFixed(3), mesh: o.name }; } });
    if (best) { const m = col.getObjectByName(best.mesh) || col; m.updateWorldMatrix(true, false); const q = m.getWorldQuaternion(new THREE.Quaternion());
      const v = new THREE.Vector3(best.axis === 0 ? 1 : 0, best.axis === 1 ? 1 : 0, best.axis === 2 ? 1 : 0).applyQuaternion(q).normalize();
      colAxisFromGeo = { mesh: best.mesh, extent: best.extent, world: v.toArray().map(x=>+x.toFixed(3)) }; } }
  res.columnAxisFromGeometry = colAxisFromGeo;
  // angle between the spin node's local Z (in world) and the column axis (in world)
  const spinZWorld = new THREE.Vector3(0,0,1).applyQuaternion(spin.getWorldQuaternion(new THREE.Quaternion())).normalize();
  if (colAxisFromGeo) { const a = new THREE.Vector3().fromArray(colAxisFromGeo.world);
    res.angleSpinZvsColumnDeg = +(Math.acos(Math.min(1, Math.abs(spinZWorld.dot(a)))) * 180 / Math.PI).toFixed(1);
    res.spinZWorld = spinZWorld.toArray().map(x=>+x.toFixed(3)); }
  return res;
});
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.close();
