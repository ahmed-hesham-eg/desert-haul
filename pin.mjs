import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import puppeteer from "puppeteer-core";
const URLX = process.argv[2] || "http://127.0.0.1:8140/index.html";
const TAG = process.argv[3] || "local";
const MIME={".html":"text/html",".js":"text/javascript",".css":"text/css",".glb":"model/gltf-binary",".ogg":"audio/ogg",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png",".wasm":"application/wasm",".json":"application/json",".webmanifest":"application/manifest+json"};
let srv=null, base=URLX;
if (URLX.startsWith("local:")) {
  const ROOT="/workspace/tp-fresh";
  srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split("?")[0]);const f=path.join(ROOT,u==="/"?"/index.html":u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end("nf");return;}s.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(s);});
  await new Promise(r=>srv.listen(0,"127.0.0.1",r)); base="http://127.0.0.1:"+srv.address().port+"/index.html";
}
const b=await puppeteer.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader","--window-size=1598,719"]});
const p=await b.newPage(); await p.setViewport({width:1598,height:719});
const logs=[]; p.on("console",m=>logs.push(m.text().slice(0,200))); p.on("pageerror",e=>logs.push("PAGEERROR "+e.message));
await p.goto(base,{waitUntil:"domcontentloaded",timeout:60000});
await p.waitForFunction("window.__READY === true",{timeout:120000});
const go=await p.evaluate(()=>{const r=document.getElementById("go").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y);
await p.waitForFunction("window.__STATS && window.__STATS.started === true",{timeout:30000});
await p.keyboard.press("c"); await new Promise(r=>setTimeout(r,1200));
await p.evaluate(()=>{document.querySelectorAll("#wheel, #hud, .dh-steer, #hitch, #gearsel, #panel, .panel").forEach(e=>{e.style.display="none";});});
await p.evaluate(()=>{const r=window.__renderer; if(r){r.setPixelRatio(1); r.setSize(r.domElement.clientWidth, r.domElement.clientHeight, false);} });
await new Promise(r=>setTimeout(r,500));
const presets=[["a",0.30,0.35,1.0],["b",0.22,0.28,0.75],["c",0.16,0.22,0.60]];
for (const [t,sunK,hemiK,exp] of presets) {
  await p.evaluate(([sunK,hemiK,exp])=>{window.__scene.traverse(o=>{if(o.isDirectionalLight){o.userData.i0=o.userData.i0??o.intensity;o.intensity=o.userData.i0*sunK;}if(o.isHemisphereLight&&!o.userData.cab){o.userData.i0=o.userData.i0??o.intensity;o.intensity=o.userData.i0*hemiK;}});if(window.__renderer)window.__renderer.toneMappingExposure=exp;},[sunK,hemiK,exp]);
  await new Promise(r=>setTimeout(r,600));
  await p.screenshot({path:"/downloads/"+TAG+"-dusk-"+t+"-1598.png"}); const st=await p.evaluate(()=>({scale:window.__STATS.renderScale,pr:window.__renderer.getPixelRatio(),w:window.__renderer.domElement.width,h:window.__renderer.domElement.height,cw:window.__renderer.domElement.clientWidth,ch:window.__renderer.domElement.clientHeight})); console.log(t+" "+JSON.stringify(st));
}
console.log(JSON.stringify({tag:TAG,stamp:await p.evaluate(()=>{const s=document.querySelector("script[src*=bundle]");return s?s.getAttribute("src"):"?";}),logs:logs.filter(l=>l.indexOf("DASHSTACK")>=0||l.indexOf("ROOFBAND")>=0||l.indexOf("PAGEERROR")>=0)}));
await b.close(); if(srv) srv.close();
