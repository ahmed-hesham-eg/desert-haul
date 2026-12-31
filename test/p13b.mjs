import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:320,height:180,deviceScaleFactor:1});
const out={samples:[],errs:[]};
p.on('console',m=>{if(m.type()==='error')out.errs.push(m.text().slice(0,120));});
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1500));
  await p.evaluate(()=>{
    const q=window.__DH_QA; window.__LOG=[];
    q.spawnAt(600);
    let n=0;
    const tick=()=>{
      const o=q.pos(); const f=window.__roadFrame?window.__roadFrame(o.x,o.z):null;
      const l=f?f.laneOffset:0;
      const steer = l > 3 ? 0.45 : (l < -3 ? -0.45 : 0);
      q.drive(1, 0, steer);           // throttle held, binary steering, like QA's run
      let d=null; try{ d=window.__STATS.dbg(); }catch(e){}
      if (n % 10 === 0 && window.__LOG.length < 400) window.__LOG.push({n, kmh:+(o.speed||0).toFixed(1), along:+(o.along||0).toFixed(1),
        lane:+l.toFixed(1), gear:d?d.gear:null, rpm:d?d.weRpm:null, lock:d?d.locked:null, Tc:d?d.Tc:null,
        cap:d?d.cap:null, se:d?d.slipEnergy:null, wf:d?d.wheelForce:null, rl:d?d.roadLoad:null});
      n++; requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await new Promise(r=>setTimeout(r,95000));
  out.samples = await p.evaluate(()=>window.__LOG||[]);
  out.final = await p.evaluate(()=>{ try{ return window.__STATS.dbg(); }catch(e){ return {err:String(e&&e.message)}; } });
  await p.screenshot({path:'/downloads/strand2.png'});
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p13b.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
