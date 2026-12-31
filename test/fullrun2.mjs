import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1280,height:720,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,150)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
await p.mouse.click(go.x,go.y);
await new Promise(r=>setTimeout(r,1500));
await p.keyboard.down('w');
let holding=null, slow=0, end=null, samples=0;
const t0=Date.now();
while(Date.now()-t0 < 900000){
  await new Promise(r=>setTimeout(r,400));
  samples++;
  const s=await p.evaluate(()=>{
    const t=window.__truck||{};
    const odo=t.odometer||0;
    let lane=null;
    try { lane = window.__path && window.__path.pathPlace ? window.__path.pathPlace(odo, -2.0) : null; } catch(_) {}
    return {x:+(t.pos?t.pos.x:0).toFixed(2), laneX: lane? +lane.x.toFixed(2):null, z:+(t.pos?t.pos.z:0).toFixed(1),
      kmh:+((t.speed||0)*3.6).toFixed(1), odo:+odo.toFixed(1), frames:(window.__LOOP||{}).frames||0,
      frozen:!!window.__FROZEN, end:(document.getElementById('done')||{}).className||'',
      cond:window.__RUN?window.__RUN.condition:null};
  });
  if(s.frozen||(s.end||'').includes('on')||s.odo>2010){ end=s; break; }
  if(s.kmh<1){ slow++; if(slow>25){ end={...s, stalled:true}; break; } } else slow=0;
  const tx = (s.laneX==null?0:s.laneX);
  const err = s.x - tx;
  const want = err > 0.7 ? 'a' : (err < -0.7 ? 'd' : null);
  if(want!==holding){ if(holding) await p.keyboard.up(holding); if(want) await p.keyboard.down(want); holding=want; }
}
await p.keyboard.up('w'); if(holding) await p.keyboard.up(holding);
await new Promise(r=>setTimeout(r,1500));
const report=await p.evaluate(()=>{
  const t=window.__truck||{};
  const g=(id)=>{const e=document.getElementById(id); return e?{cls:e.className,txt:(e.textContent||'').trim().slice(0,600),disp:getComputedStyle(e).display}:null;};
  const r=window.__RUN;
  return {odo:+(t.odometer||0).toFixed(1), speed:+(t.speed||0).toFixed(2),
    run: r&&r.report?r.report():{state:r&&r.state, condition:r&&r.condition, t:r&&r.t, faults:(r&&r.faults||[]).map(f=>({at:f.at,kind:f.kind,cause:f.cause,detail:f.detail,cost:f.cost}))},
    done:g('done'), stats:g('doneStats'), frozen:!!window.__FROZEN, frozenMsg:window.__FROZEN_MSG||null,
    boot:{tex:window.__BOOT&&window.__BOOT.tex, trailer:window.__BOOT&&window.__BOOT.trailer, stage:window.__BOOT&&window.__BOOT.stage, err:window.__BOOT&&window.__BOOT.err},
    errors:(window.__STATS&&window.__STATS.errors)||[]};
});
await p.screenshot({path:'/downloads/fullrun2-end.png'});
let nextJob=null;
const nb=await p.evaluate(()=>{const e=document.getElementById('nextJob'); if(!e)return null; const r=e.getBoundingClientRect(); if(r.width<2)return null; return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
if(nb){ await p.mouse.click(nb.x,nb.y); await new Promise(r=>setTimeout(r,1000));
  nextJob=await p.evaluate(()=>({open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen()), rows:document.querySelectorAll('.dh-jobs__row').length})); }
console.log(JSON.stringify({samples, end, report, nextJob, errs:errs.slice(0,5)},null,1));
await b.close();
