// Which way does the cockpit wheel turn for a right input, and which way does the truck go?
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean2';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
const w=await p.evaluate(()=>{const r=document.getElementById('wheel').getBoundingClientRect();return{cx:r.left+r.width/2,cy:r.top+r.height/2,R:r.width/2};});
const drive=(dir)=>p.evaluate(async (d)=>{
  const t=window.__truck; t.speed=8; if(t.dl) t.dl.v=8;
  const y0=t.yaw;
  window.__STEER_DIR = d;
  return { y0 };
}, dir);
const sample=()=>p.evaluate(()=>{const t=window.__truck; const s=t.cab.wheelSpin;
  return { spinZ:+s.rotation.z.toFixed(3), steerInput:+(window.__STATS.steerIn||0).toFixed(3), roadDeg:+(window.__STATS.steer*57.3).toFixed(1), yaw:+t.yaw.toFixed(4) };});
const dragTo=(frac)=>p.evaluate(async (f)=>{
  const el=document.getElementById('wheel'); const r=el.getBoundingClientRect();
  const cx=r.left+r.width/2, cy=r.top+r.height/2, R=r.width/2;
  const a=-90+f*70;
  const ev=(type,x,y)=>{ const e=new PointerEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1,pointerType:'touch',isPrimary:true}); el.dispatchEvent(e); };
  ev('pointerdown',cx,cy-R*0.8);
  for(let i=1;i<=12;i++){const ang=-90+(a+90)*i/12; ev('pointermove',cx+Math.cos(ang*Math.PI/180)*R*0.8, cy+Math.sin(ang*Math.PI/180)*R*0.8); await new Promise(r=>setTimeout(r,20));}
  await new Promise(r=>setTimeout(r,300));
  const out={}; return out;
}, frac);
const results={};
for (const [name,frac] of [['right',1],['left',-1]]) {
  await drive(name);
  await dragTo(frac);
  await new Promise(r=>setTimeout(r,900));
  results[name]=await sample();
  await p.screenshot({path:'/downloads/wheel-'+name+'.png'});
  await p.evaluate(()=>{ const el=document.getElementById('wheel'); const e=new PointerEvent('pointerup',{bubbles:true,pointerId:1,pointerType:'touch',isPrimary:true}); el.dispatchEvent(e); });
  await new Promise(r=>setTimeout(r,300));
}
console.log(JSON.stringify(results,null,1));
await b.close(); srv.close();
