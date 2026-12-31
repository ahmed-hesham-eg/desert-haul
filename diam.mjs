
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import puppeteer from "puppeteer-core";
const ROOT="/workspace/tp-fresh";
const MIME={".html":"text/html",".js":"text/javascript",".css":"text/css",".glb":"model/gltf-binary",".ogg":"audio/ogg",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png",".wasm":"application/wasm",".json":"application/json",".webmanifest":"application/manifest+json"};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split("?")[0]);const f=path.join(ROOT,u==="/"?"/index.html":u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end("nf");return;}s.writeHead(200,{"content-type":MIME[path.extname(f)]||"application/octet-stream","cache-control":"no-store"});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,"127.0.0.1",r)); process.env.PORTX=String(srv.address().port);
const b=await puppeteer.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader","--window-size=1598,719"]});
const p=await b.newPage(); await p.setViewport({width:1598,height:719});
await p.goto("http://127.0.0.1:"+process.env.PORTX+"/index.html",{waitUntil:"domcontentloaded",timeout:90000});
await p.waitForFunction("window.__READY === true",{timeout:150000});
const go=await p.evaluate(()=>{const r=document.getElementById("go").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction("window.__STATS && window.__STATS.started === true",{timeout:40000});
await p.keyboard.press("c"); await new Promise(r=>setTimeout(r,1500));
await p.evaluate(()=>{document.querySelectorAll("#wheel, #hud, .dh-steer, #hitch, #gearsel, #panel, .panel, .dh-icons").forEach(e=>{e.style.display="none";});});
await p.evaluate(()=>{const r=window.__renderer; r.setPixelRatio(1); r.setSize(r.domElement.clientWidth,r.domElement.clientHeight,false);});
await p.evaluate(()=>{window.__scene.traverse(o=>{if(o.isDirectionalLight){o.userData.i0=o.userData.i0??o.intensity;o.intensity=o.userData.i0*0.22;}if(o.isHemisphereLight&&!o.userData.cab){o.userData.i0=o.userData.i0??o.intensity;o.intensity=o.userData.i0*0.28;}});if(window.__renderer)window.__renderer.toneMappingExposure=0.75;});
await new Promise(r=>setTimeout(r,800));
const stamp=await p.evaluate(()=>{const s=document.querySelector("script[src*=bundle]");return s?s.getAttribute("src"):"?";});
await p.screenshot({path:"/downloads/LIVE-v136-dusk-1598.png"});
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene; let cam=null;
  scene.traverse(o=>{if(o.isCamera)cam=o;});
  scene.updateMatrixWorld(true); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  const W=window.innerWidth,H=window.innerHeight; const v=new THREE.Vector3();
  const proj=(pt)=>{const q=pt.clone().applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);return [(q.x+1)/2*W,(1-q.y)/2*H];};
  let rim=null,fc=null; scene.traverse(o=>{if(o.name==="kit_wheelRim")rim=o; if(o.name==="Gauge_Faces")fc=o;});
  if(!rim||!fc) return {err:"missing", rim:!!rim, faces:!!fc};
  const bx=new THREE.Box3().setFromObject(fc); const c=new THREE.Vector3(); bx.getCenter(c);
  const fcb=[proj(bx.min.clone()),proj(bx.max.clone())];
  const faceW=Math.abs(fcb[1][0]-fcb[0][0]); const faceMidY=(fcb[0][1]+fcb[1][1])/2;
  const pos=rim.geometry.attributes.position; const P=[];
  for(let i=0;i<pos.count;i++){v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld); P.push(proj(v));}
  let best=0,bestRow=0,bestLo=0,bestHi=0;
  for(let row=300;row<719;row+=4){ let lo=1e9,hi=-1e9,nn=0; for(const s of P){ if(Math.abs(s[1]-row)<6){ if(s[0]<lo)lo=s[0]; if(s[0]>hi)hi=s[0]; nn++; } } if(nn>4 && hi-lo>best){ best=hi-lo; bestRow=row; bestLo=lo; bestHi=hi; } }
  const lo=bestLo,hi=bestHi,n=P.length;
  return {viewport:[W,H],scale:window.__STATS.renderScale,pr:window.__renderer.getPixelRatio(),
    faceW:Math.round(faceW), faceMidY:Math.round(faceMidY), faceCx:Math.round((fcb[0][0]+fcb[1][0])/2),
    rimLo:Math.round(lo), rimHi:Math.round(hi), rimW:Math.round(hi-lo), vertsAtMidRow:n,
    ratio:+(faceW/best).toFixed(3), rimDiam:Math.round(best), rimDiamRow:bestRow, rimLoX:Math.round(bestLo), rimHiX:Math.round(bestHi)};
});
console.log(JSON.stringify({stamp,out}));
await b.close(); srv.close();
