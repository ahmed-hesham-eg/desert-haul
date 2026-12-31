import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,120));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,2000));
const gate=await p.evaluate(()=>({start:(document.getElementById('start')||{}).className, run:(window.__LOOP||{}).run}));
const snap=()=>p.evaluate(()=>{const t=window.__truck||{};return {kmh:+((t.speed||0)*3.6).toFixed(2), offroad:!!t.offroad, lane:+(t.centreQuery?0:0), x:+(t.pos?t.pos.x:0).toFixed(2), yaw:+(t.yaw||0).toFixed(2), odo:+(t.odometer||0).toFixed(1), dbg: t.dl&&t.dl.dbg?t.dl.dbg():null};});
// 1. launch: 0-40 km/h from rest, full throttle, on the road
await p.keyboard.down('w');
let t0=Date.now(), launch=null, curve=[];
for(let i=0;i<40;i++){ await new Promise(r=>setTimeout(r,250)); const s=await snap(); curve.push(s.kmh);
  if(!launch && s.kmh>=40){ launch={ms:Date.now()-t0, kmh:s.kmh}; break; } }
const launchLine={launch, curve:curve.slice(0,24), kmhNow:(await snap()).kmh};
// 2. off the road on purpose, steering held, throttle held
await p.keyboard.down('d');
let entry=null, stall=null, samples=[];
for(let i=0;i<80;i++){
  await new Promise(r=>setTimeout(r,400));
  const s=await snap(); samples.push({kmh:s.kmh, offroad:s.offroad, x:s.x});
  if(!entry && s.offroad) entry=s;
  if(entry && s.kmh<1.0){ stall=s; break; }
}
await p.keyboard.up('d');
const atStall = stall? await snap() : null;
// 3. try to drive out: throttle 12 s, then reverse 6 s, then forward 6 s
let out1=null,out2=null,out3=null;
if(stall){
  await new Promise(r=>setTimeout(r,12000)); out1=await snap();
  await p.keyboard.up('w'); await p.keyboard.down('s'); await new Promise(r=>setTimeout(r,6000)); await p.keyboard.up('s'); out2=await snap();
  await p.keyboard.down('w'); await new Promise(r=>setTimeout(r,6000)); out3=await snap();
}
await p.keyboard.up('w');
console.log(JSON.stringify({gate, launchLine, entry, stall, atStall, out1, out2, out3, last:samples.slice(-6), errs:errs.slice(0,3)},null,1));
await b.close();
