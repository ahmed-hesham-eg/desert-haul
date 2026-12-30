// The Bobtail / 40 t toggle: does it set the mass, reset, recompute the traction limit, and
// reach the CSV as a column?
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean2';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html?csv=1`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.evaluate(()=>{document.getElementById('settingsBtn').click();});
await new Promise(r=>setTimeout(r,300));
const read=()=>p.evaluate(()=>({mode:window.__LOAD_MODE, mass:window.__truck.mass, dlMass:window.__truck.dl.mass,
  traction:+((window.__truck.dl.tractionMax||0)).toFixed(0), marked:[...document.querySelectorAll('#loadMode button')].filter(b=>b.classList.contains('on')).map(b=>b.dataset.load),
  csvHead:(window.__CSV?window.__CSV.columns.slice(0,3):null), firstRow:(window.__CSV&&window.__CSV.rows?window.__CSV.dump().split('\n')[1]:null)}));
const before=await read();
await p.evaluate(()=>{document.querySelector('#loadMode button[data-load="bobtail"]').click();});
await new Promise(r=>setTimeout(r,600));
const bob=await read();
await p.evaluate(()=>{document.querySelector('#loadMode button[data-load="loaded"]').click();});
await new Promise(r=>setTimeout(r,600));
const loaded=await read();
console.log(JSON.stringify({before,bob,loaded},null,1));
await b.close(); srv.close();
