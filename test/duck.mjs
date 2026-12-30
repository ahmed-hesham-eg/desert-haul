// Does the air release actually duck the engine? Press the brake, sample the mix every 30 ms.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,
  args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--autoplay-policy=no-user-gesture-required']});
const p=await b.newPage();
await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const el=document.getElementById('go');const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.down('w');
await new Promise(r=>setTimeout(r,1500));
const before = await p.evaluate(()=>window.__audioDbg());
await p.keyboard.down('s');
const samples=[];
for(let i=0;i<40;i++){
  const s=await p.evaluate(()=>({t:+(performance.now()/1000).toFixed(3), d:window.__audioDbg()}));
  samples.push({i, duck:s.d.mix?s.d.mix.duck:null, target:s.d.mix?s.d.mix.target:null, base:s.d.mix?s.d.mix.base:null, duckFlag:s.d.duck, ctxT:s.d.ctxTime, st:s.d.ctxState, ds:s.d.duckStart, eng:s.d.engine});
  await new Promise(r=>setTimeout(r,30));
}
await p.keyboard.up('s'); await p.keyboard.up('w');
const ducks=samples.map(s=>s.duck).filter(v=>v!==null);
const minDuck=Math.min(...ducks);
const firstFire=samples.findIndex(s=>s.duckFlag===true);
const minAt=samples.findIndex(s=>s.duck===minDuck);
const restoredAt=samples.findIndex((s,idx)=>idx>minAt && s.duck!==null && s.duck>0.995);
console.log(JSON.stringify({before:{engine:before.engine, mix:before.mix, duck:before.duck, hasRelease:before.hasRelease},
  minDuck:+minDuck.toFixed(3), duckFlagFirstTrueSample:firstFire, minAtSample:minAt, restoredAtSample:restoredAt,
  msToMin:minAt*30, msToRestore:restoredAt<0?null:(restoredAt-minAt)*30,
  clockAdvanced: samples.length>1 ? +(samples[samples.length-1].ctxT - samples[0].ctxT).toFixed(3) : null,
  state: samples[0].st,
  rows: samples.map(s=>[s.i,s.st,s.ctxT,s.ds,s.duck,s.eng,s.duckFlag])},null,1));
await b.close(); srv.close();
