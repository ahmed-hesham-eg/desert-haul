// Hinge behaviour: full-lock turn at speed, sample the articulation angle and the tractor yaw.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root=process.env.ROOT||'/workspace/truck-phase0';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8129,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.evaluateOnNewDocument((v)=>{window.__SCRUB_TEST=v;}, 4.0);
await p.evaluateOnNewDocument((v)=>{window.__SCRUB_TEST=v;}, 8.0);
await p.goto('http://127.0.0.1:8129/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1200);
const out=await p.evaluate(async()=>{
  const t=window.__truck;
  if (window.__SCRUB_TEST!==undefined) window.__TRAILER_SCRUB=window.__SCRUB_TEST;
  const el=document.getElementById('wheel');const r=el.getBoundingClientRect();
  const cx=r.left+r.width/2, cy=r.top+r.height/2, rad=0.8*r.width/2;
  const mk=(ty,x,y)=>new PointerEvent(ty,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:95,pointerType:'touch',isPrimary:true});
  el.dispatchEvent(mk('pointerdown',cx+rad,cy));
  const total=450*Math.PI/180,n=9;
  for(let k=1;k<=n;k++) el.dispatchEvent(mk('pointermove',cx+Math.cos(total*k/n)*rad,cy+Math.sin(total*k/n)*rad));
  for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,100)); if(Math.abs(window.__STATS.wheelDeg)>440) break;}
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}));
  await new Promise(r=>setTimeout(r,2500));
  const s=[];const t0=performance.now();
  while(performance.now()-t0<9000){
    await new Promise(r=>setTimeout(r,100));
    s.push({h:+(t.hinge||0)*180/Math.PI, v:+(t.speed*3.6).toFixed(1), yaw:+(t.yaw*180/Math.PI).toFixed(1)});
  }
  window.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowUp'}));
  el.dispatchEvent(mk('pointerup',cx+rad,cy));
  const hs=s.map(x=>Math.abs(x.h));
  return {samples:s.length, maxHinge:+Math.max(...hs).toFixed(1), lastHinge:+hs[hs.length-1].toFixed(1),
    minHinge:+Math.min(...hs).toFixed(1), vStart:s[0].v, vEnd:s[s.length-1].v,
    yawTravel:+(s[s.length-1].yaw-s[0].yaw).toFixed(1),
    first5:s.slice(0,5), last5:s.slice(-5)};
});
console.log(JSON.stringify(out));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
