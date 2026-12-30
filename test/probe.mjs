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
  const nameOf=(o)=>{const n=[];let x=o;while(x&&n.length<4){n.push(x.name||x.type);x=x.parent;}return n.join('<');};
  const probe=(px,py)=>{rc.setFromCamera(new THREE.Vector2((px/W)*2-1,1-2*(py/H)),cam);
    const hs=rc.intersectObjects(scene.children,true).filter(h=>h.object.visible).slice(0,3);
    return hs.map(h=>nameOf(h.object)+'@'+h.distance.toFixed(2));};
  const pts={tachoCentre:[539.7,276.9],tachoRight:[558,277],tachoLeft:[520,277],speedoCentre:[439.6,276.9],
    displayCentre:[490,277],rightOfRim:[560,270],rightOfRim2:[550,290]};
  const r={}; for(const k in pts) r[k]=probe(pts[k][0],pts[k][1]);
  // hide the wheel and re-probe, to see what the cluster looks like unobstructed
  const hid=[];
  scene.traverse(o=>{ if(/^steeringRim$|^wheelHub$|^wheelSpoke/.test(o.name||'')) {o.visible=false; hid.push(o.name);} });
  const r2={}; for(const k in pts) r2[k]=probe(pts[k][0],pts[k][1]);
  r.hidden=hid; r.withoutWheel=r2;
  return r;
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
