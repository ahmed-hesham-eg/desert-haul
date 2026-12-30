// measure explicit (fov, eye back, eye up) candidates. No solving inside - just the numbers.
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
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  const rimPts=[]; { const pos=rim.geometry.attributes.position; const v=new THREE.Vector3();
    for(let i=0;i<pos.count;i++) rimPts.push(v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld).clone()); }
  const hub=rim.getWorldPosition(new THREE.Vector3());
  const dashPt=new THREE.Vector3(0.568,2.366,13.311);
  const baseEye=window.__truck.eye.getWorldPosition(new THREE.Vector3());
  const baseTgt=window.__truck.eyeTarget.getWorldPosition(new THREE.Vector3());
  const fwd=baseTgt.clone().sub(baseEye).normalize();
  // every Gauge_Faces mesh, with its world centre; the cluster is the one ahead of the eye
  const cands=[];
  scene.traverse(o=>{ if(!o.isMesh||!o.geometry||!o.geometry.attributes) return; let n=o,nm=''; while(n&&!nm){nm=n.name||'';n=n.parent;}
    if(nm!=='Gauge_Faces') return; const c=new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    const pos=o.geometry.attributes.position; const v=new THREE.Vector3(); const pts=[];
    for(let i=0;i<pos.count;i++) pts.push(v.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld).clone());
    cands.push({c,pts}); });
  const ahead=cands.filter(x=>x.c.z>baseEye.z).sort((a,b)=>b.c.z-a.c.z);
  const cluster = ahead[0] || cands.sort((a,b)=>b.c.z-a.c.z)[0];
  const measure=(fov,back,up)=>{
    const eye=baseEye.clone().addScaledVector(fwd,-back); eye.y+=up;
    cam.fov=fov; cam.position.copy(eye); cam.up.set(0,1,0);
    const pitch=0.063*fov*Math.PI/180;
    const dir=fwd.clone(); dir.y=-Math.sin(pitch); dir.normalize();
    cam.lookAt(eye.clone().add(dir)); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    const proj=(v)=>{const q=v.clone().project(cam); return [(q.x*0.5+0.5)*W, (-q.y*0.5+0.5)*H];};
    let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(const q of rimPts){ const s=proj(q); x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]); }
    const d=proj(dashPt);
    let cx0=1e9,cx1=-1e9,cy0=1e9,cy1=-1e9;
    for(const q of cluster.pts){ const s=proj(q); cx0=Math.min(cx0,s[0]);cx1=Math.max(cx1,s[0]);cy0=Math.min(cy0,s[1]);cy1=Math.max(cy1,s[1]); }
    return { fov, back:+back.toFixed(2), up:+up.toFixed(2), eye:[+eye.y.toFixed(3),+eye.z.toFixed(3)], hubDist:+eye.distanceTo(hub).toFixed(2),
      dash:+(d[1]/H*100).toFixed(1), rimTop:+(y0/H*100).toFixed(1), rimBottom:+(y1/H*100).toFixed(1),
      rimH:+((y1-y0)/H*100).toFixed(1), rimL:+(x0/W*100).toFixed(1), rimR:+(x1/W*100).toFixed(1),
      clTop:+(cy0/H*100).toFixed(1), clBottom:+(cy1/H*100).toFixed(1), clL:+(cx0/W*100).toFixed(1), clR:+(cx1/W*100).toFixed(1) };
  };
  const rows=[];
  for (const [fov,back,up] of [[60,0.78,0.20],[65,0.62,0.20],[70,0.48,0.21],[75,0.37,0.21],[80,0.29,0.22],[90,0.15,0.23],[60,0.78,0.10],[60,0.78,0.30],[60,0.60,0.20],[70,0.30,0.21]]) rows.push(measure(fov,back,up));
  return {rows, clusterCentre:cluster.c.toArray().map(v=>+v.toFixed(3)), hub:hub.toArray().map(v=>+v.toFixed(3)), cands:cands.map(x=>x.c.toArray().map(v=>+v.toFixed(2)))};
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
