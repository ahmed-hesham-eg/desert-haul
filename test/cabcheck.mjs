// Cockpit: does the inner wheel spin about the column, and is the cluster gone on the end screen?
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
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
const before=await p.evaluate(()=>{const w=window.__truck.cab.wheelSpin, g=window.__truck.cab.wheel; return {spin:{x:+w.rotation.x.toFixed(3),y:+w.rotation.y.toFixed(3),z:+w.rotation.z.toFixed(3)}, group:{x:+g.rotation.x.toFixed(3),y:+g.rotation.y.toFixed(3),z:+g.rotation.z.toFixed(3)}};});
await p.evaluate(()=>{ window.__truck.steer = 0.35; });
await new Promise(r=>setTimeout(r,600));
const after=await p.evaluate(()=>{const w=window.__truck.cab.wheelSpin, g=window.__truck.cab.wheel; return {spin:{x:+w.rotation.x.toFixed(3),y:+w.rotation.y.toFixed(3),z:+w.rotation.z.toFixed(3)}, group:{x:+g.rotation.x.toFixed(3),y:+g.rotation.y.toFixed(3),z:+g.rotation.z.toFixed(3)}};});
// end screen, in cockpit
await p.evaluate(()=>{const t=window.__truck; t.pos.z=1999.4; t.odometer=2140;});
await p.waitForFunction('window.__ROUTE_DONE === true',{timeout:30000});
await new Promise(r=>setTimeout(r,700));
const end=await p.evaluate(()=>({clusterVisible: window.__truck.cab.cluster ? window.__truck.cab.cluster.visible : null, cam: window.__STATS.camMode}));
await p.screenshot({path:'/downloads/end-cockpit.png'});
console.log(JSON.stringify({before,after,end},null,1));
await b.close(); srv.close();
