import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.evaluate(()=>{ const w=window.__world; if(w&&w.timeOfDay) w.timeOfDay.set('dusk',{instant:true}); });
await new Promise(r=>setTimeout(r,1200));
const info=await p.evaluate(()=>{
  const w=window.__world, s=w.sun, cam=window.__camera, THREE=window.__THREE;
  const sc=s.shadow.camera;
  // where do the shadow camera's side edges land on screen, in world space along the road?
  const dir=new THREE.Vector3().subVectors(s.target.position, s.position).normalize();
  return {ortho:{l:sc.left,r:sc.right,t:sc.top,b:sc.bottom,near:sc.near,far:sc.far}, map:s.shadow.mapSize?[s.shadow.mapSize.x,s.shadow.mapSize.y]:null,
          sunPos:s.position.toArray().map(v=>+v.toFixed(1)), target:s.target.position.toArray().map(v=>+v.toFixed(1)),
          bias:s.shadow.bias, normalBias:s.shadow.normalBias, castShadow:s.castShadow, sunIntensity:+s.intensity.toFixed(2)};
});
console.log('SHADOW', JSON.stringify(info));
const shot=async(name)=>{ await new Promise(r=>setTimeout(r,500)); await p.screenshot({path:'/downloads/'+name+'.png'}); };
await shot('shq-normal');
await p.evaluate(()=>{ window.__world.sun.castShadow=false; });
await shot('shq-noshadow');
await p.evaluate(()=>{ window.__world.sun.castShadow=true; window.__truck.root.visible=false; });
await shot('shq-notruck');
await p.evaluate(()=>{ window.__truck.root.visible=true; });
// hide every mesh that is not the ground/road: name what is in the patch band by raycast
const hits=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390, rc=new THREE.Raycaster(); rc.far=4000; const out={};
  for (let y=190;y<=230;y+=10) for (let x=600;x<=780;x+=30){
    rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)),cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    const key=h? (h.object.name||h.object.type)+' y='+h.point.y.toFixed(1) : 'sky';
    out[key]=(out[key]||0)+1;
  }
  return out;
});
console.log('HITS', JSON.stringify(hits));
await b.close(); srv.close();
