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
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,1200));
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, cam=window.__camera, m=window.__truck.mirrors;
  const W=844,H=390;
  const proj=(v)=>{const q=v.clone().project(cam);return [Math.round((q.x*0.5+0.5)*W), Math.round((-q.y*0.5+0.5)*H), +q.z.toFixed(2)];};
  const rows=[];
  for (const h of m.heads) {
    const wp = new THREE.Vector3(h.x, h.glassY, h.z);
    // heads are in model space
    const w = wp.clone().applyMatrix4(window.__truck.model.matrixWorld);
    rows.push({local:[+h.x.toFixed(2),+h.glassY.toFixed(2),+h.z.toFixed(2)], world:w.toArray().map(v=>+v.toFixed(2)), screen:proj(w)});
  }
  return {rows, eye: cam.position.toArray().map(v=>+v.toFixed(2)), fov: cam.fov, aspect: +cam.aspect.toFixed(2)};
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
