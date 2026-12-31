import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,140));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,800));
// sample speed at 200 ms while holding the throttle
const samples=[];
await p.keyboard.down('w');
for(let i=0;i<300;i++){ await new Promise(r=>setTimeout(r,200));
  const v=await p.evaluate(()=>({v:window.__truck?window.__truck.speed:0, odo:window.__truck?window.__truck.odometer:0, crash:window.__truck?window.__truck.trafficCrashTotal:0, imp:window.__truck?window.__truck.trafficImpact:0, hits:window.__truck?window.__truck.trafficHits:0}));
  samples.push(v); if(v.odo>1200) break; }
await p.keyboard.up('w');
// the largest single-sample drop
let worst=null;
for(let i=1;i<samples.length;i++){ const d=samples[i].v-samples[i-1].v; if(!worst||d<worst.d) worst={d, i, from:samples[i-1].v, to:samples[i].v, odo:samples[i].odo}; }
const run=await p.evaluate(()=>({loop:window.__LOOP||null, cond:window.__RUN&&window.__RUN.condition, errors:(window.__STATS||{}).errors, odo:window.__truck?window.__truck.odometer:0, crashTotal:window.__truck?window.__truck.trafficCrashTotal:null, maxSpeed:window.__truck?Math.max(...[]):null}));
const top=Math.max(...samples.map(s=>s.v));
console.log(JSON.stringify({n:samples.length, top:+top.toFixed(2), worst, run, last:samples[samples.length-1], errs:errs.slice(0,4)},null,1));
await b.close();
