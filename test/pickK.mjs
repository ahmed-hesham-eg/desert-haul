import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,160)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:70000});
const massBefore=await p.evaluate(()=>window.__truck?window.__truck.mass:null);
// REAL click on the JOBS button, exactly like a finger
const g=await p.evaluate(()=>{const b=document.getElementById('jobsBtn');const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
await p.mouse.click(g.x,g.y);
await new Promise(r=>setTimeout(r,800));
const opened=await p.evaluate(()=>({open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen()), started: document.getElementById('start').className, text:(document.body.innerText.match(/JOBS[\s\S]{0,200}/)||[''])[0].slice(0,200)}));
// find the cement job's TAKE button by text and click it for real
const btn=await p.evaluate(()=>{ const all=[...document.querySelectorAll('button')]; const cand=all.filter(e=>/cement|take|accept|haul/i.test(e.textContent||'')); return cand.map(e=>{const r=e.getBoundingClientRect();return {t:(e.textContent||'').trim().slice(0,24),x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),w:Math.round(r.width),h:Math.round(r.height)};});});
let picked=null;
if(btn.length){ const row=btn.find(x=>/CEMENT/i.test(x.t)); const take=btn.find(x=>/TAKE JOB/i.test(x.t)); if(row){await p.mouse.click(row.x,row.y); await new Promise(r=>setTimeout(r,400));} const t2=await p.evaluate(()=>{const all=[...document.querySelectorAll('button')]; const e=all.find(x=>/TAKE JOB/i.test(x.textContent||'')); if(!e)return null; const r=e.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};}); if(t2){await p.mouse.click(t2.x,t2.y);} await new Promise(r=>setTimeout(r,900)); picked=await p.evaluate(()=>({loop:window.__LOOP||null, job:(document.getElementById('dhJob')||{}).textContent, mass:window.__truck?window.__truck.mass:null, dlMass: window.__truck&&window.__truck.dl?window.__truck.dl.mass:null, open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen())})); }
console.log(JSON.stringify({massBefore,opened,btns:btn.slice(0,6),picked,errs:errs.slice(0,4)},null,1));
await b.close();
