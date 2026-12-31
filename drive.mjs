
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import puppeteer from "puppeteer-core";
const ROOT="/workspace/tp-fresh";
const MIME={".html":"text/html",".js":"text/javascript",".css":"text/css",".glb":"model/gltf-binary",".ogg":"audio/ogg",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png",".wasm":"application/wasm",".json":"application/json",".webmanifest":"application/manifest+json"};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split("?")[0]);const f=path.join(ROOT,u==="/"?"/index.html":u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end("nf");return;}s.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,"127.0.0.1",r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader","--window-size=844,390"]});
const p=await b.newPage(); await p.setViewport({width:844,height:390});
await p.goto("http://127.0.0.1:"+port+"/index.html",{waitUntil:"domcontentloaded",timeout:60000});
await p.waitForFunction("window.__READY === true",{timeout:120000});
const go=await p.evaluate(()=>{const r=document.getElementById("go").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction("window.__STATS && window.__STATS.started === true",{timeout:30000});
await new Promise(r=>setTimeout(r,1500));
const before=await p.evaluate(()=>({speed:window.__STATS.speed, gear:window.__STATS.gear, rpm:window.__STATS.rpm}));
await p.keyboard.down("w");
await new Promise(r=>setTimeout(r,6000));
const after=await p.evaluate(()=>({speed:window.__STATS.speed, gear:window.__STATS.gear, rpm:window.__STATS.rpm, thr:window.__STATS.thr}));
await p.keyboard.up("w");
const map=await p.evaluate(()=>{
  const c=document.getElementById("dhMapCanvas"); if(!c) return {found:false};
  const ctx=c.getContext("2d"); const d=ctx.getImageData(0,0,c.width,c.height).data;
  let lit=0; for(let i=0;i<d.length;i+=4){ if(d[i]+d[i+1]+d[i+2] > 90) lit++; }
  return {found:true, w:c.width, h:c.height, litPixels:lit};
});
console.log(JSON.stringify({before,after,map}));
await b.close(); srv.close();
