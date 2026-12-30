import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
await p.evaluateOnNewDocument(() => {
  window.__gl = { calls: 0, tris: 0, frames: 0 };
  for (const proto of [WebGLRenderingContext.prototype, (window.WebGL2RenderingContext||{}).prototype].filter(Boolean)) {
    const de = proto.drawElements, da = proto.drawArrays, dei = proto.drawElementsInstanced, dai = proto.drawArraysInstanced;
    proto.drawElements = function (m, count, t, o) { window.__gl.calls++; window.__gl.tris += count / 3; return de.apply(this, arguments); };
    proto.drawArrays = function (m, first, count) { window.__gl.calls++; window.__gl.tris += count / 3; return da.apply(this, arguments); };
    if (dei) proto.drawElementsInstanced = function (m, count, t, o, n) { window.__gl.calls++; window.__gl.tris += (count / 3) * n; return dei.apply(this, arguments); };
    if (dai) proto.drawArraysInstanced = function (m, first, count, n) { window.__gl.calls++; window.__gl.tris += (count / 3) * n; return dai.apply(this, arguments); };
  }
});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,1500));
// one clean frame: zero the counters, wait one animation frame, read
const one = await p.evaluate(async () => {
  window.__gl.calls=0; window.__gl.tris=0;
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  return { calls: window.__gl.calls, tris: Math.round(window.__gl.tris) };
});
// also a 60-frame average
const avg = await p.evaluate(async () => {
  window.__gl.calls=0; window.__gl.tris=0;
  for (let i=0;i<60;i++) await new Promise(r=>requestAnimationFrame(r));
  return { calls: +(window.__gl.calls/60).toFixed(1), tris: Math.round(window.__gl.tris/60) };
});
console.log(JSON.stringify({oneFrame:one, avg60:avg}));
await b.close(); srv.close();
