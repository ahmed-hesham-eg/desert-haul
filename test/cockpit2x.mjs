import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:2});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,1200));
const info=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390; const proj=(v)=>{const q=v.clone().project(cam);return[+((q.x*0.5+0.5)*W).toFixed(1),+((-q.y*0.5+0.5)*H).toFixed(1)];};
  const out={};
  let g=null; scene.traverse(o=>{ if(!g&&o.isMesh&&o.name==='Gauge_Faces'){const wp=o.getWorldPosition(new THREE.Vector3()); if(wp.z>12.0) g=o;}});
  if(g){const pos=g.geometry.attributes.position,v=new THREE.Vector3();let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(let i=0;i<pos.count;i++){v.fromBufferAttribute(pos,i).applyMatrix4(g.matrixWorld);const s=proj(v);x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]);}
    out.gaugeBox=[+x0.toFixed(0),+y0.toFixed(0),+x1.toFixed(0),+y1.toFixed(0)];}
  let rim=null; scene.traverse(o=>{if(!rim&&o.name==='steeringRim')rim=o;});
  if(rim){const wp=rim.getWorldPosition(new THREE.Vector3()); const ws=rim.getWorldScale(new THREE.Vector3()); const R=rim.geometry.parameters.radius*ws.x;
    out.rimCentre=proj(wp); out.rimRpx=+(R/Math.abs(cam.getWorldPosition(new THREE.Vector3()).distanceTo(wp))*0+0).toFixed(1);
    // project a point on the rim's own plane, up
    const up=new THREE.Vector3(0,0,1).applyQuaternion(rim.getWorldQuaternion(new THREE.Quaternion()));
    const a=proj(wp.clone().add(up.clone().multiplyScalar(R))), c=proj(wp.clone().add(up.clone().multiplyScalar(-R)));
    const d=new THREE.Vector3(1,0,0).applyQuaternion(rim.getWorldQuaternion(new THREE.Quaternion()));
    const l=proj(wp.clone().add(d.clone().multiplyScalar(-R))), rr=proj(wp.clone().add(d.clone().multiplyScalar(R)));
    out.rimPts={up:a,down:c,left:l,right:rr};
    out.rimRpxH=+Math.hypot(rr[0]-l[0],rr[1]-l[1]).toFixed(1);
    out.rimRpxV=+Math.hypot(a[0]-c[0],a[1]-c[1]).toFixed(1);}
  const ge=document.getElementById('gearsel').getBoundingClientRect();
  out.gearsel=[Math.round(ge.x),Math.round(ge.y),Math.round(ge.right),Math.round(ge.bottom)];
  return out;
});
console.log(JSON.stringify(info));
await p.screenshot({path:'/downloads/v55-cockpit2x.png'});
await b.close(); srv.close();
