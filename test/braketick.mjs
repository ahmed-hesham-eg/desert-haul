// Brake tick test: hold the pedal at a constant pressure through the real audio path and watch
// the squeal layer's gain. The defect was the gate re-rolling on/off every 0.4-1.2 s while the
// pressure was held; if the gate is latched once per application the gain holds flat, and if it
// still flaps the gain steps and the harness counts the steps.
//   node test/braketick.mjs <url> <press>
import puppeteer from 'puppeteer-core';
const URL_ = process.argv[2] || 'http://127.0.0.1:8123/index.html';
const PRESS = process.argv[3] ? Number(process.argv[3]) : 0.2;
const b = await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--autoplay-policy=no-user-gesture-required']});
const p = await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,120))); p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,120));});
await p.goto(URL_,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
// get rolling, then let it coast: the squeal window needs the truck moving
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,9000)); await p.keyboard.up('ArrowUp');
await new Promise(r=>setTimeout(r,400));
const info = await p.evaluate((press)=>{
  const a=window.__audio; if(!a||!a.update) return {ok:false,why:'no __audio.update'};
  const dbg0 = window.__audioDbg ? window.__audioDbg() : null;
  const orig=a.update;
  a.update=(rpm,load,speed,when,brake)=>orig(rpm,load,speed,when,press);
  return {ok:true, ctxState: dbg0&&dbg0.ctxState, layers: dbg0&&dbg0.layers, speed: window.__STATS.speed};
}, PRESS);
const samples=[];
const t0=Date.now();
while(Date.now()-t0 < 4200){
  const s=await p.evaluate(()=>({t:+((performance.now())/1000).toFixed(3), d:window.__audioDbg?window.__audioDbg():null, v:+(window.__STATS.speed||0).toFixed(2)}));
  samples.push(s); await new Promise(r=>setTimeout(r,20));
}
const ser=samples.filter(s=>s.d&&s.d.layers).map(s=>({t:s.t,v:s.v,layers:s.d.layers}));
const keys=[...new Set(ser.flatMap(s=>Object.keys(s.layers)))];
const stats={};
for(const k of keys){
  const vals=ser.map(s=>s.layers[k]);
  const after=vals.slice(Math.floor(vals.length*0.08));   // skip the opening ramp
  let steps=0, maxStep=0;
  for(let i=1;i<after.length;i++){ const d=Math.abs(after[i]-after[i-1]); if(d>0.005){steps++; if(d>maxStep)maxStep=d;} }
  stats[k]={min:+Math.min(...after).toFixed(3), max:+Math.max(...after).toFixed(3), changes:steps, maxStep:+maxStep.toFixed(3)};
}
console.log(JSON.stringify({press:PRESS, url:URL_, ctxState:info.ctxState, samples:ser.length, speedStart:ser[0]&&ser[0].v, speedEnd:ser.length&&ser[ser.length-1].v, layers:info.layers, stats, errs:errs.slice(0,3)},null,1));
await b.close();
