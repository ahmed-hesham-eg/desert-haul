// Turning radius at full lock: hold the wheel at lock, drive, and measure R = distance / yaw.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root=process.env.ROOT||'/workspace/truck-phase0';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8127,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:8127/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1200);
const out=await p.evaluate(async()=>{
  const t=window.__truck;
  // hold the wheel at full lock through the touch path
  const el=document.getElementById('wheel');const r=el.getBoundingClientRect();
  const cx=r.left+r.width/2, cy=r.top+r.height/2, rad=0.8*r.width/2;
  const mk=(ty,x,y)=>new PointerEvent(ty,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:93,pointerType:'touch',isPrimary:true});
  el.dispatchEvent(mk('pointerdown',cx+rad,cy));
  const total=450*Math.PI/180; const n=9;
  for(let k=1;k<=n;k++) el.dispatchEvent(mk('pointermove',cx+Math.cos(total*k/n)*rad,cy+Math.sin(total*k/n)*rad));
  for(let i=0;i<40;i++){ await new Promise(r=>setTimeout(r,100)); if (Math.abs(window.__STATS.wheelDeg)>440) break; }
  const lockedDeg=window.__STATS.wheelDeg;
  // drive with a light constant throttle
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}));
  await new Promise(r=>setTimeout(r,1200));
  window.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowUp'}));         // settle into the turn
  const p0={x:t.pos.x,z:t.pos.z,yaw:t.yaw}, d0=t.distance;
  const samples=[];
  const t0=performance.now();
  let lastYaw=t.yaw, lastT=performance.now();
  while(performance.now()-t0 < 9000){
    await new Promise(r=>setTimeout(r,100));
    const now=performance.now(); const y=t.yaw;
    const w=(y-lastYaw)/((now-lastT)/1000);
    const R=t.speed/Math.abs(w); const kmh=t.speed*3.6; if (kmh>2 && kmh<12 && isFinite(R) && R>0.5 && R<200) samples.push({R,kmh,steer:t.steer*180/Math.PI});
    lastYaw=y; lastT=now;
  }
  samples.sort((a,b)=>a.R-b.R);
  const med=samples.length?samples[Math.floor(samples.length/2)].R:0;
  const mkmh=samples.length?samples[Math.floor(samples.length/2)].kmh:0;
  const ms=samples.length?samples[Math.floor(samples.length/2)].steer:0;
  const p1={x:t.pos.x,z:t.pos.z,yaw:t.yaw}, d1=t.distance;
  window.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowUp'}));
  el.dispatchEvent(mk('pointerup',cx+rad,cy));
  let dyaw=p1.yaw-p0.yaw;
  const dist=d1-d0;
  return {lockedDeg, steerDeg:+(t.steer*180/Math.PI).toFixed(2), speedKmh:+(t.speed*3.6).toFixed(1),
    dist:+dist.toFixed(2), dyawDeg:+(dyaw*180/Math.PI).toFixed(2),
    radius_m:(isFinite(med)?+med.toFixed(2):null), atKmh:+mkmh.toFixed(1), atSteerDeg:+ms.toFixed(2), samples:samples.length, distSign:+(dist).toFixed(1), yawRateDeg:+(samples.length?(t.speed/med*180/Math.PI):0).toFixed(2),
    wheelbase: window.__TRUCK_WHEELBASE || null};
});
console.log(JSON.stringify(out));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
