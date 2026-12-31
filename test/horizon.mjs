import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1280,height:720,deviceScaleFactor:1});
const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,140)));
await p.goto('http://127.0.0.1:'+port+'/',{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,8000));
// start driving, switch to cockpit
await p.evaluate(()=>{ const s=document.getElementById('start'); if(s) s.click(); });
await new Promise(r=>setTimeout(r,1500));
await p.evaluate(()=>{ const b=document.querySelector('#panel [data-cam="cockpit"]'); if(b) b.click(); });
await new Promise(r=>setTimeout(r,2500));
const out=await p.evaluate(()=>{
  const T=window.__THREE, cam=window.__camera, S=window.__scene;
  const rc=new T.Raycaster();
  const H=window.innerHeight, W=window.innerWidth;
  const rows=[];
  for(let y=0;y<H;y+=4){
    const ndc=new T.Vector2(0, -((y+0.5)/H)*2+1);
    rc.setFromCamera(ndc, cam);
    const hits=rc.intersectObjects(S.children, true).filter(h=>h.object.visible);
    const h=hits[0];
    rows.push([y, h? (h.object.name||h.object.type): 'none', h? +h.distance.toFixed(0):null]);
  }
  // horizon = first row where the hit distance jumps beyond 3000 (sky dome) after having been ground
  let horizon=null;
  for(let i=0;i<rows.length;i++){ const r=rows[i]; if(r[2]!==null&&r[2]<2500){ horizon=r[0]; break; } }
  return {W,H,horizon, horizonPct: horizon!==null? +(horizon/H*100).toFixed(1):null, sample: rows.slice(0,40).filter((r,i)=>i%4===0)};
});
console.log(JSON.stringify({...out, errs:errs.slice(0,2)},null,1));
await b.close(); srv.close();
