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
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,1000));
const out = await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera, T=window.__truck; scene.updateMatrixWorld(true);
  const W=844,H=390;
  const proj=(v)=>{const q=v.clone().project(cam); return [(q.x*0.5+0.5)*W,(-q.y*0.5+0.5)*H];};
  const bbox=(obj)=>{ const pos=obj.geometry.attributes.position; const v=new THREE.Vector3(); let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(obj.matrixWorld); const s=proj(v);
      x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]); }
    return {l:+x0.toFixed(1),r:+x1.toFixed(1),t:+y0.toFixed(1),b:+y1.toFixed(1)}; };
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  const res={};
  if (T.cab && T.cab.centreDisplay) res.d3 = bbox(T.cab.centreDisplay.mesh);
  res.rim = bbox(rim);
  // the rim's inner edge: the torus's inner radius in screen terms, sampled across the D3's columns
  const g=rim.geometry.parameters;
  const inner=(g.radius-g.tube)/g.radius;
  res.rimInner = { fracOfRim: +inner.toFixed(3) };
  // sample the rim's inner boundary at the D3's centre column
  if (res.d3) {
    const col=(res.d3.l+res.d3.r)/2;
    const pos=rim.geometry.attributes.position; const v=new THREE.Vector3();
    let best=null;
    for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(rim.matrixWorld); const s=proj(v);
      if (Math.abs(s[0]-col)<6) { if(!best||s[1]<best) best=s[1]; } }
    res.rimTopAtD3Col = best!==null?+best.toFixed(1):null;
  }
  return res;
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
