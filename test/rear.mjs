import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:2});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,1200));
await p.evaluate(()=>{ const w=window.__world; if(w&&w.timeOfDay) w.timeOfDay.set('night',{instant:true}); });
await new Promise(r=>setTimeout(r,1200));
const info=await p.evaluate(async ()=>{
  const R=window.__renderer; const T=window.__truck;
  await new Promise(r=>requestAnimationFrame(r));
  return {calls:R.info.render.calls, tris:R.info.render.triangles, programs:R.info.programs?R.info.programs.length:null,
          hasLamps:!!T.lamps, headlights:!!T.headlights, trailerWrap:!!T.trailerWrap};
});
await p.evaluate(()=>{ for (const id of ['hud','ctl']) { const e=document.getElementById(id); if(e) e.style.display='none'; } document.querySelectorAll('.dh-map,.dh-top,.dh-strip,#gearsel,#hitch,.dh-mission').forEach(e=>e.style.display='none'); });
await new Promise(r=>setTimeout(r,300));
await p.screenshot({path:'/downloads/v65-rear-off.png'});
await p.evaluate(()=>{ const T=window.__truck; if(T.lamps) T.lamps.setBrake(true); });
await new Promise(r=>setTimeout(r,500));
await p.screenshot({path:'/downloads/v65-rear-on.png'});
console.log(JSON.stringify(info));
await b.close(); srv.close();
