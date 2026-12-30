// Rest-state accounting: what changes when the turning node is hidden, when the static
// leftovers are hidden, and when both are. Plus the 315 deg difference image on the
// cluster rect, so the coverage question is answered by a picture, not a ratio.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root=process.env.ROOT||'/workspace/truck-phase0'; const OUT=process.env.OUT||'/tmp/wheel6';
fs.mkdirSync(OUT,{recursive:true});
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8123,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:1600,height:720,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:8123/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1500);
for(let i=0;i<10;i++){const m=await p.evaluate(()=>(window.__STATS||{}).camMode);if(m==='cockpit')break;await p.evaluate(()=>document.getElementById('dhCam').click());await sleep(800);}
await p.evaluate(()=>{window.__FREEZE=true; window.__MANUAL=true;});
await sleep(1500);
const cap=async(name)=>{const du=await p.evaluate(()=>{window.__renderer.render(window.__scene,window.__camera);return window.__renderer.domElement.toDataURL('image/png');});
  fs.writeFileSync(path.join(OUT,name),Buffer.from(du.split(',')[1],'base64'));};
// rest accounting
const counts=await p.evaluate(()=>{
  const r=window.__renderer, gl=r.getContext(), scene=window.__scene, cam=window.__camera;
  const W=gl.drawingBufferWidth,H=gl.drawingBufferHeight;
  const grab=()=>{r.render(scene,cam);const buf=new Uint8Array(W*H*4);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,buf);return buf;};
  const spin=window.__truck.cab.wheelSpin;
  // freeze the needles: their idle jitter would show up as difference inside the cluster
  const cab=window.__truck.cab; if (cab.rpmNeedle) cab.rpmNeedle.rotation.z=cab.rpmNeedle.rotation.z;

  const sibs=[];spin.parent.children.forEach(c=>{if(c!==spin&&c.isObject3D)sibs.push(c);});
  const diff=(A,B)=>{let n=0;for(let i=0;i<A.length;i+=4){if(Math.abs(A[i]-B[i])+Math.abs(A[i+1]-B[i+1])+Math.abs(A[i+2]-B[i+2])>8)n++;}return n;};
  const A=grab();
  // silhouette only: hide the spin without letting the shadow map refresh
  spin.visible=false; const B2=grab();
  // silhouette plus the shadow the wheel casts on the dash
  r.shadowMap.needsUpdate=true; const B1=grab();
  spin.visible=true; r.shadowMap.needsUpdate=true; const C=grab();
  sibs.forEach(s=>s.visible=false); const D=grab(); sibs.forEach(s=>s.visible=true);
  r.render(scene,cam);
  return {silhouetteOnly:diff(A,B2), withShadow:diff(A,B1), staticsHidden:diff(A,D), sibs:sibs.map(s=>s.name||'(anon)'), W,H};
});
// 315 deg: two frames for the difference image
await p.evaluate(()=>{const t=window.__truck; if(t.cab.rpmNeedle)t.cab.rpmNeedle.rotation.z=0; if(t.cab.spdNeedle)t.cab.spdNeedle.rotation.z=0;
  const sp=t.cab.wheelSpin; sp.rotation.z=-41.9*Math.PI/180; window.__scene.updateMatrixWorld(true);});
await sleep(300);
await cap('a315-on.png');
await p.evaluate(()=>{window.__truck.cab.wheelSpin.visible=false;window.__scene.updateMatrixWorld(true);});
await sleep(300);
await cap('a315-off.png');
await p.evaluate(()=>{window.__truck.cab.wheelSpin.visible=true;window.__scene.updateMatrixWorld(true);});
const rect=await p.evaluate(()=>{const THREE=window.__THREE,cam=window.__camera;
  const cd=window.__truck.cab.centreDisplay,g=cd&&cd.mesh?cd.mesh.parent:null;
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;const v=new THREE.Vector3();
  g.traverse(o=>{if(!o.isMesh)return;const pa=o.geometry.attributes.position;
    for(let i=0;i<pa.count;i++){v.fromBufferAttribute(pa,i).applyMatrix4(o.matrixWorld).project(cam);
      const px=(v.x*.5+.5)*innerWidth,py=(-v.y*.5+.5)*innerHeight;
      x0=Math.min(x0,px);x1=Math.max(x1,px);y0=Math.min(y0,py);y1=Math.max(y1,py);}});
  return {x0:Math.round(x0),y0:Math.round(y0),x1:Math.round(x1),y1:Math.round(y1),W:innerWidth,H:innerHeight,bufW:window.__renderer.domElement.width,bufH:window.__renderer.domElement.height};});
console.log(JSON.stringify({counts,rect}));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
