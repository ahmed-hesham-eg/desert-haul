// How wide is the brake band actually drawn? Compare its lateral extent with ROAD_W.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage();
await p.setViewport({width:844,height:390,deviceScaleFactor:1});
await p.goto(`http://127.0.0.1:${port}/index.html?track=1`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const out = await p.evaluate(() => {
  const THREE = window.__THREE;
  const bands = [];
  window.__scene.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.material || !o.material.color) return;
    const hex = o.material.color.getHexString();
    if (hex !== 'e8dcc0' && hex !== 'd8c9a6') return;
    o.updateWorldMatrix(true, false);
    const pos = o.geometry.attributes.position;
    const v = new THREE.Vector3();
    const pts = [];
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); pts.push([+v.x.toFixed(3), +v.z.toFixed(3)]); }
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const [x, z] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    bands.push({ hex, y: +o.position.y.toFixed(3), spanX: +(maxX - minX).toFixed(3), spanZ: +(maxZ - minZ).toFixed(3),
      diag: +Math.hypot(maxX - minX, maxZ - minZ).toFixed(3), corners: pts.length });
  });
  return { bands };
});
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.close();
