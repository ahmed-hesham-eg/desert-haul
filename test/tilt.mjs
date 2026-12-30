// Tilt must never persist, and must never leave the player without steering.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage();
await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
const boot=async()=>{await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});await p.waitForFunction('window.__READY === true',{timeout:90000});
  const go=await p.evaluate(()=>{const el=document.getElementById('go');const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
  await p.mouse.click(go.x,go.y);await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});};
await boot();
const before=await p.evaluate(()=>window.__STATS.ctrlMode);
// open settings, tap Tilt
await p.evaluate(()=>{document.getElementById('settingsBtn').click();});
await new Promise(r=>setTimeout(r,300));
await p.evaluate(()=>{const b=document.querySelector('#ctrlMode button[data-mode="tilt"]');b.click();});
await new Promise(r=>setTimeout(r,400));
const after=await p.evaluate(()=>({mode:window.__STATS.ctrlMode, stored:localStorage.getItem('dh.ctrl'),
  marked:[...document.querySelectorAll('#ctrlMode button')].filter(b=>b.classList.contains('on')).map(b=>b.dataset.mode),
  note:(document.getElementById('tiltNote')||{}).textContent||null}));
// reload and check the mode and that the wheel still steers
await boot();
const reloaded=await p.evaluate(()=>({mode:window.__STATS.ctrlMode, stored:localStorage.getItem('dh.ctrl')}));
const rect=await p.evaluate(()=>{const r=document.getElementById('wheel').getBoundingClientRect();return {cx:r.left+r.width/2,cy:r.top+r.height/2,R:r.width/2};});
await p.mouse.move(rect.cx, rect.cy-rect.R*0.8); await p.mouse.down();
for(let i=1;i<=20;i++){const a=-90+i*6;await p.mouse.move(rect.cx+Math.cos(a*Math.PI/180)*rect.R*0.8, rect.cy+Math.sin(a*Math.PI/180)*rect.R*0.8);await new Promise(r=>setTimeout(r,25));}
const steered=await p.evaluate(()=>window.__STATS.wheelDeg);
await p.mouse.up();
console.log(JSON.stringify({before,after,reloaded,wheelDegAfterDrag:steered},null,1));
await b.close(); srv.close();
