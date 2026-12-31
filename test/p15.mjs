import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:320,height:180,deviceScaleFactor:1});
const out={};
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1200));
  out.run = await p.evaluate(() => {
    const q=window.__DH_QA, res={};
    const lane=()=>{ const o=q.pos(); const f=window.__roadFrame?window.__roadFrame(o.x,o.z):null; return f?f.laneOffset:null; };
    const snap=()=>({kmh:+q.pos().speed.toFixed(1), along:+q.pos().along.toFixed(1), lane:+(lane()||0).toFixed(1), x:+q.pos().x.toFixed(1), z:+q.pos().z.toFixed(1)});
    window.__MANUAL = true;
    q.spawnAt(1000);
    res.before = snap();
    q.drive(0.6, 0, 0.5);
    for (let i=0;i<900;i++) window.__step(1);
    res.offRoad = snap();
    res.recovered = q.recover();
    res.after = snap();
    q.drive(0.4, 0, 0);
    for (let i=0;i<180;i++) window.__step(1);
    res.afterDrive = snap();
    return res;
  });
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p15.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
