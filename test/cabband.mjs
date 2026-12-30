// vertex-height histogram of the cab shell, to find a clean band above the windows
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,500));
const out = await p.evaluate(() => {
  const T=window.__truck, THREE=window.__THREE;
  const res={};
  for (const nm of ['Object_13','Object_14','Object_15']) {
    const o = T.scaniaBody.getObjectByName(nm);
    if (!o) continue;
    o.updateWorldMatrix(true,false);
    const pos = o.geometry.attributes.position;
    const v = new THREE.Vector3();
    const bands = {}; let maxY = -1e9;
    for (let i=0;i<pos.count;i++){
      v.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);
      maxY = Math.max(maxY, v.y);
      const k = (Math.floor(v.y*20)/20).toFixed(2);
      bands[k] = (bands[k]||0)+1;
    }
    const keys = Object.keys(bands).map(Number).sort((a,b)=>a-b).filter(k=>k>=2.6);
    res[nm] = { maxY:+maxY.toFixed(3), verts: pos.count, bands: keys.map(k=>[k.toFixed(2), bands[k.toFixed(2)]]) };
  }
  return res;
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
