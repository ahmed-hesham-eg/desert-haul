import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,150)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
const mid=async(sel)=>{const r=await p.evaluate((s)=>{const e=document.querySelector(s); if(!e)return null; const q=e.getBoundingClientRect(); if(q.width<2)return null; return {x:Math.round(q.left+q.width/2),y:Math.round(q.top+q.height/2),tag:e.tagName};},sel); return r;};
let jb=await mid('#jobsBtn'); await p.mouse.click(jb.x,jb.y); await new Promise(r=>setTimeout(r,600));
const rows=await p.evaluate(()=>[...document.querySelectorAll('.dh-jobs__row')].map(r=>{const q=r.getBoundingClientRect();return [Math.round(q.left),Math.round(q.top),Math.round(q.width),Math.round(q.height)];}));
const [x,y,w,h]=rows[2]; await p.mouse.click(x+Math.round(w/2),y+Math.round(h/2)); await new Promise(r=>setTimeout(r,300));
const take=await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(x=>/TAKE JOB/i.test(x.textContent||'')); if(!e)return null; const r=e.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
if(take){ await p.mouse.click(take.x,take.y); await new Promise(r=>setTimeout(r,700)); }
const names=await p.evaluate(()=>[...document.querySelectorAll('button')].map(e=>(e.textContent||'').trim().slice(0,18)).filter(Boolean).slice(0,12));
const cont=await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(x=>/CONTINUE|CLOSE|BACK|DRIVE/i.test(x.textContent||'')); if(!e)return null; const r=e.getBoundingClientRect(); return {t:e.textContent.trim().slice(0,14),x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
if(cont){ await p.mouse.click(cont.x,cont.y); await new Promise(r=>setTimeout(r,800)); }
const state1=await p.evaluate(()=>({open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen()), started:window.__STARTED!==undefined?window.__STARTED:null, loop:window.__LOOP||null, startCls:document.getElementById('start').className}));
const gas=await mid('#gas');
let drive=null;
if(gas){ await p.mouse.move(gas.x,gas.y); await p.mouse.down(); await new Promise(r=>setTimeout(r,3500)); await p.mouse.up();
  drive=await p.evaluate(()=>({kmh:window.__truck?+(window.__truck.speed*3.6).toFixed(1):null, odo:window.__truck?+(window.__truck.odometer||0).toFixed(1):null})); }
console.log(JSON.stringify({names,cont,state1,gas,drive,errs:errs.slice(0,4)},null,1));
await b.close();
