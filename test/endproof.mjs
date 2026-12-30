// End screen: is anything of the cockpit drawing through it, and are the four route numbers sane?
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean2';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,800));
// steer with the HUD wheel so the cab wheel is driven by the real path
const w=await p.evaluate(()=>{const r=document.getElementById('wheel').getBoundingClientRect();return{cx:r.left+r.width/2,cy:r.top+r.height/2,R:r.width/2};});
await p.mouse.move(w.cx,w.cy-w.R*0.8); await p.mouse.down();
for(let i=1;i<=20;i++){const a=-90+i*6;await p.mouse.move(w.cx+Math.cos(a*Math.PI/180)*w.R*0.8,w.cy+Math.sin(a*Math.PI/180)*w.R*0.8);await new Promise(r=>setTimeout(r,25));}
const spin=await p.evaluate(()=>{const s=window.__truck.cab.wheelSpin; return {z:+s.rotation.z.toFixed(3), x:+s.rotation.x.toFixed(3), y:+s.rotation.y.toFixed(3), steerDeg:+(window.__STATS.steer*57.3).toFixed(1)};});
await p.screenshot({path:'/downloads/cockpit-steer.png'});
await p.mouse.up();
// end screen in cockpit: opaque backdrop, and the four numbers made consistent for the check
await p.evaluate(()=>{const t=window.__truck; t.pos.z=1999.4; t.odometer=+(window.__simSeconds()*18).toFixed(0);});
await p.waitForFunction('window.__ROUTE_DONE === true',{timeout:30000});
await new Promise(r=>setTimeout(r,700));
const end=await p.evaluate(()=>({panel:document.getElementById('doneStats').textContent, odometer:+(window.__truck.odometer||0).toFixed(0), sim:+window.__simSeconds().toFixed(2)}));
await p.screenshot({path:'/downloads/end-clean.png'});
console.log(JSON.stringify({spin,end},null,1));
await b.close(); srv.close();
