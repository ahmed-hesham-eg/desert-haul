import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:800,height:450,deviceScaleFactor:1});
const out={samples:[],errs:[]};
p.on('console',m=>{if(m.type()==='error')out.errs.push(m.text().slice(0,120));});
const snap=async(tag)=>{ const s=await p.evaluate((tag)=>{
  const q=window.__DH_QA, st=window.__STATS||{}, lp=window.__LOOP||{};
  const o = q&&q.pos?q.pos():null;
  return {tag, pos:o, frames: lp.frames!=null?lp.frames:null, errors: st.errors||null,
    stats: {roadZ:st.roadZ, odometer:st.odometer, distance:st.distance, gear:st.gear, speed:st.speed, offroad:st.offroad, laneOffset:st.laneOffset}};
},tag); out.samples.push(s); };
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1500));
  out.spawnOk = await p.evaluate(()=>!!(window.__DH_QA&&window.__DH_QA.spawnAt&&window.__DH_QA.spawnAt(1850)));
  await new Promise(r=>setTimeout(r,600));
  await p.keyboard.down('ArrowUp');
  for (let i=0;i<6;i++){ await new Promise(r=>setTimeout(r,2000)); await snap('1850+'+((i+1)*2)+'s'); }
  await p.keyboard.up('ArrowUp');
  out.spawnOk2 = await p.evaluate(()=>window.__DH_QA.spawnAt(1990));
  await new Promise(r=>setTimeout(r,500));
  await p.keyboard.down('ArrowUp');
  for (let i=0;i<5;i++){ await new Promise(r=>setTimeout(r,2000)); await snap('1990+'+((i+1)*2)+'s'); }
  await p.keyboard.up('ArrowUp');
  await p.screenshot({path:'/downloads/end1990.png'});
  // off-road: spawn mid-route, steer hard right to leave the road, then straight throttle
  out.spawnOk3 = await p.evaluate(()=>window.__DH_QA.spawnAt(1500));
  await new Promise(r=>setTimeout(r,500));
  await p.keyboard.down('ArrowUp'); await p.keyboard.down('ArrowRight');
  await new Promise(r=>setTimeout(r,3000));
  await p.keyboard.up('ArrowRight');
  for (let i=0;i<6;i++){ await new Promise(r=>setTimeout(r,2000)); await snap('offroad+'+((i+1)*2)+'s'); }
  await p.keyboard.up('ArrowUp');
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p6.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
