import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,150)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
// 1. the row tap
const g=await p.evaluate(()=>{const b=document.getElementById('jobsBtn');const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
await p.mouse.click(g.x,g.y); await new Promise(r=>setTimeout(r,600));
const rects=await p.evaluate(()=>[...document.querySelectorAll('.dh-jobs__row')].map(r=>{const q=r.getBoundingClientRect();return [Math.round(q.left),Math.round(q.top),Math.round(q.width),Math.round(q.height)];}));
const [x,y,w,h]=rects[2];
const tgt=await p.evaluate(([x,y])=>{const e=document.elementFromPoint(x,y);return e?e.tagName+'.'+e.className:null;},[x+w/2,y+h/2]);
await p.mouse.click(x+Math.round(w/2), y+Math.round(h/2)); await new Promise(r=>setTimeout(r,500));
const sel=await p.evaluate(()=>({on:[...document.querySelectorAll('.dh-jobs__row')].map(r=>r.className.includes('on')), card:(document.body.innerText.match(/JOB \d OF \d/)||[''])[0]}));
const tk=await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(x=>/TAKE JOB/i.test(x.textContent||'')); if(!e)return null; const r=e.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
if(tk){ await p.mouse.click(tk.x,tk.y); await new Promise(r=>setTimeout(r,900)); }
const after=await p.evaluate(()=>({loop:window.__LOOP||null, job:(document.getElementById('dhJob')||{}).textContent, mass:window.__truck?window.__truck.mass:null, dl:window.__truck&&window.__truck.dl?window.__truck.dl.mass:null}));
// 2. the night preset on a parked truck
await p.evaluate(()=>window.__timeOfDayApi.set(3));
await p.waitForFunction('window.__timeOfDayApi.settled===true',{timeout:15000}).catch(()=>{});
await new Promise(r=>setTimeout(r,300));
const night=await p.evaluate(()=>({st:{index:window.__timeOfDayApi.index,night:window.__timeOfDayApi.night,settled:window.__timeOfDayApi.settled}, hl:window.__lightStats&&window.__lightStats().headlights, nightW:window.__lightStats&&window.__lightStats().nightW, speed:window.__truck?window.__truck.speed:null}));
console.log(JSON.stringify({tgt,rects,sel,after,night,errs:errs.slice(0,4)},null,1));
await b.close();
