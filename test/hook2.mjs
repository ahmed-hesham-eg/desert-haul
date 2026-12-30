import puppeteer from 'puppeteer-core';
const URL='https://ahmed-hesham-eg.github.io/desert-haul/?bust='+Date.now();
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390});
await p.setCacheEnabled(false);
await p.goto(URL,{waitUntil:'domcontentloaded',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:120000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:30000});
await new Promise(r=>setTimeout(r,800));
const out = await p.evaluate(async () => {
  const T=window.__truck;
  const before = { coupled: T.coupled, label: document.getElementById('hitchState').textContent };
  T.setCoupled(false);
  await new Promise(r=>setTimeout(r,300));
  const after = { coupled: T.coupled, parked: !!T.parkedTrailer, label: document.getElementById('hitchState').textContent };
  const res=[];
  for (const dz of [12, 18, 25, 9, 4]) {
    T.pos.z = T.parkedTrailer.elements[14] + dz; T.pos.x = T.parkedTrailer.elements[12];
    T.speed=0; T.dl.v=0;
    await new Promise(r=>setTimeout(r,1200));
    const hb=T.hitchBack; const kx=T.pos.x-Math.sin(T.yaw)*hb, kz=T.pos.z-Math.cos(T.yaw)*hb;
    const m=T.parkedTrailer; const px=m.elements[12], pz=m.elements[14];
    res.push({ dz, gap:+Math.hypot(kx-px,kz-pz).toFixed(2), label: document.getElementById('hitchState').textContent, cls: document.getElementById('hitch').className });
  }
  return { before, after, res };
});
console.log(JSON.stringify(out,null,1));
await b.close();
