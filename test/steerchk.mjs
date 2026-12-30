import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
// sens 1.0 before the app initialises: this is the configuration he will judge in
await p.evaluateOnNewDocument(()=>{ try{ localStorage.setItem('dh.ctrl', JSON.stringify({mode:'wheel',sens:1.0})); }catch(e){} });
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
await new Promise(r=>setTimeout(r,500));
const sens=await p.evaluate(()=>({ctrl:window.__STATS.ctrlMode, sens:window.__STATS.ctrlSens, lockDeg:window.__STATS.steerLockDeg}));
// full lock left at a walking pace
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,1200)); await p.keyboard.up('ArrowUp');
const rim=[]; let sampling=true;
const rimLoop=(async()=>{ while(sampling){ try{ rim.push(await p.evaluate(()=>{const w=window.__truck.cab.wheel; const b=window.__truck.cab.wheelBaseQ; return +(b? w.quaternion.angleTo(b)*57.2958 : 0).toFixed(2);})); }catch(e){break;} } })();
await p.keyboard.down('ArrowLeft');
let full=null;
for(let i=0;i<90;i++){ await new Promise(r=>setTimeout(r,120)); const s=await p.evaluate(()=>({road:window.__STATS.roadDeg, lock:window.__STATS.steerLockDeg, wheel:window.__STATS.wheelDeg, v:+(window.__STATS.speed*3.6).toFixed(1)})); if(Math.abs(s.road) >= Math.abs(s.lock)-0.15){ full=s; break; } }
const geom=await p.evaluate(()=>{
  const t=window.__truck; const L=3.70, TR=2.06;
  const bike=Math.abs(t.steer); const R=L/Math.tan(bike);
  const inner=Math.atan(L/(R-TR/2))*57.2958, outer=Math.atan(L/(R+TR/2))*57.2958;
  const drawn=(t.scaniaWheels||[]).filter(w=>w.steer).map(w=>+(w.pivot.rotation.y*57.2958).toFixed(2));
  return {bicycleDeg:+(bike*57.2958).toFixed(2), rearRadius:+R.toFixed(3), innerDeg:+inner.toFixed(2), outerDeg:+outer.toFixed(2), drawnFrontWheelsDeg:drawn, mu:+(t.mu||0).toFixed(2)};
});
sampling=false; await rimLoop;
const steps=[]; for(let i=1;i<rim.length;i++){ let d=Math.abs(rim[i]-rim[i-1]); if(d>180)d=360-d; steps.push(+d.toFixed(2)); }
await p.screenshot({path:'/tmp/steer-chase.png'});
await p.keyboard.up('ArrowLeft');
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,700));
await p.screenshot({path:'/tmp/steer-cockpit.png'});
console.log(JSON.stringify({sens, full, geom, rimStepsDeg:steps, rimMaxStep:Math.max(...steps)},null,1));
await b.close(); srv.close();
