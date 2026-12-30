// plan only: classify the wheel's turning triangles by radius and axial position, and show what
// removing the front pad would look like - nothing is written to the source.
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
const plan = await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene; scene.updateMatrixWorld(true);
  let w2=null; scene.traverse(o=>{ if(!w2 && o.name==='SteeringWheel' && o.parent && o.parent.name==='wheelSpin') w2=o; });
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  const inv=new THREE.Matrix4().copy(w2.matrixWorld).invert();
  const cRim=new THREE.Vector3(); rim.getWorldPosition(cRim); cRim.applyMatrix4(inv);
  const R=rim.geometry.parameters.radius;
  const axis=new THREE.Vector3(0,0,1);   // the torus lies in the node's XY plane
  const out=[];
  w2.traverse(o=>{
    if(!o.isMesh||!o.geometry||!o.geometry.attributes||!o.geometry.attributes.position) return;
    const m=new THREE.Matrix4().multiplyMatrices(inv,o.matrixWorld);
    const g=o.geometry, pos=g.attributes.position, idx=g.index;
    const n = idx? idx.count/3 : pos.count/3;
    const v=new THREE.Vector3();
    let inBand=0, frontPad=0, bandFront=0;
    for(let t=0;t<n;t++){
      const c=new THREE.Vector3();
      for(let k=0;k<3;k++){ const i= idx? idx.getX(t*3+k) : t*3+k; v.fromBufferAttribute(pos,i).applyMatrix4(m); c.add(v); }
      c.multiplyScalar(1/3);
      const rel=c.clone().sub(cRim);
      const r=Math.hypot(rel.x,rel.y);
      const a=rel.dot(axis);
      const inRing = r>0.30*R && r<0.88*R;
      if(inRing) inBand++;
      if(inRing && a>0.0) { frontPad++; }
      if(inRing && a>-0.02) bandFront++;
    }
    out.push({ mesh:o.name, tris:n, inBand, frontPad, bandFront });
  });
  return { R:+R.toFixed(3), rimCentreInNode:cRim.toArray().map(v=>+v.toFixed(3)), meshes:out };
});
console.log(JSON.stringify(plan,null,1));
await b.close(); srv.close();
