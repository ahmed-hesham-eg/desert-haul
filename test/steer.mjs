import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,2000));
await p.keyboard.down('w'); await p.keyboard.down('d');
const rows=[];
for(let i=0;i<40;i++){ await new Promise(r=>setTimeout(r,500));
  rows.push(await p.evaluate(()=>{const t=window.__truck||{};return {kmh:+((t.speed||0)*3.6).toFixed(1), x:+(t.pos?t.pos.x:0).toFixed(2), yaw:+(t.yaw||0).toFixed(2), steer:+(t.steer||0).toFixed(2), rail:!!t.barrierContact, off:!!t.offroad, hits:t.barrierHits||0};}));
  if(rows.length>3 && rows[rows.length-1].off) break; }
await p.keyboard.up('d'); await p.keyboard.up('w');
const pick=(i)=>rows[i]?rows[i]:null;
console.log(JSON.stringify({n:rows.length, first:pick(0), mid:pick(Math.floor(rows.length/2)), last:pick(rows.length-1), anyOff:rows.some(r=>r.off), anyRail:rows.some(r=>r.rail), maxX:Math.max(...rows.map(r=>Math.abs(r.x))), maxYaw:Math.max(...rows.map(r=>Math.abs(r.yaw)))},null,1));
await b.close();
