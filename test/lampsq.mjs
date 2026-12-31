import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:2});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,2500));
await p.evaluate(()=>{ const w=window.__world; if(w&&w.timeOfDay) w.timeOfDay.set('night',{instant:true}); });
await new Promise(r=>setTimeout(r,1500));
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, w=window.__world, cam=window.__camera, T=window.__truck, scene=window.__scene;
  const tr=w.traffic; const W=844,H=390;
  const proj=(v)=>{const q=v.clone().project(cam);return [Math.round((q.x*0.5+0.5)*W), Math.round((-q.y*0.5+0.5)*H), +q.z.toFixed(3)];};
  // lamp meshes
  const meshes=[]; scene.traverse(o=>{ if(o.isInstancedMesh) meshes.push({name:o.name||o.type, count:o.count, parent:(o.parent&&o.parent.name)||''}); });
  // nearest ahead
  let best=null;
  for (const bd of tr.bodies) {
    let d = bd.s - T.roadZ; if (d < 0) d += 2000;
    if (d > 5 && d < 400 && (!best || d < best.d)) { best={d, body:bd.kind, lat:+bd.lat.toFixed(2), s:bd.s}; }
  }
  // project every instance of every traffic mesh, take the nearest ahead
  const m4=new THREE.Matrix4(), v3=new THREE.Vector3(); const near=[];
  scene.traverse(o=>{ if(!o.isInstancedMesh) return; for(let i=0;i<o.count;i++){ o.getMatrixAt(i,m4); v3.setFromMatrixPosition(m4); v3.applyMatrix4(o.matrixWorld); const sp=proj(v3); if(sp[0]!==null && sp[0]>0 && sp[0]<W && sp[1]>0 && sp[1]<H) near.push({mesh:o.name||o.type, i, screen:sp}); } });
  return {lampMeshes: meshes, nearest: best, onScreen: near.slice(0,8), calls: window.__renderer.info.render.calls, tris: window.__renderer.info.render.triangles};
});
console.log(JSON.stringify(out));
await p.screenshot({path:'/downloads/v70-night-traffic.png'});
await b.close(); srv.close();
