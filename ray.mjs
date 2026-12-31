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
await p.keyboard.press("c"); await new Promise(r=>setTimeout(r,1500));
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene; let cam=null; scene.traverse(o=>{if(o.isCamera)cam=o;});
  scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
  const W=window.innerWidth,H=window.innerHeight; const rc=new THREE.Raycaster(); const rows=[];
  for(const sx of [1050,1200,1350,1550]) for(const sy of [470,560,650]){
    const ndc=new THREE.Vector2((sx/W)*2-1, -(sy/H)*2+1); rc.setFromCamera(ndc,cam);
    const hits=rc.intersectObjects(scene.children,true).filter(h=>h.object.visible);
    const h=hits[0]; rows.push(h?{sx,sy,hit:h.object.name||h.object.type,pt:[+h.point.x.toFixed(3),+h.point.y.toFixed(3),+h.point.z.toFixed(3)],d:+h.distance.toFixed(2)}:{sx,sy,hit:null});
  }
  return {viewport:[W,H],cam:[+cam.position.x.toFixed(2),+cam.position.y.toFixed(2),+cam.position.z.toFixed(2)],rows};
});
console.log(JSON.stringify(out,null,0)); await b.close(); srv.close();
