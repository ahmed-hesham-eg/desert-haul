import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage();
// a small viewport so the software renderer can actually produce a display-like frame rate
await p.setViewport({width:240,height:140,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
await p.keyboard.down('ArrowUp');
for(let i=0;i<200;i++){ await new Promise(r=>setTimeout(r,100)); const v=await p.evaluate(()=>window.__truck.speed*3.6); if(v>=42) break; }
await p.evaluate(()=>{ window.__STEPS.length=0; });
await new Promise(r=>setTimeout(r,6000));
await p.keyboard.up('ArrowUp');
const out=await p.evaluate(()=>({steps:window.__STEPS.slice(), ft:(window.__STATS.ft||null), speed:+(window.__truck.speed*3.6).toFixed(1), gear:window.__truck.dl.gear}));
const hist={}; for(const n of out.steps) hist[n]=(hist[n]||0)+1;
const total=out.steps.length;
const frac=Object.fromEntries(Object.entries(hist).map(([k,v])=>[k,+(100*v/total).toFixed(1)]));
// run lengths of non-1 frames, to see the period
const runs=[]; let cur=0; for(const n of out.steps){ if(n!==1) cur++; else { if(cur) runs.push(cur); cur=0; } }
const gaps=[]; let last=null; out.steps.forEach((n,i)=>{ if(n!==1){ if(last!==null) gaps.push(i-last); last=i; } });
console.log(JSON.stringify({frames:total, speed:out.speed, gear:out.gear, hist, pct:frac, framePct:out.ft, nonOneRuns:runs.slice(0,20), gaps:gaps.slice(0,20), medianGap:gaps.length?gaps.sort((a,b)=>a-b)[Math.floor(gaps.length/2)]:null},null,1));
await b.close(); srv.close();
