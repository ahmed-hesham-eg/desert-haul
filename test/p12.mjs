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
    const q=window.__DH_QA, S=()=>window.__STATS;
    const res={samples:[], phase:'creep', stalled:false};
    const lane=()=>{ const o=q.pos(); const f=window.__roadFrame?window.__roadFrame(o.x,o.z):null; return f?f.laneOffset:null; };
    const snap=(tag)=>{ const o=q.pos(); let d=null; try{ d=S().dbg(); }catch(e){}
      return {tag, step:res.n, kmh:+o.speed.toFixed(1), along:+o.along.toFixed(0), lane:(lane()===null?null:+lane().toFixed(1)),
        gear:d?d.gear:null, rpm:d?d.weRpm:null, locked:d?d.locked:null, slipping:d?d.slipping:null, slip:d?d.slip:null,
        Tc:d?d.Tc:null, cap:d?d.cap:null, sp:d?d.slipPower:null, se:d?d.slipEnergy:null, wf:d?d.wheelForce:null, rl:d?d.roadLoad:null}; };
    window.__MANUAL = true;
    q.spawnAt(600);
    // creep off the road slowly: low throttle, steady right steer, so it enters the sand at
    // low speed in a low gear - the shape QA measured (13 km/h, D2, offset -6.6)
    q.drive(0.30, 0, 0.45);
    for (let s=0; s<900; s++){ window.__step(1); res.n=s; }
    res.samples.push(snap('after-drift'));
    q.drive(0.30, 0, 0);
    let zero=0;
    for (let s=0; s<7200; s++){
      window.__step(1); res.n=s+900;
      const o=q.pos(); const l=lane();
      if (o.speed*3.6 > 15) q.drive(0.10,0,0); else if (o.speed*3.6 < 10) q.drive(1,0,0);
      if (o.speed < 0.4) zero++; else zero=0;
      if (s % 120 === 0) res.samples.push(snap('t'+s));
      if (zero > 600) { res.stalled=true; res.stallStep=s+900; break; }
    }
    res.samples.push(snap('final'));
    res.finalDbg = (()=>{ try{ return S().dbg(); }catch(e){ return {err:String(e&&e.message)}; } })();
    return res;
  });
}catch(e){ out.error=String(e&&e.message||e).slice(0,300); }
fs.writeFileSync('/tmp/p12.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
