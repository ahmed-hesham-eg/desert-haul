import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:800,height:450,deviceScaleFactor:1});
const out={};
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1200));
  out.run = await p.evaluate(() => {
    const res={dbgErr:null, samples:[], stalledAt:null, steps:0};
    try { window.__DH_QA.dbg(); } catch(e) { res.dbgErr={name:e.name, message:e.message, stack:String(e.stack||'').split('\n').slice(0,4)}; }
    const kd=(k,c,kc)=>document.dispatchEvent(new KeyboardEvent('keydown',{key:k,code:c,keyCode:kc,which:kc,bubbles:true}));
    const ku=(k,c,kc)=>document.dispatchEvent(new KeyboardEvent('keyup',{key:k,code:c,keyCode:kc,which:kc,bubbles:true}));
    const q=window.__DH_QA;
    const lane=()=>{ const o=q.pos(); const f=window.__roadFrame?window.__roadFrame(o.x,o.z):null; return f?f.laneOffset:null; };
    window.__MANUAL = true;
    q.spawnAt(600);
    let thr=false;
    const setThr=(v)=>{ if(v===thr) return; thr=v; v?kd('ArrowUp','ArrowUp',38):ku('ArrowUp','ArrowUp',38); };
    let zeroRun=0;
    for (let s=0; s<9000; s++) {
      window.__step(1); res.steps=s+1;
      const o=q.pos(); const l=lane();
      if (o.speed > 15) setThr(false); else if (o.speed < 11) setThr(true);
      if (l !== null && Math.abs(l) > 3) {
        const right = l > 0;
        const k = right ? ['ArrowRight','ArrowRight',39] : ['ArrowLeft','ArrowLeft',37];
        kd(k[0],k[1],k[2]); window.__step(18); ku(k[0],k[1],k[2]); res.steps+=18;
      }
      if (o.speed < 0.5) zeroRun++; else zeroRun = 0;
      if (s % 60 === 0) {
        let d=null; try{ d=q.dbg(); }catch(e){}
        res.samples.push({s, kmh:+o.speed.toFixed(1), along:+o.along.toFixed(0), lane:l===null?null:+l.toFixed(1),
          gear:d?d.gear:null, rpm:d?d.weRpm:null, locked:d?d.locked:null, slip:d?d.slip:null, Tc:d?d.Tc:null,
          cap:d?d.cap:null, sp:d?d.slipPower:null, se:d?d.slipEnergy:null, wf:d?d.wheelForce:null, rl:d?d.roadLoad:null});
      }
      if (zeroRun > 600) { res.stalledAt=s; break; }
      if (o.along > 900) break;
    }
    let d=null; try{ d=q.dbg(); }catch(e){}
    res.final = {dbg:d, pos:q.pos()};
    return res;
  });
}catch(e){ out.error=String(e&&e.message||e).slice(0,300); }
fs.writeFileSync('/tmp/p11.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
