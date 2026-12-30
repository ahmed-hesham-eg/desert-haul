// where the side-window aperture's edges are in the cab, in 3D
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
const out = await p.evaluate(() => {
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390;
  const rc=new THREE.Raycaster(); rc.far=4000;
  const nameOf=(o)=>{let n=o,nm='';while(n&&!nm){nm=n.name||'';n=n.parent;}return nm;};
  const hit=(x,y)=>{ rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)), cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    return h?{p:h.point.toArray().map(v=>+v.toFixed(3)), mesh:nameOf(h.object), d:+h.distance.toFixed(2)}:null; };
  // walk the aperture boundary: down the A-pillar edge and across the sill
  const rowSamples=[];
  for (let y=0;y<=390;y+=15){ rowSamples.push({y, at: hit(200,y)}); }
  const colSamples=[];
  for (let x=0;x<=300;x+=20){ colSamples.push({x, at: hit(x,140)}); }
  // the cab's own bounding box and the eye
  let cab=null; scene.traverse(o=>{ if(o.name==='cabInterior') cab=o; });
  const bb=cab?new THREE.Box3().setFromObject(cab):null;
  const eye=window.__truck.eye.getWorldPosition(new THREE.Vector3());
  return { eye:eye.toArray().map(v=>+v.toFixed(3)),
    cabBox: bb?{min:bb.min.toArray().map(v=>+v.toFixed(2)), max:bb.max.toArray().map(v=>+v.toFixed(2))}:null,
    rowSamples, colSamples };
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
