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
await new Promise(r=>setTimeout(r,1500));
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, T=window.__truck, scene=window.__scene; scene.updateMatrixWorld(true);
  const rows=[]; const bb=new THREE.Box3();
  scene.traverse(o=>{ if(o.isMesh && /lamp|cluster|marker|brake|head/i.test(o.name||'')){ const w=o.getWorldPosition(new THREE.Vector3()); const b=new THREE.Box3().setFromObject(o); bb.union(b); rows.push([o.name, w.toArray().map(v=>+v.toFixed(2)), +b.min.z.toFixed(2), +b.max.z.toFixed(2), +b.min.y.toFixed(2), +b.max.y.toFixed(2), +b.min.x.toFixed(2), +b.max.x.toFixed(2)]); } });
  const tw=T.trailerWrap; let tb=null;
  if(tw){ const b2=new THREE.Box3().setFromObject(tw); tb={min:b2.min.toArray().map(v=>+v.toFixed(2)), max:b2.max.toArray().map(v=>+v.toFixed(2))}; }
  return {rows, trailer:tb, truckPos:T.pos.toArray().map(v=>+v.toFixed(2))};
});
for (const r of out.rows) console.log(r[0].padEnd(22), 'z', r[2], '..', r[3], ' y', r[4], '..', r[5], ' x', r[6], '..', r[7]);
console.log('trailer z', out.trailer.min[2], '..', out.trailer.max[2], ' y', out.trailer.min[1], '..', out.trailer.max[1]);
await b.close(); srv.close();
