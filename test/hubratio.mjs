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
const out = await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene; scene.updateMatrixWorld(true);
  let rim=null, w2=null;
  scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  scene.traverse(o=>{ if(!w2 && o.name==='SteeringWheel' && o.parent && o.parent.name==='wheelSpin') w2=o; });
  const inv=new THREE.Matrix4().copy(w2.matrixWorld).invert();
  const v=new THREE.Vector3(); const rad=[];
  w2.traverse(o=>{ if(!o.isMesh||!o.geometry||!o.geometry.attributes) return;
    const m=new THREE.Matrix4().multiplyMatrices(inv,o.matrixWorld); const pos=o.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(m); rad.push(Math.hypot(v.x,v.y)); } });
  const maxR=Math.max(...rad);
  // vertex density per 0.02 of radius: a solid hub is dense, spokes are sparse
  const bins=new Array(30).fill(0);
  for(const r of rad){ const k=Math.min(29, Math.floor(r/maxR*30)); bins[k]++; }
  // the rim's own material
  const rm=rim.material;
  return { maxR:+maxR.toFixed(3), bins, verts:rad.length,
    rimMat:{ type:rm.type, colour:[+rm.color.r.toFixed(3),+rm.color.g.toFixed(3),+rm.color.b.toFixed(3)], rough:rm.roughness, metal:rm.metalness, lit: rm.type !== 'MeshBasicMaterial' } };
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
