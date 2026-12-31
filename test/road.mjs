import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,140));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
const onRoad=await p.evaluate(()=>{const t=window.__truck; const f=window.__roadFrame(t.pos.x,t.pos.z); return {pos:[+t.pos.x.toFixed(2),+t.pos.z.toFixed(2)], f:{laneOffset:+f.laneOffset.toFixed(2), roadHeading:+f.roadHeading.toFixed(3), along:+f.alongM.toFixed(1), dist:+f.dist.toFixed(2)}, offroad:t.offroad};});
// sample the frame 30 m to the left of the road and 200 m ahead: valid off-road, signed
const off=await p.evaluate(()=>{const t=window.__truck; const f=window.__roadFrame(t.pos.x+30,t.pos.z+200); const g=window.__roadFrame(t.pos.x-30,t.pos.z+200); return {plus30:{laneOffset:+f.laneOffset.toFixed(2), heading:+f.roadHeading.toFixed(3), dist:+f.dist.toFixed(1)}, minus30:{laneOffset:+g.laneOffset.toFixed(2), heading:+g.roadHeading.toFixed(3), dist:+g.dist.toFixed(1)}};});
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,700));
// drive straight off the road: hold left+throttle, then measure speed off-road
await p.keyboard.down('w'); await p.keyboard.down('a');
await new Promise(r=>setTimeout(r,9000));
await p.keyboard.up('a');
await new Promise(r=>setTimeout(r,7000));
const offd=await p.evaluate(()=>({offroad:window.__truck.offroad, kmh:+(window.__truck.speed*3.6).toFixed(1), lane:+window.__roadFrame(window.__truck.pos.x,window.__truck.pos.z).laneOffset.toFixed(1)}));
await p.keyboard.up('w');
console.log(JSON.stringify({onRoad,off,offd,errs:errs.slice(0,3)},null,1));
await b.close();
