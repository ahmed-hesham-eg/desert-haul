// What is left at the wheel when the turning node is hidden? If anything of the rim is
// still drawn, the split left a fragment in the cabin.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root=process.env.ROOT||'/workspace/truck-phase0'; const OUT=process.env.OUT||'/tmp/wheel4';
fs.mkdirSync(OUT,{recursive:true});
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8119,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:1600,height:720,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:8119/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1200);
for(let i=0;i<10;i++){const m=await p.evaluate(()=>(window.__STATS||{}).camMode);if(m==='cockpit')break;await p.evaluate(()=>document.getElementById('dhCam').click());await sleep(800);}
await p.evaluate(()=>{window.__FREEZE=true;});
const cap=async(name)=>{const du=await p.evaluate(()=>{window.__renderer.render(window.__scene,window.__camera);return window.__renderer.domElement.toDataURL('image/jpeg',0.85);});
  fs.writeFileSync(path.join(OUT,name),Buffer.from(du.split(',')[1],'base64'));};
const setAngle=async(deg)=>{await p.evaluate((deg)=>{const t=window.__truck;const base=t.cab.wheelSpin;base.rotation.z=deg*Math.PI/180;window.__scene.updateMatrixWorld(true);},deg);};
// colour test: which triangles turn, which stay
await p.evaluate(()=>{
  const THREE=window.__THREE, sp=window.__truck.cab.wheelSpin;
  const paint=(o,c)=>{o.traverse(m=>{if(m.isMesh)m.material=new THREE.MeshBasicMaterial({color:c});});};
  paint(sp,0x00ff00);
  sp.parent.children.forEach(c=>{ if(c!==sp) paint(c, c.name==='Object_6'?0x0000ff:0xff0000); });
});
await sleep(200); await cap('colour-0.jpg');
for(const a of [0,180]){
  await setAngle(a); await sleep(200);
  await cap('a'+a+'-on.jpg');
  const info=await p.evaluate(()=>{const sp=window.__truck.cab.wheelSpin;let n=0;sp.traverse(o=>{if(o.isMesh)n++;});
    const sib=[];sp.parent.children.forEach(c=>{if(c!==sp){let m=0;c.traverse&&c.traverse(o=>{if(o.isMesh)m++;});sib.push({name:c.name||'(anon)',meshes:m,visible:c.visible});}});
    return {spinMeshes:n,siblings:sib};});
  await p.evaluate(()=>{window.__truck.cab.wheelSpin.visible=false;window.__scene.updateMatrixWorld(true);});
  await sleep(200); await cap('a'+a+'-off.jpg');
  await p.evaluate(()=>{window.__truck.cab.wheelSpin.visible=true;});
  console.log(JSON.stringify({angle:a,info}));
}
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
