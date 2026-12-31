import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
const logs=[]; p.on('console',m=>{const t=m.text(); if(/STEERINGRIM|CLEARAROUND|COWL|STACK|DOORCARD|WHEEL|matched|NOT FOUND|SKIPPED/i.test(t)) logs.push(t.slice(0,200));}); p.on('pageerror',e=>logs.push('ERR '+String(e).slice(0,160)));
await p.goto('http://127.0.0.1:'+port+'/',{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,9000));
const out=await p.evaluate(()=>{
  const t=window.__scene&&window.__scene.getObjectByName('cabTrim');
  const wp=t?new window.__THREE.Vector3():null; if(t) t.getWorldPosition(wp);
  return { local:t?{x:+t.position.x.toFixed(3),y:+t.position.y.toFixed(3),z:+t.position.z.toFixed(3)}:null,
           world:wp?{x:+wp.x.toFixed(3),y:+wp.y.toFixed(3),z:+wp.z.toFixed(3)}:null,
           children:t?t.children.length:0 };
});
console.log(JSON.stringify({...out, logs:logs.slice(0,12)},null,1));
await b.close(); srv.close();
