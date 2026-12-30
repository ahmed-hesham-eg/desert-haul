const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root='/workspace/truck-phase0';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8125,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:8125/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1200);
const out=[];
for(const arcDeg of [30,60,120,180]){
  const r=await p.evaluate(async(arcDeg)=>{
    const el=document.getElementById('wheel');const rect=el.getBoundingClientRect();
    const cx=rect.left+rect.width/2, cy=rect.top+rect.height/2, rad=0.8*rect.width/2;
    const mk=(t,x,y)=>new PointerEvent(t,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:91,pointerType:'touch',isPrimary:true});
    el.dispatchEvent(mk('pointerdown',cx+rad,cy));
    const a=arcDeg*Math.PI/180;
    el.dispatchEvent(mk('pointermove',cx+Math.cos(a)*rad,cy+Math.sin(a)*rad));
    await new Promise(r=>setTimeout(r,900));
    const tf=document.getElementById('wheelInner').style.transform;
    const m=/rotate\(([-0-9.]+)rad\)/.exec(tf);
    return {arcDeg, transform:tf, innerDeg:m?+(parseFloat(m[1])*180/Math.PI).toFixed(2):null,
      wheelDeg:window.__STATS.wheelDeg, steer:window.__STATS.steer, dzPx:window.__STATS.dzPx, dzRad:window.__STATS.dzRad,
      spinRotZ:+window.__truck.cab.wheelSpin.rotation.z.toFixed(4)};
  },arcDeg);
  out.push(r);
  await p.evaluate(()=>{const el=document.getElementById('wheel');const rect=el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:rect.left+10,clientY:rect.top+10,pointerId:91,pointerType:'touch',isPrimary:true}));});
  await sleep(2200);
}
console.log(JSON.stringify(out,null,1));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
