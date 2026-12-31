import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,150)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
const mid=async(sel)=>{const r=await p.evaluate((s)=>{const e=document.querySelector(s); if(!e)return null; const q=e.getBoundingClientRect(); return {x:Math.round(q.left+q.width/2),y:Math.round(q.top+q.height/2),tag:e.tagName};},sel); return r;};
// board open by real tap
let jb=await mid('#jobsBtn'); await p.mouse.click(jb.x,jb.y); await new Promise(r=>setTimeout(r,600));
const rows=await p.evaluate(()=>[...document.querySelectorAll('.dh-jobs__row')].map(r=>{const q=r.getBoundingClientRect();return [Math.round(q.left),Math.round(q.top),Math.round(q.width),Math.round(q.height)];}));
const [x,y,w,h]=rows[2]; await p.mouse.click(x+Math.round(w/2),y+Math.round(h/2)); await new Promise(r=>setTimeout(r,400));
const sel=await p.evaluate(()=>({on:[...document.querySelectorAll('.dh-jobs__row')].map(r=>r.className.includes('on')), card:(document.body.innerText.match(/JOB \d OF \d/)||[''])[0]}));
let tk=await mid('.dh-jobs__take, button'); 
const take=await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(x=>/TAKE JOB/i.test(x.textContent||'')); if(!e)return null; const r=e.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
if(take){ await p.mouse.click(take.x,take.y); await new Promise(r=>setTimeout(r,900)); }
const after=await p.evaluate(()=>({loop:window.__LOOP||null, job:(document.getElementById('dhJob')||{}).textContent, mass:window.__truck?window.__truck.mass:null, open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen())}));
// pedal by real pointer hold
const gas=await mid('#gas');
await p.mouse.move(gas.x,gas.y); await p.mouse.down(); await new Promise(r=>setTimeout(r,3500)); await p.mouse.up();
const drive=await p.evaluate(()=>({kmh:window.__truck?+(window.__truck.speed*3.6).toFixed(1):null, odo:window.__truck?+(window.__truck.odometer||0).toFixed(1):null, gasTag:document.getElementById('gas').tagName}));
// night, parked
await p.evaluate(()=>window.__timeOfDayApi.set(3));
await p.waitForFunction('window.__timeOfDayApi.settled===true',{timeout:15000}).catch(()=>{});
const night=await p.evaluate(()=>({index:window.__timeOfDayApi.index,night:window.__timeOfDayApi.night,settled:window.__timeOfDayApi.settled,hl:(window.__lightStats()||{}).headlights,nightW:(window.__lightStats()||{}).nightW}));
console.log(JSON.stringify({sel,after,drive,night,errs:errs.slice(0,4)},null,1));
await b.close();
