import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:800,height:450,deviceScaleFactor:1});
const out={launch:[],sand:[],errs:[]};
p.on('console',m=>{if(m.type()==='error')out.errs.push(m.text().slice(0,120));});
const rd=async()=>p.evaluate(()=>{const q=window.__DH_QA;const o=q&&q.pos?q.pos():null;let d=null;try{d=q.dbg?q.dbg():null;}catch(e){}
  return {kmh:o?o.speed:null, along:o?o.along:null, locked:d?d.locked:null, slip:d?d.slip:null, cap:d?d.cap:null,
    Tc:d?d.Tc:null, weRpm:d?d.weRpm:null, gear:d?d.gear:null, slipEnergy:d?d.slipEnergy:null, wheelForce:d?d.wheelForce:null};});
try{
  await p.goto('https://ahmed-hesham-eg.github.io/desert-haul/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1500));
  await p.keyboard.down('ArrowUp');
  for (let i=0;i<12;i++){ await new Promise(r=>setTimeout(r,1000)); out.launch.push(await rd()); }
  await p.keyboard.up('ArrowUp');
  // sand strand: leave the road, stop, then full throttle
  await p.evaluate(()=>window.__DH_QA.spawnAt(1200)); await new Promise(r=>setTimeout(r,600));
  await p.keyboard.down('ArrowUp'); await p.keyboard.down('ArrowRight');
  await new Promise(r=>setTimeout(r,3500));
  await p.keyboard.up('ArrowRight');
  await new Promise(r=>setTimeout(r,1500));
  await p.keyboard.up('ArrowUp');
  await p.keyboard.down('ArrowDown'); await new Promise(r=>setTimeout(r,4000)); await p.keyboard.up('ArrowDown');
  out.beforeSand = await rd();
  await p.keyboard.down('ArrowUp');
  for (let i=0;i<8;i++){ await new Promise(r=>setTimeout(r,1000)); out.sand.push(await rd()); }
  await p.keyboard.up('ArrowUp');
  await p.screenshot({path:'/downloads/sand-live-800.png'});
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p9live.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
