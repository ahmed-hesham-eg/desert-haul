import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:800,height:450,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,140));});
const out={};
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1200));
  await p.keyboard.press('c');
  await new Promise(r=>setTimeout(r,3000));
  out.probe = await p.evaluate(()=>{
    const m = window.__MIRRORS;
    if (!m || !m.probe) return {noGlobal:true};
    const r = m.probe();
    return { mapIsRt:r.mapIsRt, sameMaterial:r.sameMaterial, glassType:r.glassType, glassColour:r.glassColour,
      mapUuid:r.mapUuid, rtUuid:r.rtUuid, housingFound:r.housingFound, rtErr:r.rtErr,
      rt: r.rtStats ? {mean:r.rtStats.mean,min:r.rtStats.min,max:r.rtStats.max,rowMeans:r.rtStats.rowMeans} : null };
  });
  await p.screenshot({path:'/downloads/cockpit-800-1443.png'});
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
out.errs=errs.filter(e=>!/DASHSTACK/.test(e)).slice(0,4);
fs.writeFileSync('/tmp/p5.json', JSON.stringify(out,null,1));
console.log('done');
await b.close();
