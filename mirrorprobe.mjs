
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import puppeteer from "puppeteer-core";
const ROOT="/workspace/tp-fresh";
const MIME={".html":"text/html",".js":"text/javascript",".css":"text/css",".glb":"model/gltf-binary",".ogg":"audio/ogg",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png",".wasm":"application/wasm",".json":"application/json",".webmanifest":"application/manifest+json"};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split("?")[0]);const f=path.join(ROOT,u==="/"?"/index.html":u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end("nf");return;}s.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,"127.0.0.1",r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader","--window-size=1598,719"]});
const p=await b.newPage(); await p.setViewport({width:1598,height:719});
await p.goto("http://127.0.0.1:"+port+"/index.html",{waitUntil:"domcontentloaded",timeout:60000});
await p.waitForFunction("window.__READY === true",{timeout:120000});
const go=await p.evaluate(()=>{const r=document.getElementById("go").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction("window.__STATS && window.__STATS.started === true",{timeout:30000});
await p.keyboard.press("c"); await new Promise(r=>setTimeout(r,1200));
const out=await p.evaluate(async ()=>{
  const res={};
  const t = window.__truck || (window.__scene && window.__scene.getObjectByName("truck"));
  const mir = (window.__truck && window.__truck.mirrors) || (t && t.mirrors) || null;
  res.hasTruck = !!window.__truck; res.hasMirrors = !!mir;
  const se0 = window.__world && window.__world.sunElevation;
  res.sunElevation = se0;
  if (mir) { res.interiorNow = mir.interiorLevel; }
  if (window.__world && typeof window.__world.setTimeOfDay === "function") {
    try { window.__world.setTimeOfDay(1); } catch(e) { res.setErr = String(e.message); }
    await new Promise(r=>setTimeout(r,900));
    res.sunAfter = window.__world.sunElevation;
    if (mir) res.interiorDusk = mir.interiorLevel;
  } else { res.setTimeOfDay = false; }
  return res;
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
