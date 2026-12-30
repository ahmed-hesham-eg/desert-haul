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
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390; const rc=new THREE.Raycaster(); rc.far=4000;
  const cls=(o)=>{let x=o;while(x){if(/Object_17|Gauge_Faces|Needle_|steeringRim|wheelHub|wheelSpoke|centreDisplay/.test(x.name||''))return x.name;x=x.parent;}return o.name||o.type;};
  const need=[];
  for(const [cx,cy,r] of [[539.7,276.9,27.7],[439.6,276.9,27.7]]){
    for(let y=Math.round(cy-r);y<=cy+r;y+=3)for(let x=Math.round(cx-r);x<=cx+r;x+=3){
      if(Math.hypot(x-cx,y-cy)>r) continue;
      rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)),cam);
      const hs=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible);
      const dash=hs.find(h=>cls(h.object)==='Object_17');
      const face=hs.find(h=>/Gauge_Faces|Needle_/.test(cls(h.object)));
      if(dash&&face&&dash.distance<face.distance) need.push(+(face.distance-dash.distance).toFixed(4));
    }
  }
  need.sort((a,b)=>a-b);
  return {n:need.length, min:need[0], med:need[Math.floor(need.length/2)], max:need[need.length-1], p95:need[Math.floor(need.length*0.95)]};
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
