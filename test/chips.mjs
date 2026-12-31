import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1280,height:720,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,120));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,2500));
const gear=await p.evaluate(()=>{const g=document.getElementById('gearsel'); if(!g)return null; return {txt:g.textContent.trim().slice(0,20), btns:[...g.querySelectorAll('button')].map(b=>({t:b.textContent.trim(), on:b.classList.contains('on'), bg:getComputedStyle(b).backgroundColor, color:getComputedStyle(b).color}))};});
await p.keyboard.press('c');
await new Promise(r=>setTimeout(r,1800));
await p.screenshot({path:'/downloads/cockpit-chips.png'});
// trailer: present, and does it articulate?
const trail=await p.evaluate(()=>{
  const t=window.__truck||{};
  const w=t.trailerWrap;
  const wp = w ? (()=>{const v=new (window.THREE?window.THREE.Vector3:Object)(); return null;})() : null;
  return {hasWrap: !!w, wrapChildren: w?w.children.length:0, boot: window.__BOOT&&window.__BOOT.trailer,
    yaw:+(t.yaw||0).toFixed(3), trailerYaw:+(t.trailerYaw||0).toFixed(3), art:+(t.trailerYaw-t.yaw).toFixed(3),
    coupled: !!t.coupled, pos:[+(t.pos?t.pos.x:0).toFixed(2), +(t.pos?t.pos.z:0).toFixed(2)]};
});
// drive and turn, then read the articulation angle again
await p.keyboard.press('c');
await p.keyboard.down('w');
await new Promise(r=>setTimeout(r,9000));
const straight=await p.evaluate(()=>{const t=window.__truck||{};return {kmh:+(t.speed*3.6).toFixed(1), art:+(t.trailerYaw-t.yaw).toFixed(3), yaw:+(t.yaw||0).toFixed(3)};});
await p.keyboard.down('a');
await new Promise(r=>setTimeout(r,7000));
const turning=await p.evaluate(()=>{const t=window.__truck||{};return {kmh:+(t.speed*3.6).toFixed(1), art:+(t.trailerYaw-t.yaw).toFixed(3), yaw:+(t.yaw||0).toFixed(3), trailerYaw:+(t.trailerYaw||0).toFixed(3)};});
await p.keyboard.up('a'); await p.keyboard.up('w');
console.log(JSON.stringify({gear, trail, straight, turning, errs:errs.filter(e=>!/DASHSTACK/.test(e)).slice(0,4)},null,1));
await b.close();
