import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1600,height:720,deviceScaleFactor:1});
const logs=[]; p.on('console',m=>logs.push(m.text().slice(0,200))); p.on('pageerror',e=>logs.push('ERR '+String(e).slice(0,200)));
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c');
await new Promise(r=>setTimeout(r,1500));
const out = await p.evaluate(() => {
  const THREE=window.__THREE, cam=window.__camera, scene=window.__scene, T=window.__truck;
  const fwd=new THREE.Vector3(); cam.getWorldDirection(fwd);
  const pitchDeg = Math.asin(-fwd.y)*57.29578;
  const horizonPct = 50 - (pitchDeg/cam.fov)*100;
  const box=new THREE.Box3(), v=new THREE.Vector3();
  const res={fov:+cam.fov.toFixed(2), pitchDeg:+pitchDeg.toFixed(3), horizonPct:+horizonPct.toFixed(1),
             eye:cam.position.toArray().map(n=>+n.toFixed(3)), speed:+(T.speed||0).toFixed(3)};
  // the kit wheel: steeringRim and anything named wheel under cabTrim
  const found=[];
  scene.traverse(o=>{ if(!o.isMesh) return; if(/steering|rim|wheel/i.test(o.name||'')) {
    const bb=new THREE.Box3().setFromObject(o); const s=bb.getSize(new THREE.Vector3()); const c=bb.getCenter(new THREE.Vector3());
    found.push({name:o.name, vis:o.visible, parentVis:(()=>{let n=o.parent;while(n){if(!n.visible)return false;n=n.parent}return true})(),
      size:s.toArray().map(n=>+n.toFixed(3)), centre:c.toArray().map(n=>+n.toFixed(3))}); } });
  res.wheelish=found.slice(0,12);
  // the mirror glass, world, by name
  const mg=scene.getObjectByName('interiorMirrorGlass');
  if(mg){ const bb=new THREE.Box3().setFromObject(mg); const c=bb.getCenter(new THREE.Vector3()); const s=bb.getSize(new THREE.Vector3());
    res.mirrorGlass={centre:c.toArray().map(n=>+n.toFixed(3)), size:s.toArray().map(n=>+n.toFixed(3)), vis:mg.visible}; }
  // cab shell candidates for the roof cut: biggest meshes under the cab holder
  const cab=scene.getObjectByName('cabInterior')||null;
  const meshes=[];
  (cab||scene).traverse(o=>{ if(!o.isMesh) return; const bb=new THREE.Box3().setFromObject(o); const s=bb.getSize(new THREE.Vector3());
    meshes.push({name:o.name||'(unnamed)', tris:+(o.geometry.index?o.geometry.index.count/3:o.geometry.attributes.position.count/3).toFixed(0),
      size:s.toArray().map(n=>+n.toFixed(2))}); });
  meshes.sort((a,b)=>b.tris-a.tris);
  res.cabTop=meshes.slice(0,10);
  res.cabMeshCount=meshes.length;
  res.bodyNamed=meshes.filter(m=>/body/i.test(m.name)).map(m=>m.name);
  return res;
});
await p.evaluate(() => { document.querySelectorAll('#wheel, #hud, .dh-steer, #hitch, #gearsel, .panel, #panel, .topright, #topright').forEach(e => { e.style.display = 'none'; }); });
await new Promise(r=>setTimeout(r,500));
await p.screenshot({path:'/downloads/cockpit-v84-rest-1600.png'});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
