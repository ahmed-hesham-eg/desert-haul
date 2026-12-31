import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,200))); p.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text().slice(0,160));});
await p.evaluateOnNewDocument(()=>{ localStorage.setItem('dh.q','1.5'); window.__qEvents=[]; document.addEventListener('dh-quality',e=>window.__qEvents.push(e.detail&&e.detail.q)); });
await p.goto('http://127.0.0.1:'+port+'/',{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,9000));
await p.evaluate(()=>{ const b=document.getElementById('dhGarage'); if(b) b.click(); });
await new Promise(r=>setTimeout(r,1200));
const pauseTest = await p.evaluate(async () => {
  const wait = (ms) => new Promise(r=>setTimeout(r,ms));
  const d0 = window.__STATS ? window.__STATS.distance : null;
  const g = window.DesertGarage; if (g && g.close) g.close();
  const sb = document.getElementById('settingsBtn'); if (sb) sb.click();
  await wait(1200);
  const d1 = window.__STATS ? window.__STATS.distance : null;
  const panelOn = !!document.querySelector('#panel.on');
  if (sb) sb.click();
  await wait(600);
  const bodyG = document.body.classList.contains('dh-garage-open');
  return { d0, d1, moved: (d0!=null&&d1!=null)? +(d1-d0).toFixed(3):null, panelOn, bodyG };
});
const garageGeom = await p.evaluate(() => {
  const g=document.getElementById('dhGarage'); if(g) g.click();
  return new Promise(res=>setTimeout(()=>{
    const r=(el)=>{ if(!el) return null; const b=el.getBoundingClientRect(); const cs=getComputedStyle(el); return {w:+b.width.toFixed(0),h:+b.height.toFixed(0),display:cs.display,pos:cs.position}; };
    const scr=[...document.querySelectorAll('.dh-screen')].map(el=>({id:el.id,on:el.classList.contains('on'),...r(el)}));
    res({ root:r(document.getElementById('dhGarageRoot')), stage:r(document.getElementById('dhStage')), screens:scr, bodyCls:document.body.className });
  },1500));
});
const out=await p.evaluate(()=>{
  const q=document.querySelector('#qseg button.on');
  const g=document.getElementById('dhGarageRoot');
  const gr=g?g.getBoundingClientRect():null;
  return { qOn:q?q.dataset.q:null, stored:localStorage.getItem('dh.q'), qEvents:(window.__qEvents||[]).slice(),
    statsRenderScale: window.__STATS?window.__STATS.renderScale:null,
    canvasRatio:(()=>{const c=document.querySelector('canvas');return c?+(c.width/window.innerWidth).toFixed(3):null;})(),
    scaleLabel: document.getElementById('scale')?document.getElementById('scale').textContent:null,
    garageH: gr?+gr.height.toFixed(1):null, garageW: gr?+gr.width.toFixed(1):null,
    navBtns: [...document.querySelectorAll('.dh-nav button')].map(b=>b.dataset.tab||b.dataset.act).slice(0,6),
    qCap: window.__STATS?window.__STATS.qCap:null,
    garageOpen: (window.DesertGarage&&typeof window.DesertGarage.isOpen==='function')?window.DesertGarage.isOpen():null,
    pathFn: !!(window.__path&&typeof window.__path.pathPlace==='function'),
    pathSample: window.__path?window.__path.pathPlace(1000,0):null };
});
console.log(JSON.stringify({...out, pauseTest, garageGeom, errs: errs.slice(0,6)}, null, 1));
await b.close(); srv.close();
