// leaf-mesh boxes only, named: no group boxes, no mirrors in the body figures
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,500));
const out = await p.evaluate(() => {
  const T=window.__truck, THREE=window.__THREE, r3=(x)=>+x.toFixed(3);
  const leaf=(o)=>{ o.updateWorldMatrix(true,true); const bb=new THREE.Box3().setFromObject(o); return {z0:r3(bb.min.z),z1:r3(bb.max.z),y0:r3(bb.min.y),y1:r3(bb.max.y),x0:r3(bb.min.x),x1:r3(bb.max.x),mesh:o.isMesh}; };
  const find=(n)=>{ const o=T.scaniaBody.getObjectByName(n); return o?leaf(o):null; };
  const tr = T.trailerWrap; tr.updateWorldMatrix(true,true);
  const tb = new THREE.Box3().setFromObject(tr);
  // trailer body only: the largest mesh in the trailer, by box height
  let best=null; tr.traverse(o=>{ if(!o.isMesh) return; const bb=new THREE.Box3().setFromObject(o); const s=bb.getSize(new THREE.Vector3()); if(!best||s.z>best.sz) best={o,bb,sz:s.z}; });
  return {
    nose_Object_14: find('Object_14'), cabRear_Object_15: find('Object_15'), cabShell_Object_13: find('Object_13'),
    chassis_Object_16: find('Object_16'), chassis_Object_17: find('Object_17'),
    mirrorL_Object_7: find('Object_7'), mirrorR_Object_2: find('Object_2'),
    trailerAll: {z0:r3(tb.min.z),z1:r3(tb.max.z),y0:r3(tb.min.y),y1:r3(tb.max.y),x0:r3(tb.min.x),x1:r3(tb.max.x)},
    trailerBiggestMesh: best?{z0:r3(best.bb.min.z),z1:r3(best.bb.max.z),y0:r3(best.bb.min.y),y1:r3(best.bb.max.y),x0:r3(best.bb.min.x),x1:r3(best.bb.max.x),len:r3(best.sz)}:null,
    truckZ: r3(T.pos.z), hitchBack: -1,
  };
});
await p.evaluate(() => { const T=window.__truck; window.__setCam(T.pos.x+9.5, 1.9, T.pos.z-2.0, T.pos.x, 1.6, T.pos.z-2.0); });
await new Promise(r=>setTimeout(r,700)); await p.screenshot({path:'/downloads/geom-side-v34.png'});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
