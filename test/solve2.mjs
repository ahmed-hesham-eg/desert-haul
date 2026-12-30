// the six-target solve: sweep fov with the eye free, wheel unscaled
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
  const W=844, H=390;
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  const rimPts=[]; { const pos=rim.geometry.attributes.position; const v=new THREE.Vector3();
    for(let i=0;i<pos.count;i++){ rimPts.push(v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld).clone()); } }
  const hub=rim.getWorldPosition(new THREE.Vector3());
  const dashPt=new THREE.Vector3(0.568,2.366,13.311);
  let cluster=null;
  scene.traverse(o=>{ if(cluster||!o.isMesh||!o.geometry||!o.geometry.attributes) return; let n=o,nm=''; while(n&&!nm){nm=n.name||'';n=n.parent;}
    if(nm!=='Gauge_Faces') return; const pos=o.geometry.attributes.position; const v=new THREE.Vector3(); const pts=[];
    for(let i=0;i<pos.count;i+=4){ pts.push(v.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld).clone()); } cluster=pts; });
  const baseEye=window.__truck.eye.getWorldPosition(new THREE.Vector3());
  const baseTgt=window.__truck.eyeTarget.getWorldPosition(new THREE.Vector3());
  const fwdBase=baseTgt.clone().sub(baseEye).normalize();
  const measure=(fov,dz,dy)=>{
    const eye=baseEye.clone().addScaledVector(fwdBase,dz); eye.y+=dy;
    cam.fov=fov; cam.position.copy(eye); cam.up.set(0,1,0);
    const pitch=0.063*fov*Math.PI/180;
    const dir=fwdBase.clone(); dir.y=-Math.sin(pitch); dir.normalize();
    cam.lookAt(eye.clone().add(dir)); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    const proj=(v)=>{const q=v.clone().project(cam); return [(q.x*0.5+0.5)*W, (-q.y*0.5+0.5)*H];};
    let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(const q of rimPts){ const s=proj(q); x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]); }
    const d=proj(dashPt);
    let cx0=1e9,cx1=-1e9,cy0=1e9,cy1=-1e9;
    for(const q of cluster){ const s=proj(q); cx0=Math.min(cx0,s[0]);cx1=Math.max(cx1,s[0]);cy0=Math.min(cy0,s[1]);cy1=Math.max(cy1,s[1]); }
    const horizon=50-0.063*fov/fov*100; // = 43.7 by construction
    return { fov, dz:+dz.toFixed(3), dy:+dy.toFixed(3), eye:eye.toArray().map(v=>+v.toFixed(3)),
      dashPct:+(d[1]/H*100).toFixed(2), rimTop:+(y0/H*100).toFixed(1), rimBottom:+(y1/H*100).toFixed(1),
      rimHeight:+(y1-y0).toFixed(1), rimHeightPct:+((y1-y0)/H*100).toFixed(1),
      rimLeftPct:+(x0/W*100).toFixed(1), rimRightPct:+(x1/W*100).toFixed(1),
      clusterTop:+(cy0/H*100).toFixed(1), clusterBottom:+(cy1/H*100).toFixed(1),
      clusterLeftPct:+(cx0/W*100).toFixed(1), clusterRightPct:+(cx1/W*100).toFixed(1),
      hubDist:+eye.distanceTo(hub).toFixed(3) };
  };
  const rows=[];
  for (const fov of [31,40,50,55,60,65,70,75,80,85,88,90]) {
    // solve dy for the dash row, dz for the wheel height, alternately
    let dz=0, dy=0;
    for (let it=0; it<14; it++) {
      let m=measure(fov,dz,dy); dy += (56.8 - m.dashPct)/100*H/ (H/(2*Math.tan(fov*Math.PI/360))) * (m.hubDist) * 0.05;
      m=measure(fov,dz,dy); const errH=(38.6-m.rimHeightPct); dz += errH*0.02;
    }
    const m=measure(fov,dz,dy);
    rows.push(m);
  }
  return rows;
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
