// sweep (scale, world lift) and report crown row and projected height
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
  let rim=null, w2=null;
  scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  scene.traverse(o=>{ if(!w2 && o.name==='SteeringWheel' && o.parent && o.parent.name==='wheelSpin') w2=o; });
  const baseScale=w2.scale.clone(), basePos=w2.position.clone();
  const pq=new THREE.Quaternion(); w2.parent.getWorldQuaternion(pq);
  const ps=new THREE.Vector3(); w2.parent.getWorldScale(ps);
  const localUp=new THREE.Vector3(0,1,0).applyQuaternion(pq.clone().invert()).divide(ps);
  const proj=(v)=>{const q=v.clone().project(cam); return [(q.x*0.5+0.5)*W,(-q.y*0.5+0.5)*H];};
  const meas=(s,lift)=>{
    w2.scale.copy(baseScale).multiplyScalar(s/0.32);   // the build already carries 0.32
    w2.position.copy(basePos).addScaledVector(localUp, lift-0.40);  // the build already carries 0.40
    scene.updateMatrixWorld(true);
    const pos=rim.geometry.attributes.position; const v=new THREE.Vector3();
    let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld); const q=proj(v);
      x0=Math.min(x0,q[0]);x1=Math.max(x1,q[0]);y0=Math.min(y0,q[1]);y1=Math.max(y1,q[1]); }
    return { s, lift, crown:+(y0/H*100).toFixed(1), bottom:+(y1/H*100).toFixed(1), h:+((y1-y0)/H*100).toFixed(1), left:+(x0/W*100).toFixed(1), right:+(x1/W*100).toFixed(1) };
  };
  const rows=[];
  for (const s of [0.32,0.40,0.48,0.56,0.64]) for (const lift of [0.10,0.20,0.30,0.40]) rows.push(meas(s,lift));
  w2.scale.copy(baseScale); w2.position.copy(basePos); scene.updateMatrixWorld(true);
  return rows;
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
