import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
const g=await p.evaluate(()=>{const b=document.getElementById('jobsBtn');const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
await p.mouse.click(g.x,g.y); await new Promise(r=>setTimeout(r,600));
const before=await p.evaluate(()=>{const rows=[...document.querySelectorAll('.dh-jobs__row')];return {n:rows.length, on:rows.map(r=>r.className.includes('on')), tags:rows.map(r=>r.tagName), rects:rows.map(r=>{const q=r.getBoundingClientRect();return [Math.round(q.left),Math.round(q.top),Math.round(q.width),Math.round(q.height)];})};});
let clicked=null;
if(before.rects[2]){ const [x,y,w,h]=before.rects[2]; await p.mouse.click(x+Math.round(w/2), y+Math.round(h/2)); await new Promise(r=>setTimeout(r,500)); clicked=await p.evaluate(()=>{const rows=[...document.querySelectorAll('.dh-jobs__row')];return {on:rows.map(r=>r.className.includes('on')), card:(document.body.innerText.match(/JOB \d OF \d/)||[''])[0]};}); }
console.log(JSON.stringify({before,clicked,errs:errs.slice(0,3)},null,1));
await b.close();
