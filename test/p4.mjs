import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1598,height:719,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,140));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:120000});
const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
await p.mouse.click(go.x,go.y);
await new Promise(r=>setTimeout(r,1200));
await p.keyboard.press('c');
await new Promise(r=>setTimeout(r,2500));
const out=await p.evaluate(async()=>{
  const T = window.__TRUCK || window.truck || null;
  const m = T && T.mirrors ? T.mirrors : null;
  const base = { hasTruck: !!T, hasMirrors: !!m, cost: m?m.costMs:null, last: m?m.lastCostMs:null, samples: m?m.samples:null, interior: m?m.interiorLevel:null };
  // frame timing with the mirror tick ON, then stubbed OFF
  const fr = () => new Promise(res=>{ const t0=performance.now(); let n=0; const f=()=>{ n++; if(performance.now()-t0<1200) requestAnimationFrame(f); else res(n/((performance.now()-t0)/1000)); }; requestAnimationFrame(f); });
  const withM = await fr();
  let without = null;
  if (m) { const orig = m.tick; m.tick = ()=>{}; without = await fr(); m.tick = orig; }
  return { ...base, fpsWithMirror: +withM.toFixed(1), fpsNoMirror: without?+without.toFixed(1):null };
});
await p.screenshot({path:'/downloads/cockpit-mir-1434.png'});
console.log(JSON.stringify({out, errs:errs.filter(e=>!/DASHSTACK/.test(e)).slice(0,4)},null,1));
await b.close();
