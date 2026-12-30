// full lock held directly on the road-wheel angle, so the arch/tyre gap can be photographed
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,700));
const m = await p.evaluate(() => {
  const T=window.__truck, D=57.29578;
  T.steer = T.steerLock;   // the real full lock the physics allows
  window.__step(2);
  const ack = T.ackermann(T.steer);
  return { roadDeg:+(T.steer*D).toFixed(2), innerDeg:+(Math.max(ack.left,ack.right)*D).toFixed(2), outerDeg:+(Math.min(ack.left,ack.right)*D).toFixed(2),
    drawn: (T.scaniaWheels||[]).map(w=>({n:w.pivot.name, deg:+(w.pivot.rotation.y*D).toFixed(2)})),
    semi: (T.wheels||[]).filter(w=>w.steer).map(w=>({n:w.node.name, deg:+(w.node.rotation.y*D).toFixed(2)})) };
});
await p.screenshot({path:'/downloads/v32-fulllock-chase.png'});
// camera placed RELATIVE to the truck: forward +z rotated by yaw, right = (cos, -sin)
const place = (fwd, right, up, tfwd, tright, tup) => p.evaluate(([fwd, right, up, tfwd, tright, tup]) => {
  const T = window.__truck, fx = Math.sin(T.yaw), fz = Math.cos(T.yaw), rx = Math.cos(T.yaw), rz = -Math.sin(T.yaw);
  window.__setCam(
    T.pos.x + fx * fwd + rx * right, up, T.pos.z + fz * fwd + rz * right,
    T.pos.x + fx * tfwd + rx * tright, tup, T.pos.z + fz * tfwd + rz * tright);
}, [fwd, right, up, tfwd, tright, tup]);
await place(0.6, 5.4, 1.0, 2.4, 0.6, 0.75);
await new Promise(r=>setTimeout(r,700)); await p.screenshot({path:'/downloads/v32-fulllock-side.png'});
await place(7.2, 2.6, 1.25, 2.0, 0.2, 0.7);
await new Promise(r=>setTimeout(r,700)); await p.screenshot({path:'/downloads/v32-fulllock-front.png'});
await place(4.6, 2.4, 0.55, 2.2, 0.9, 0.55);
await new Promise(r=>setTimeout(r,700)); await p.screenshot({path:'/downloads/v32-fulllock-arch.png'});
await place(-3.6, 2.2, 0.6, 2.2, 0.9, 0.6);
await new Promise(r=>setTimeout(r,700)); await p.screenshot({path:'/downloads/v32-fulllock-archback.png'});
console.log(JSON.stringify(m,null,1));
await b.close(); srv.close();
