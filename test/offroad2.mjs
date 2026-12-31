import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,140));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,700));
// teleport 40 m off the road, then hold throttle: the drag must cap it well below road speed
const start=await p.evaluate(()=>{ const t=window.__truck; const f=window.__roadFrame(t.pos.x,t.pos.z);
  t.pos.x += 40; t.pos.z += 120; return {moved:true}; });
await p.keyboard.down('w');
const samples=[];
for(let i=0;i<40;i++){ await new Promise(r=>setTimeout(r,250));
  const v=await p.evaluate(()=>({kmh:+(window.__truck.speed*3.6).toFixed(1), off:window.__truck.offroad, lane:+window.__roadFrame(window.__truck.pos.x,window.__truck.pos.z).laneOffset.toFixed(1)}));
  samples.push(v); }
await p.keyboard.up('w');
const top=Math.max(...samples.map(s=>s.kmh));
const run=await p.evaluate(()=>({offroadM:window.__RUN&&window.__RUN.offroadM, cond:window.__RUN&&window.__RUN.condition, errors:(window.__STATS||{}).errors}));
console.log(JSON.stringify({top, last:samples[samples.length-1], first:samples[0], run, errs:errs.slice(0,3)},null,1));
await b.close();
