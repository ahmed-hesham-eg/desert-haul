// Proof that the picture moves between physics steps: one step, then draw at alpha 0, 0.5, 1.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.evaluateOnNewDocument(()=>{ window.__MANUAL=true; });
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
await p.keyboard.down('ArrowUp');
for(let k=0;k<40;k++){ await p.evaluate(()=>{ for(let i=0;i<15;i++) window.__step(1); }); await new Promise(r=>setTimeout(r,50)); }
await p.keyboard.up('ArrowUp');
const out=await p.evaluate(()=>{
  const t=window.__truck, THREE=window.__THREE;
  const read=(a)=>{ t.applyVisuals(a, {throttle:1,brake:0,steer:0,dir:1});
    const cam=window.__camera;
    return {alpha:a, rootZ:+t.root.position.z.toFixed(4), rootX:+t.root.position.x.toFixed(4), rootYaw:+t.root.rotation.y.toFixed(4),
      renderZ:+t.renderPos.z.toFixed(4), camZ:+cam.position.z.toFixed(4), trailerYaw:+t.trailerWrap.rotation.y.toFixed(4),
      steer:+t.steer.toFixed(4), prevSteer:+t.prevSteer.toFixed(4)}; };
  const before={posZ:+t.pos.z.toFixed(4), prevZ:+t.prevPos.z.toFixed(4), speed:+(t.speed*3.6).toFixed(1)};
  const a0=read(0), a5=read(0.5), a1=read(1);
  // one more physics step, then the same three draws
  window.__step(1);
  const b0=read(0), b5=read(0.5), b1=read(1);
  return {before, a0, a5, a1, b0, b5, b1};
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
