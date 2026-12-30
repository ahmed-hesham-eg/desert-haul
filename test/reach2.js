const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root='/workspace/truck-phase0';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8133,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:8133/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1200);
const out=await p.evaluate(async()=>{
  window.__steerLog=[];
  const el=document.getElementById('wheel'), r=el.getBoundingClientRect();
  const cx=r.left+r.width/2, cy=r.top+r.height/2, rw=r.width/2;
  const mk=(ty,x,y)=>new PointerEvent(ty,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:97,pointerType:'touch',isPrimary:true});
  const res={};
  // arc 288 deg in 60 steps, holding at the end
  el.dispatchEvent(mk('pointerdown', cx+rw*0.8, cy));
  for(let t=1;t<=60;t++){ const a=(Math.PI*1.6)*t/60; el.dispatchEvent(mk('pointermove', cx+Math.cos(a)*rw*0.8, cy+Math.sin(a)*rw*0.8)); await new Promise(r=>setTimeout(r,8)); }
  await new Promise(r=>setTimeout(r,900));
  res.afterArc = window.__STATS.wheelDeg;
  res.logLen = (window.__steerLog||[]).length;
  res.logTail = (window.__steerLog||[]).slice(-3);
  el.dispatchEvent(mk('pointerup', cx+rw*0.8, cy));
  return res;
});
console.log(JSON.stringify(out,null,1));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
