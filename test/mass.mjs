import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,140));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
const click=async(sel,text)=>{const r=await p.evaluate((s,t)=>{const els=[...document.querySelectorAll(s)]; const e=t?els.find(x=>new RegExp(t,'i').test(x.textContent||'')):els[0]; if(!e)return null; const q=e.getBoundingClientRect(); if(q.width<2)return null; return {x:Math.round(q.left+q.width/2),y:Math.round(q.top+q.height/2)};},sel,text); if(r) await p.mouse.click(r.x,r.y); return r;};
// heavier truck first (620 = default), then the board with cement
await click('#jobsBtn'); await new Promise(r=>setTimeout(r,600));
const rows=await p.evaluate(()=>[...document.querySelectorAll('.dh-jobs__row')].map(r=>{const q=r.getBoundingClientRect();return [Math.round(q.left+q.top*0+Math.round(q.width/2)),Math.round(q.top+q.height/2)];}));
const cement=await p.evaluate(()=>{const e=[...document.querySelectorAll('.dh-jobs__row')].find(x=>/cement/i.test(x.textContent||'')); if(!e)return null; const q=e.getBoundingClientRect(); return {x:Math.round(q.left+q.width/2),y:Math.round(q.top+q.height/2)};});
if(cement) await p.mouse.click(cement.x,cement.y);
await new Promise(r=>setTimeout(r,400));
await click('button','TAKE JOB'); await new Promise(r=>setTimeout(r,900));
const heavy=await p.evaluate(()=>({engine:window.__truck.engineId, mass:window.__truck.mass, tare:window.__truck.tareMass, job:(window.__LOOP||{}).job}));
// now the lighter truck, then the same job
await p.evaluate(()=>{ if(window.__startGame) {} });
await click('#dhGarage'); await new Promise(r=>setTimeout(r,700));
await click('button','›'); await new Promise(r=>setTimeout(r,400));
await click('button','Drive this truck'); await new Promise(r=>setTimeout(r,800));
const light=await p.evaluate(()=>({engine:window.__truck.engineId, mass:window.__truck.mass, tare:window.__truck.tareMass}));
// take the same job again
await click('#jobsBtn'); await new Promise(r=>setTimeout(r,600));
const c2=await p.evaluate(()=>{const e=[...document.querySelectorAll('.dh-jobs__row')].find(x=>/cement/i.test(x.textContent||'')); if(!e)return null; const q=e.getBoundingClientRect(); return {x:Math.round(q.left+q.width/2),y:Math.round(q.top+q.height/2)};});
if(c2) await p.mouse.click(c2.x,c2.y); await new Promise(r=>setTimeout(r,300));
await click('button','TAKE JOB'); await new Promise(r=>setTimeout(r,900));
const after=await p.evaluate(()=>({engine:window.__truck.engineId, mass:window.__truck.mass, tare:window.__truck.tareMass, job:(window.__LOOP||{}).job}));
console.log(JSON.stringify({heavy,light,after,errs:errs.slice(0,3)},null,1));
await b.close();
