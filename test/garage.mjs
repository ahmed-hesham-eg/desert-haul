import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const logs=[],errs=[]; p.on('console',m=>{const t=m.text(); if(/GARAGE|run tick|end screen/.test(t)) logs.push(t.slice(0,120)); if(m.type()==='error')errs.push(t.slice(0,140));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
const before=await p.evaluate(()=>({engine:window.__truck.engineId, showEnd:typeof (window.DesertHud&&window.DesertHud.showEnd), garage:typeof (window.DesertGarage&&window.DesertGarage.open)}));
await p.evaluate(()=>{ const e=document.querySelector('#dhGarage'); if(e) e.click(); });
await new Promise(r=>setTimeout(r,800));
const opened=await p.evaluate(()=>({open: !!(window.DesertGarage&&window.DesertGarage.isOpen&&window.DesertGarage.isOpen()), truck:(document.body.innerText.match(/THA \d+/g)||[]).slice(0,2)}));
// next truck, then drive
const nx=await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(x=>/›|next|>/i.test(x.textContent||'')&&x.getBoundingClientRect().width>20); if(!e)return null; const r=e.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
if(nx){ await p.mouse.click(nx.x,nx.y); await new Promise(r=>setTimeout(r,500)); }
const mid=await p.evaluate(()=>(document.body.innerText.match(/THA \d+ \d\/\d|ENGINE|hp/gi)||[]).slice(0,3));
const drv=await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(x=>/drive this truck/i.test(x.textContent||'')); if(!e)return null; const r=e.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
if(drv){ await p.mouse.click(drv.x,drv.y); await new Promise(r=>setTimeout(r,800)); }
const after=await p.evaluate(()=>({engine:window.__truck.engineId, open: !!(window.DesertGarage&&window.DesertGarage.isOpen&&window.DesertGarage.isOpen()), dlEngine:window.__truck.dl&&window.__truck.dl.engine}));
console.log(JSON.stringify({before,opened,mid,after,logs,errs:errs.slice(0,3)},null,1));
await b.close();
