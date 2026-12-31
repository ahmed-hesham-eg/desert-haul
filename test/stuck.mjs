import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
await p.mouse.click(go.x,go.y);
await new Promise(r=>setTimeout(r,1200));
await p.evaluate(()=>{ window.__DVON = true; window.__DVLOG = []; });
await p.keyboard.down('w');
// leave the road: hold a steering key for 4 s, then straighten and keep the throttle down
await p.keyboard.down('a');
await new Promise(r=>setTimeout(r,4000));
await p.keyboard.up('a');
let st=null;
for(let i=0;i<40;i++){
  await new Promise(r=>setTimeout(r,700));
  st=await p.evaluate(()=>{const t=window.__truck||{};return {kmh:+((t.speed||0)*3.6).toFixed(2), offroad:!!t.offroad, rpm:t.rpm, gear:t.gearName, slip:+(t.wheelSlip||0).toFixed(2), tmax:t.tractionMax, accel:+(t.accel||0).toFixed(2), frames:(window.__LOOP||{}).frames};});
  if(st.kmh < 1.0 && st.offroad) break;
}
await new Promise(r=>setTimeout(r,4000));
const out=await p.evaluate(()=>{
  const t=window.__truck||{};
  const log=(window.__DVLOG||[]);
  // the last frame's entries, and the distinct tags seen in the last 40 records
  const tail=log.slice(-40);
  const tags={}; tail.forEach(r=>{tags[r[1]]=(tags[r[1]]||0)+1;});
  return {state:{kmh:+((t.speed||0)*3.6).toFixed(2), offroad:!!t.offroad, rpm:t.rpm, gear:t.gearName, slip:+(t.wheelSlip||0).toFixed(2), tmax:t.tractionMax, accel:+(t.accel||0).toFixed(2), dlv:+(t.dl?t.dl.v:0).toFixed(3), frames:(window.__LOOP||{}).frames},
    tags, tail: tail.slice(-24), logLen: log.length};
});
// reverse test: does R free it?
await p.keyboard.up('w');
await p.keyboard.down('s');
await new Promise(r=>setTimeout(r,4000));
await p.keyboard.up('s');
const rev=await p.evaluate(()=>{const t=window.__truck||{};return {kmh:+((t.speed||0)*3.6).toFixed(2), gear:t.gearName, odo:+(t.odometer||0).toFixed(2)};});
console.log(JSON.stringify({st, out, rev, errs:errs.slice(0,4)},null,1));
await b.close();
