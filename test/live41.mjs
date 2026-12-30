// on the DEPLOYED build: whole-rig side frame with the stamp visible, and the hook range proved
import puppeteer from 'puppeteer-core';
const URL='https://ahmed-hesham-eg.github.io/desert-haul/?bust='+Date.now();
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.setCacheEnabled(false);
await p.goto(URL,{waitUntil:'domcontentloaded',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:120000});
const stamp = await p.evaluate(() => { const el=document.querySelector('#stamp, .stamp, [data-stamp]'); return (el && el.textContent.trim()) || (document.body.innerText.match(/\d{2}:\d{2}:\d{2}Z/)||[''])[0]; });
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:30000});
await new Promise(r=>setTimeout(r,900));
const out={stamp};
// whole rig, side on, the eye lane's angle
await p.evaluate(() => { const T=window.__truck; window.__setCam(T.pos.x+9.5, 1.9, T.pos.z-2.0, T.pos.x, 1.6, T.pos.z-2.0); });
await new Promise(r=>setTimeout(r,800));
await p.screenshot({path:'/downloads/v41-rig-side.png'});
await p.evaluate(() => window.__release());
// hook range: drop the trailer, then park the tractor at a known gap and read the button
out.hook = await p.evaluate(async () => {
  const T=window.__truck;
  T.setCoupled(false);
  const gapNow = () => { const hb=T.hitchBack; const kx=T.pos.x - Math.sin(T.yaw)*hb, kz=T.pos.z - Math.cos(T.yaw)*hb;
    const m=T.parkedTrailer; const px=m?m.elements[12]:kx, pz=m?m.elements[14]:kz; return Math.hypot(kx-px, kz-pz); };
  const read = () => ({ gap:+gapNow().toFixed(2), label: document.getElementById('hitchState').textContent });
  const res={};
  for (const dz of [3, 8, 12, 16]) {
    T.pos.z = T.parkedTrailer.elements[14] + dz; T.pos.x = T.parkedTrailer.elements[12];
    T.yaw = 0; T.trailerYaw = 0; T.speed = 0; T.dl.v = 0;
    window.__step(2);
    await new Promise(r=>setTimeout(r,120));
    res['gap'+dz] = read();
  }
  return res;
});
console.log(JSON.stringify(out,null,1));
await b.close();
