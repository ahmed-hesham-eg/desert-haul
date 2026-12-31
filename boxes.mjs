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
await p.evaluate(()=>{const r=window.__renderer; r.setPixelRatio(1); r.setSize(r.domElement.clientWidth,r.domElement.clientHeight,false);});
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene; let cam=null; scene.traverse(o=>{if(o.isCamera)cam=o;}); scene.updateMatrixWorld(true);
  const W=window.innerWidth,H=window.innerHeight;
  const box=(o)=>{const bx=new THREE.Box3().setFromObject(o); let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(const sx of [bx.min.x,bx.max.x])for(const sy of [bx.min.y,bx.max.y])for(const sz of [bx.min.z,bx.max.z]){const q=new THREE.Vector3(sx,sy,sz).project(cam);const px=(q.x+1)/2*W,py=(1-q.y)/2*H;if(px<x0)x0=px;if(px>x1)x1=px;if(py<y0)y0=py;if(py>y1)y1=py;}
    return {x0:Math.round(x0),x1:Math.round(x1),y0:Math.round(y0),y1:Math.round(y1),fx0:+(x0/W).toFixed(4),fx1:+(x1/W).toFixed(4)};};
  let rim=null,faces=null,host=null; scene.traverse(o=>{if(o.name==="kit_wheelRim")rim=o; if(o.name==="Gauge_Faces")faces=o;});
  host=faces?faces.parent:null; const hs=host?host.getWorldScale(new THREE.Vector3()):null;
  const res={viewport:[W,H],scale:window.__STATS.renderScale,pr:window.__renderer.getPixelRatio(),
    rim:rim?box(rim):null, faces:faces?box(faces):null,
    hostScale:hs?[+hs.x.toFixed(4),+hs.y.toFixed(4),+hs.z.toFixed(4)]:null};
  if(rim&&faces){const a=res.rim,b2=res.faces; res.overlapPx=Math.max(0,Math.min(a.x1,b2.x1)-Math.max(a.x0,b2.x0));}
  return res;
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
