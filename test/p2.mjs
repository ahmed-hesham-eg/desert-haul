import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1598,height:719,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160));});
await p.goto('https://ahmed-hesham-eg.github.io/desert-haul/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:120000});
const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
await p.mouse.click(go.x,go.y);
await new Promise(r=>setTimeout(r,1500));
await p.keyboard.press('c');
await new Promise(r=>setTimeout(r,1800));
const out=await p.evaluate(()=>{
  const g=document.getElementById('dhGauge'); const cs=g?getComputedStyle(g):null;
  const chip=document.querySelector('#gearsel button')||document.querySelector('#hitch');
  const ccs=chip?getComputedStyle(chip):null;
  const w=document.getElementById('wheel');
  return {body:document.body.className, gauge:g?{disp:cs.display,rect:(r=>[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)])(g.getBoundingClientRect())}:null,
    wheel:w?(r=>[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)])(w.getBoundingClientRect()):null,
    chip:chip?{id:chip.id||chip.className,bg:ccs.backgroundColor,color:ccs.color}:null,
    mirror:window.__MIRROR||null, errs:(window.__STATS&&window.__STATS.errors)||null};
});
await p.screenshot({path:'/downloads/cockpit-live-1424.png'});
console.log(JSON.stringify({out,consoleErrs:errs.slice(0,5)},null,1));
await b.close();
