import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:800,height:450,deviceScaleFactor:1});
const out={samples:[],errs:[]};
p.on('console',m=>{if(m.type()==='error')out.errs.push(m.text().slice(0,120));});
const snap=async(tag)=>{ out.samples.push(await p.evaluate((tag)=>{
  const q=window.__DH_QA, st=window.__STATS||{};
  const end=document.querySelector('.dh-end, #endcard, [class*=end]');
  const o=q&&q.pos?q.pos():null;
  return {tag, along:o?o.along:null, z:o?o.z:null, speed:o?o.speed:null, yaw:o?o.yaw:null,
    card:(document.querySelector('#track')||{}).textContent||null,
    lbl:((document.querySelector('#lbl')||{}).textContent)||null,
    endShown: !!(end && end.offsetParent !== null), endClass: end?end.className:null,
    odometer: st.odometer, frames:(window.__LOOP||{}).frames};
},tag)); };
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1500));
  // 1. spawn 1850: does the card read 1850 rather than 1760?
  await p.evaluate(()=>window.__DH_QA.spawnAt(1850)); await new Promise(r=>setTimeout(r,800)); await snap('spawn1850');
  await p.evaluate(()=>window.__DH_QA.spawnAt(1990)); await new Promise(r=>setTimeout(r,800)); await snap('spawn1990');
  // 2. drive to the end and see whether the finish fires
  await p.keyboard.down('ArrowUp');
  for (let i=0;i<6;i++){ await new Promise(r=>setTimeout(r,2000)); await snap('end+'+(i+1)*2+'s'); }
  await p.keyboard.up('ArrowUp');
  // 3. monotonic weave: spawn 1200, steer both ways while driving
  await p.evaluate(()=>window.__DH_QA.spawnAt(1200)); await new Promise(r=>setTimeout(r,600));
  await p.keyboard.down('ArrowUp');
  const seq=[];
  for (let i=0;i<8;i++){
    const k = i%2===0?'ArrowLeft':'ArrowRight';
    await p.keyboard.down(k); await new Promise(r=>setTimeout(r,700)); await p.keyboard.up(k);
    await new Promise(r=>setTimeout(r,700)); await snap('weave'+i);
  }
  await p.keyboard.up('ArrowUp');
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p7.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
