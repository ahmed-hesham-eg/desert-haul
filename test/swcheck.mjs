import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store','service-worker-allowed':'/'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const ctx=await b.createBrowserContext(); const p=await ctx.newPage();
const misses=[]; p.on('response',r=>{if(r.status()>=400)misses.push(r.status()+' '+r.url().split('/').pop());});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'load',timeout:60000});
const out = await p.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready.catch((e) => ({ error: e.message }));
  const keys = await caches.keys();
  let cached = [];
  for (const k of keys) { const c = await caches.open(k); cached = (await c.keys()).map((r) => r.url.split('/').pop()); }
  return { scope: reg && reg.scope ? reg.scope.split('/').slice(-2).join('/') : null,
    controller: !!navigator.serviceWorker.controller, caches: keys, cachedCount: cached.length,
    hasRelease: cached.includes('brake-air-release.ogg'), hasSqueal: cached.includes('brake-squeal-loop.ogg'),
    hasWind: cached.includes('wind-hiss-loop.ogg'), hasAirOgg: cached.includes('air.ogg'),
    hasCabInterior: cached.includes('cab-interior.glb') };
});
console.log(JSON.stringify({...out, httpMisses: misses.slice(0,5)},null,1));
await b.close(); srv.close();
