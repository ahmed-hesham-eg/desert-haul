import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:800,height:450,deviceScaleFactor:1});
const out={samples:[],errs:[]};
p.on('console',m=>{if(m.type()==='error')out.errs.push(m.text().slice(0,120));});
const rd=async()=>p.evaluate(()=>{
  const q=window.__DH_QA, o=q&&q.pos?q.pos():null;
  let d=null; try{ d=q&&q.dbg?q.dbg():null; }catch(e){}
  let lf=null; try{ const f=window.__roadFrame?window.__roadFrame(o.x,o.z):null; lf=f?f.laneOffset:null; }catch(e){}
  return {kmh:o?o.speed:null, along:o?o.along:null, lane:lf, off:d?d.offroad:null,
    rpm:d?d.weRpm:null, gear:d?d.gear:null, locked:d?d.locked:null, slipping:d?d.slipping:null,
    slip:d?d.slip:null, Tc:d?d.Tc:null, cap:d?d.cap:null, slipPower:d?d.slipPower:null,
    slipEnergy:d?d.slipEnergy:null, wheelForce:d?d.wheelForce:null, roadLoad:d?d.roadLoad:null};
});
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1200));
  await p.evaluate(()=>window.__DH_QA.spawnAt(600));
  await new Promise(r=>setTimeout(r,600));
  // creep up to ~13 km/h then drift right off the road with throttle held
  await p.keyboard.down('ArrowUp');
  for (let i=0;i<4;i++){ await new Promise(r=>setTimeout(r,900)); out.samples.push({tag:'accel'+i, ...(await rd())}); }
  await p.keyboard.down('ArrowRight'); await new Promise(r=>setTimeout(r,1200)); await p.keyboard.up('ArrowRight');
  for (let i=0;i<14;i++){
    if (i%4===3){ await p.keyboard.down('ArrowRight'); await new Promise(r=>setTimeout(r,500)); await p.keyboard.up('ArrowRight'); }
    await new Promise(r=>setTimeout(r,1200));
    out.samples.push({tag:'drift'+i, ...(await rd())});
  }
  await p.keyboard.up('ArrowUp');
  await p.screenshot({path:'/downloads/strand-800.png'});
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p10.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
