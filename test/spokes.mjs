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
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,800));
const out = await p.evaluate(() => {
  const THREE=window.__THREE, scene=window.__scene; scene.updateMatrixWorld(true);
  let wnode=null; scene.traverse(o=>{ if(!wnode && o.name==='SteeringWheel' && o.parent && o.parent.name==='wheelSpin') wnode=o; });
  const inv=new THREE.Matrix4().copy(wnode.matrixWorld).invert(); const v=new THREE.Vector3();
  const c=new THREE.Vector3(); const pts=[];
  wnode.traverse(o=>{ if(!o.isMesh||!o.geometry||!o.geometry.attributes||!o.geometry.attributes.position) return;
    const m=new THREE.Matrix4().multiplyMatrices(inv,o.matrixWorld); const pos=o.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){ const q=v.fromBufferAttribute(pos,i).applyMatrix4(m).clone(); pts.push(q); c.add(q);} });
  c.multiplyScalar(1/pts.length);
  const rr=pts.map(q=>Math.hypot(q.x-c.x,q.y-c.y)).sort((a,b)=>a-b);
  const R=rr[Math.floor(0.95*rr.length)];
  // angular histogram between hub and rim: the spokes are the angles with vertices there
  const bins=new Array(36).fill(0);
  for(const q of pts){ const r=Math.hypot(q.x-c.x,q.y-c.y); if(r>R*0.35 && r<R*0.80){ const a=Math.atan2(q.y-c.y,q.x-c.x); let k=Math.floor((a+Math.PI)/(2*Math.PI)*36)%36; bins[k]++; } }
  const mid=pts.filter(q=>{const r=Math.hypot(q.x-c.x,q.y-c.y); return r>R*0.45 && r<R*0.72;});
  const zs=pts.map(q=>q.z);
  const ws=new THREE.Vector3(); wnode.getWorldScale(ws);
  return { n:pts.length, centre:c.toArray().map(x=>+x.toFixed(3)), R:+R.toFixed(3), Rworld:+(R*ws.x).toFixed(3),
    unit:+ws.x.toFixed(5), zmin:+Math.min(...zs).toFixed(3), zmax:+Math.max(...zs).toFixed(3),
    midVertices:mid.length, bins, binsMax:Math.max(...bins) };
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
