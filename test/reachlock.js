// How far can a player actually turn the wheel with a finger on an 844x390 screen?
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root='/workspace/truck-phase0';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8131,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:8131/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1200);
const out=await p.evaluate(async()=>{
  const el=document.getElementById('wheel'), r=el.getBoundingClientRect();
  const cx=r.left+r.width/2, cy=r.top+r.height/2, rw=r.width/2;
  const mk=(ty,x,y)=>new PointerEvent(ty,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:97,pointerType:'touch',isPrimary:true});
  const res={rect:{w:Math.round(r.width),h:Math.round(r.height),x:Math.round(r.left),y:Math.round(r.top),cx:Math.round(cx),cy:Math.round(cy)}, viewport:{w:innerWidth,h:innerHeight}};
  // 1) a single straight horizontal drag across the whole screen, starting on the rim
  el.dispatchEvent(mk('pointerdown', cx+rw*0.8, cy));
  for(let x=cx+rw*0.8; x<innerWidth-4; x+=8){ el.dispatchEvent(mk('pointermove', x, cy)); await new Promise(r=>setTimeout(r,4)); }
  res.straightRight = window.__STATS.wheelDeg;
  el.dispatchEvent(mk('pointerup', innerWidth-4, cy));
  await new Promise(r=>setTimeout(r,1500));
  // 2) four re-grabbed straight drags, the way a player would pump the wheel
  for(let k=0;k<4;k++){
    el.dispatchEvent(mk('pointerdown', cx+rw*0.8, cy));
    for(let x=cx+rw*0.8; x<innerWidth-4; x+=8){ el.dispatchEvent(mk('pointermove', x, cy)); await new Promise(r=>setTimeout(r,4)); }
    el.dispatchEvent(mk('pointerup', innerWidth-4, cy));
    await new Promise(r=>setTimeout(r,300));
  }
  res.fourStraightDrags = window.__STATS.wheelDeg;
  // 3) a circular arc around the centre, the way the handler models the finger
  for(let k=0;k<1;k++){
    const a0=0, a1=Math.PI*1.6;
    el.dispatchEvent(mk('pointerdown', cx+rw*0.8, cy));
    for(let t=0;t<=60;t++){ const a=a0+(a1-a0)*t/60; el.dispatchEvent(mk('pointermove', cx+Math.cos(a)*rw*0.8, cy+Math.sin(a)*rw*0.8)); await new Promise(r=>setTimeout(r,6)); }
    el.dispatchEvent(mk('pointerup', cx+rw*0.8, cy));
  }
  await new Promise(r=>setTimeout(r,600));
  res.oneArc = window.__STATS.wheelDeg;
  res.dz = {px:window.__STATS.dzPx, rad:window.__STATS.dzRad, deg:+(window.__STATS.dzRad*180/Math.PI).toFixed(2)};
  res.lock = +(window.__STATS.lockRad*180/Math.PI).toFixed(1);
  return res;
});
console.log(JSON.stringify(out,null,1));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
