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
  let wnode=null; scene.traverse(o=>{ if(!wnode && o.name==='SteeringWheel' && o.parent && o.parent.name==='wheelSpin') wnode=o; });
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  const H=390, W=844;
  const proj=(v)=>{const q=v.clone().project(cam); return [(q.x*0.5+0.5)*W, (-q.y*0.5+0.5)*H];};
  const ellipse=()=>{ scene.updateMatrixWorld(true);
    const pos=rim.geometry.attributes.position; const v=new THREE.Vector3();
    let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld); const s=proj(v);
      x0=Math.min(x0,s[0]); x1=Math.max(x1,s[0]); y0=Math.min(y0,s[1]); y1=Math.max(y1,s[1]); }
    return {top:y0,bottom:y1,left:x0,right:x1,height:y1-y0}; };
  const centre=()=> rim.getWorldPosition(new THREE.Vector3());
  const baseScale=wnode.scale.clone();
  const baseCentre=centre();
  const base=ellipse();
  // the wheel's own diameter: the ring's outer radius, taken off the rim mesh only
  const g=rim.geometry.parameters; const diaNow=+(g.radius*2*wnode.getWorldScale(new THREE.Vector3()).x).toFixed(4);
  const rows=[];
  for (const s of [0.25,0.285,0.30,0.35,0.40,0.41,0.45,0.50]) {
    wnode.scale.copy(baseScale).multiplyScalar(s);
    wnode.updateMatrixWorld(true);
    // keep the rim centre where it was
    const c2=centre(); const d=c2.clone().sub(baseCentre);
    wnode.position.sub(d);           // parent space shift (parent is axis aligned enough for a solve)
    const e=ellipse();
    const dia=+(g.radius*2*wnode.getWorldScale(new THREE.Vector3()).x).toFixed(3);
    // px per world metre at this distance, for the offset arithmetic
    const pxPerM = H / (2*Math.tan((cam.fov*Math.PI/180)/2)) / cam.position.distanceTo(centre());
    rows.push({s, dia, top:+e.top.toFixed(1), bottom:+e.bottom.toFixed(1), height:+e.height.toFixed(1),
      pctOfFrame:+(e.height/H*100).toFixed(1), pxPerM:+pxPerM.toFixed(1)});
  }
  // restore
  wnode.scale.copy(baseScale); wnode.updateMatrixWorld(true);
  // the cluster's screen box
  let cbox=null;
  scene.traverse(o=>{ if(!o.isMesh||!o.geometry||!o.geometry.attributes) return; let n=o,nm=''; while(n&&!nm){nm=n.name||'';n=n.parent;}
    if(nm!=='Gauge_Faces') return; const pos=o.geometry.attributes.position; const v=new THREE.Vector3(); let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(let i=0;i<pos.count;i+=2){ v.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld); const s=proj(v);
      x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]); }
    cbox={top:+y0.toFixed(1),bottom:+y1.toFixed(1),left:+x0.toFixed(1),right:+x1.toFixed(1),
      topPct:+(y0/H*100).toFixed(1),bottomPct:+(y1/H*100).toFixed(1)};
  });
  return {base:{top:+base.top.toFixed(1),bottom:+base.bottom.toFixed(1),height:+base.height.toFixed(1)}, diaNow, rows, cluster:cbox};
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
