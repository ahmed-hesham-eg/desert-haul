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
await p.mouse.click(go.x,go.y);
await p.waitForFunction("window.__STATS && window.__STATS.started === true",{timeout:30000});
await p.keyboard.press("c"); await new Promise(r=>setTimeout(r,1200));
const out=await p.evaluate(()=>{
  const THREE=window.__THREE; const scene=window.__scene; let cam=null;
  scene.traverse(o=>{if(o.isCamera) cam=o;});
  scene.updateMatrixWorld(true);
  const proj=(v)=>{const q=v.clone().project(cam);return [ (q.x+1)/2, (1-q.y)/2 ];};
  const res={cam:cam?cam.type:null,fov:cam?cam.fov:null};
  let rim=null, faces=null;
  scene.traverse(o=>{if(o.name==="kit_wheelRim") rim=o; if(o.name==="Gauge_Faces") faces=o;});
  res.found={rim:!!rim,faces:!!faces};
  if(rim){ const g=rim.geometry; const pos=g.attributes.position; const v=new THREE.Vector3();
    let best=null, bestY=9; for(let i=0;i<pos.count;i++){v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld); const s=proj(v); if(s[1]<bestY){bestY=s[1];best=[s[0],s[1]];}}
    res.rimPeak=best; const wc=new THREE.Vector3(); rim.getWorldPosition(wc); res.rimCentre=proj(wc); res.rimWorld=[wc.x,wc.y,wc.z]; res.rimVerts=pos.count; }
  if(faces){ const bx=new THREE.Box3().setFromObject(faces); const c=new THREE.Vector3(); bx.getCenter(c); res.dialsCentre=proj(c); res.dialsWorld=[c.x,c.y,c.z]; }
  res.statsErrors=(window.__STATS&&window.__STATS.errors)||[];
  return res;
});
await p.evaluate(()=>{window.__scene.traverse(o=>{if(o.isDirectionalLight){o.userData.i0=o.userData.i0??o.intensity;o.intensity=o.userData.i0*0.22;}if(o.isHemisphereLight&&!o.userData.cab){o.userData.i0=o.userData.i0??o.intensity;o.intensity=o.userData.i0*0.28;}});if(window.__renderer)window.__renderer.toneMappingExposure=0.75;});
await new Promise(r=>setTimeout(r,700));
await p.screenshot({path:"/downloads/v147-stack-1598.png"});
console.log(JSON.stringify(out));
await b.close(); srv.close();
