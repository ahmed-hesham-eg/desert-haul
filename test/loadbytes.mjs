// What does a cold load actually pull, and how much of it is the same file twice?
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store','service-worker-allowed':'/'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const ctx=await b.createBrowserContext(); const p=await ctx.newPage();
await p.setCacheEnabled(false);
const per={};
p.on('response', async (r) => { const n=r.url().split('/').pop().split('?')[0]; let len=Number(r.headers()['content-length']||0);
  if(!len){ try { len=(await r.buffer()).length; } catch(_){} }
  per[n]=(per[n]||0)+len; });
const t0=Date.now();
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await new Promise(r=>setTimeout(r,1500));
const total=Object.values(per).reduce((a,b)=>a+b,0);
const dupes=Object.entries(per).filter(([k,v])=>k.endsWith('.glb')||k.endsWith('.ogg')).sort((a,b)=>b[1]-a[1]);
console.log(JSON.stringify({readyMs:Date.now()-t0, totalBytes:total, totalMB:+(total/1048576).toFixed(2),
  models:dupes.slice(0,8).map(([k,v])=>({file:k,bytes:v}))},null,1));
await b.close(); srv.close();
