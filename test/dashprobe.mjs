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
await new Promise(r=>setTimeout(r,700));
const out = await p.evaluate(() => {
  const T=window.__truck, THREE=window.__THREE;
  const eye = T.eye.getWorldPosition(new THREE.Vector3());
  // every mesh in the cab interior, in world space, in the dash zone
  const rows=[];
  const cab = T.cab && T.cab.group;
  (cab||T.cabPivot).updateWorldMatrix(true,true);
  (cab||T.cabPivot).traverse(o=>{
    if(!o.isMesh) return;
    const bb=new THREE.Box3().setFromObject(o);
    if (bb.max.y < 1.5 || bb.min.y > 2.6) return;
    const sz=bb.getSize(new THREE.Vector3());
    rows.push({ n:o.name||'(mesh)', y0:+bb.min.y.toFixed(3), y1:+bb.max.y.toFixed(3), z0:+bb.min.z.toFixed(2), z1:+bb.max.z.toFixed(2), x0:+bb.min.x.toFixed(2), x1:+bb.max.x.toFixed(2), v:o.visible });
  });
  return { eye:{x:+eye.x.toFixed(3), y:+eye.y.toFixed(3), z:+eye.z.toFixed(3)}, fov: window.__CAB_FOV||31, rows: rows.slice(0,40) };
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
