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
await p.evaluate(() => { document.querySelectorAll('#wheel, #hud, .dh-steer, #hitch, #gearsel, .panel, #panel, .topright, #topright').forEach(e => { e.style.display = 'none'; }); });
await new Promise(r=>setTimeout(r,300));
const fit = await p.evaluate(() => {
  const THREE=window.__THREE, scene=window.__scene;
  scene.updateMatrixWorld(true);
  let wnode=null; scene.traverse(o=>{ if(!wnode && o.name==='SteeringWheel' && o.parent && o.parent.name==='wheelSpin') wnode=o; });
  if(!wnode) return {err:'no node'};
  const inv=new THREE.Matrix4().copy(wnode.matrixWorld).invert();
  const v=new THREE.Vector3(); const pts=[];
  wnode.traverse(o=>{ if(!o.isMesh||!o.geometry||!o.geometry.attributes||!o.geometry.attributes.position) return;
    const m=new THREE.Matrix4().multiplyMatrices(inv,o.matrixWorld); const pos=o.geometry.attributes.position;
    for(let i=0;i<pos.count;i++) pts.push(v.fromBufferAttribute(pos,i).applyMatrix4(m).clone()); });
  const c=new THREE.Vector3(); for(const q of pts) c.add(q); c.multiplyScalar(1/pts.length);
  const rr=pts.map(q=>Math.hypot(q.x-c.x,q.y-c.y)).sort((a,b)=>a-b);
  const pc=(f)=>rr[Math.min(rr.length-1, Math.floor(f*rr.length))];
  const zs=pts.map(q=>q.z).sort((a,b)=>a-b);
  const ws=new THREE.Vector3(); wnode.getWorldScale(ws);
  return { n:pts.length, centre:c.toArray().map(x=>+x.toFixed(3)), unit:+ws.x.toFixed(5),
    p10:+pc(0.10).toFixed(3), p50:+pc(0.50).toFixed(3), p85:+pc(0.85).toFixed(3), p95:+pc(0.95).toFixed(3), p99:+pc(0.99).toFixed(3), max:+rr[rr.length-1].toFixed(3),
    rWorld_p95:+(pc(0.95)*ws.x).toFixed(3), rWorld_max:+(rr[rr.length-1]*ws.x).toFixed(3),
    z:[+zs[0].toFixed(3), +zs[Math.floor(zs.length/2)].toFixed(3), +zs[zs.length-1].toFixed(3)] };
});
// rebuild the torus in-page at the rim ring radius (p95) and mask it
const built = await p.evaluate((fit) => {
  const THREE=window.__THREE, scene=window.__scene;
  let wnode=null; scene.traverse(o=>{ if(!wnode && o.name==='SteeringWheel' && o.parent && o.parent.name==='wheelSpin') wnode=o; });
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  if(!rim) return {err:'build has no steeringRim'};
  const g=rim.geometry.parameters||{};
  const col=rim.material.color;
  return {r:+g.radius.toFixed(4), tube:+g.tube.toFixed(4), colour:+col.r.toFixed(3), parent:rim.parent.name};
}, fit);
await new Promise(r=>setTimeout(r,250));
const mask = await p.evaluate(() => {
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera;
  scene.updateMatrixWorld(true);
  const rc=new THREE.Raycaster(); rc.far=4000; const cls={};
  const put=(k,x,y)=>{(cls[k]=cls[k]||[]).push(x,y);};
  for (let y=296; y<390; y+=3) for (let x=300; x<700; x+=3) {
    rc.setFromCamera(new THREE.Vector2((x/844)*2-1, 1-2*(y/390)), cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    if(!h) continue;
    let n=h.object, isRim=false, isWheel=false, isCab=false;
    while(n){ if(n.name==='steeringRim') isRim=true; if(/wheelSpin|wheelMount|SteeringWheel/.test(n.name||'')) isWheel=true; if(n.name==='cabInterior') isCab=true; n=n.parent; }
    if (isRim) put('rim',x,y); else if (isWheel) put('wheel',x,y); else if (isCab) put('cab',x,y);
  }
  const dash=[]; for (let y=232;y<242;y+=2) for (let x=250;x<320;x+=4) dash.push(x,y);
  const counts={}; for(const k in cls) counts[k]=cls[k].length/2; counts.dash=dash.length/2; cls.dash=dash;
  return {counts, cls};
});
const levels=['baked'];
const files=[];
for (const lv of levels) {
  if (lv !== 'baked') await p.evaluate((lv)=>{ const s=window.__scene; s.traverse(o=>{ if(o.name==='steeringRim') o.material.color.setScalar(parseFloat(lv)); }); }, lv);
  await new Promise(r=>setTimeout(r,220));
  const f='/downloads/rg-'+lv+'.png'; await p.screenshot({path:f}); files.push(f);
}
fs.writeFileSync('/tmp/rimfit.json', JSON.stringify({fit, built, counts:mask.counts, cls:mask.cls, files}));
console.log(JSON.stringify({fit, built, counts:mask.counts}));
await b.close(); srv.close();
