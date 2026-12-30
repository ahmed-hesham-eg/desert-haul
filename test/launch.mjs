import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
await new Promise(r=>setTimeout(r,500));
const startGear=await p.evaluate(()=>({gear:window.__truck.dl.gear, mass:window.__truck.mass, gearLabel:window.__STATS.gear}));
const series=[]; const t0=Date.now();
await p.keyboard.down('ArrowUp');
while(Date.now()-t0 < 5000){
  series.push(await p.evaluate(()=>({t:performance.now()/1000, l:!!window.__truck.dl.launching, v:+(window.__truck.speed*3.6).toFixed(2), g:window.__truck.dl.gear, rpm:+window.__truck.rpm.toFixed(0)})));
  await new Promise(r=>setTimeout(r,20));
}
await p.keyboard.up('ArrowUp');
const on=series.filter(s=>s.l).length;
let slipStart=null, slipEnd=null;
for(const s of series){ if(s.l && slipStart===null) slipStart=s; if(!s.l && slipStart!==null){ slipEnd=s; break; } }
const vAtEnd=slipEnd?slipEnd.v:null;
console.log(JSON.stringify({startGear, launched:on>0, slipSeconds: slipStart&&slipEnd? +(slipEnd.t-slipStart.t).toFixed(2): null,
  releaseKmh: vAtEnd, gearAtSlipEnd: slipEnd?slipEnd.g:null, firstGearSeen: series.length?series[0].g:null, samples:series.length},null,1));
await b.close(); srv.close();
