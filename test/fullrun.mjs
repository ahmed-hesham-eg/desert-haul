import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1280,height:720,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,150)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
await p.mouse.click(go.x,go.y);
await new Promise(r=>setTimeout(r,1500));
const started=await p.evaluate(()=>({start:document.getElementById('start').className, loop:window.__LOOP||null, job:window.__RUN&&window.__RUN.mission?window.__RUN.mission():null}));
await p.keyboard.down('w');
const trace=[]; let end=null; const t0=Date.now();
let holding=null;
while(Date.now()-t0 < 520000){
  await new Promise(r=>setTimeout(r,500));
  const s=await p.evaluate(()=>{
    const t=window.__truck||{};
    return {x:+(t.pos?t.pos.x:0).toFixed(2), z:+(t.pos?t.pos.z:0).toFixed(1), yaw:+(t.yaw||0).toFixed(3),
      kmh:+((t.speed||0)*3.6).toFixed(1), odo:+(t.odometer||0).toFixed(1),
      frames:(window.__LOOP||{}).frames||0, run:(window.__LOOP||{}).run!==false,
      frozen:!!window.__FROZEN, done:document.body.classList.contains('route-done')||(document.getElementById('done')||{}).className==='on',
      end:(document.getElementById('done')||{}).className||''};
  });
  trace.push(s);
  if(s.frozen||s.done||s.end.includes('on')){ end=s; break; }
  if(s.odo>2020){ end=s; break; }
  if(s.kmh<1 && s.odo>5 && trace.length>8){ end={...s, stalled:true}; break; }
  // lane keeping: nudge above 3 m of lateral offset, release when inside 1.5 m
  const want = Math.abs(s.x)>3 ? (s.x>0?'a':'d') : (Math.abs(s.x)<1.5 ? null : holding);
  if(want!==holding){ if(holding) await p.keyboard.up(holding); if(want) await p.keyboard.down(want); holding=want; }
}
await p.keyboard.up('w'); if(holding) await p.keyboard.up(holding);
await new Promise(r=>setTimeout(r,1200));
const report=await p.evaluate(()=>{
  const t=window.__truck||{};
  const g=(id)=>{const e=document.getElementById(id); return e?{cls:e.className,txt:(e.textContent||'').trim().slice(0,400),disp:getComputedStyle(e).display}:null;};
  return {odo:+(t.odometer||0).toFixed(1), speed:+(t.speed||0).toFixed(2),
    run: window.__RUN && window.__RUN.report ? window.__RUN.report() : (window.__RUN||null),
    done:g('done'), stats:g('doneStats'), frozen:!!window.__FROZEN, frozenMsg:window.__FROZEN_MSG||null,
    boot:{tex:window.__BOOT&&window.__BOOT.tex, trailer:window.__BOOT&&window.__BOOT.trailer, stage:window.__BOOT&&window.__BOOT.stage, err:window.__BOOT&&window.__BOOT.err},
    errors:(window.__STATS&&window.__STATS.errors)||[]};
});
await p.screenshot({path:'/downloads/fullrun-end.png'});
// NEXT JOB from an auto-accepted job: does the board open?
let nextJob=null;
const nb=await p.evaluate(()=>{const e=document.getElementById('nextJob'); if(!e)return null; const r=e.getBoundingClientRect(); if(r.width<2)return null; return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
if(nb){ await p.mouse.click(nb.x,nb.y); await new Promise(r=>setTimeout(r,900));
  nextJob=await p.evaluate(()=>({open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen()), rows:document.querySelectorAll('.dh-jobs__row').length})); }
console.log(JSON.stringify({started, samples:trace.length, first:trace[0], last:trace[trace.length-1], maxKmh:Math.max(...trace.map(x=>x.kmh)), end, report, nextJob, errs:errs.slice(0,5)},null,1));
await b.close();
