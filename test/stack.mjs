import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1598,height:719,deviceScaleFactor:1});
const logs=[]; p.on('console',m=>{const t=m.text(); if(/DASHSTACK|CLUSTERSHRINK/.test(t)) logs.push(t.slice(0,220));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
const rect=async()=>p.evaluate(()=>{
  const g=window.__truck&&window.__truck.root?window.__truck.root.getObjectByName('dashStack'):null;
  if(!g) return null;
  const cam=(window.__camera)||null;
  return {children:g.children.length, world:g.getWorldPosition(new (g.position.constructor)())};
});
const before=await rect();
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,800));
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
await p.screenshot({path:'/downloads/stack-parked-v138.png'});
// drive 25 m forward and shoot again: the stack must stay on the dash
await p.keyboard.down('w'); await new Promise(r=>setTimeout(r,9000)); await p.keyboard.up('w');
await new Promise(r=>setTimeout(r,600));
const odo=await p.evaluate(()=>window.__truck?window.__truck.odometer:0);
await p.screenshot({path:'/downloads/stack-driven-v138.png'});
console.log(JSON.stringify({logs, before, odo:+odo.toFixed(1)},null,1));
await b.close();
