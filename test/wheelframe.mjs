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
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  const pos=rim.geometry.attributes.position; const v=new THREE.Vector3();
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld); const q=v.clone().project(cam);
    const sx=(q.x*0.5+0.5)*844, sy=(-q.y*0.5+0.5)*390;
    x0=Math.min(x0,sx); x1=Math.max(x1,sx); y0=Math.min(y0,sy); y1=Math.max(y1,sy); }
  const c=rim.getWorldPosition(new THREE.Vector3()); const qc=c.clone().project(cam);
  const eye=window.__truck.eye.getWorldPosition(new THREE.Vector3());
  return { crownRow:+y0.toFixed(1), bottomRow:+y1.toFixed(1), leftCol:+x0.toFixed(1), rightCol:+x1.toFixed(1),
    centreRow:+((-qc.y*0.5+0.5)*390).toFixed(1), centreCol:+((qc.x*0.5+0.5)*844).toFixed(1),
    heightPx:+(y1-y0).toFixed(1), fov:cam.fov, aspect:+cam.aspect.toFixed(3),
    distEyeRim:+eye.distanceTo(c).toFixed(3), rimWorldR:0.284 };
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
