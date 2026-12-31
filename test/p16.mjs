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
    const q=window.__DH_QA, rows=[];
    const row=(tag)=>{ const o=q.pos(); const n=window.__path.nearest(o.x,o.z);
      return {tag, along:+o.along.toFixed(1), z:+o.z.toFixed(1), x:+o.x.toFixed(1), proj:+n.dist.toFixed(1), lat:+n.d.toFixed(1), kmh:+o.speed.toFixed(1)}; };
    window.__MANUAL = true;
    q.spawnAt(1000);
    rows.push(row('spawn'));
    q.drive(0.6, 0, 0.5);
    for (let i=0;i<600;i++) window.__step(1);
    rows.push(row('offroad'));
    q.recover();
    rows.push(row('afterRecover'));
    q.drive(0.5, 0, 0);
    for (let i=0;i<60;i++) window.__step(1);
    rows.push(row('+60'));
    for (let i=0;i<60;i++) window.__step(1);
    rows.push(row('+120'));
    for (let i=0;i<120;i++) window.__step(1);
    rows.push(row('+240'));
    for (let i=0;i<240;i++) window.__step(1);
    rows.push(row('+480'));
    return rows;
  });
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p16.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
