// Transit test by geometry: step the wheel pivot through the whole lock-to-lock travel and
// measure how much of the cluster rect its projected triangles cover at each step.
// 5 deg per step = 9.3 ms of the real sweep at the measured 540 deg/s, i.e. finer than 100 ms.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root=process.env.ROOT||'/workspace/truck-phase0';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8118,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:1600,height:720,deviceScaleFactor:1,isMobile:true,hasTouch:true});
const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8118/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1200);
for(let i=0;i<10;i++){const m=await p.evaluate(()=>(window.__STATS||{}).camMode);if(m==='cockpit')break;await p.evaluate(()=>document.getElementById('dhCam').click());await sleep(800);}
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, cam=window.__camera, spin=window.__truck.cab.wheelSpin;
  window.__FREEZE=true;
  const cd=window.__truck.cab.centreDisplay, gauge=cd&&cd.mesh?cd.mesh.parent:null;
  let R={x0:1e9,y0:1e9,x1:-1e9,y1:-1e9};
  const v=new THREE.Vector3();
  gauge.traverse(o=>{if(!o.isMesh)return;const pa=o.geometry.attributes.position;
    for(let i=0;i<pa.count;i++){v.fromBufferAttribute(pa,i).applyMatrix4(o.matrixWorld).project(cam);
      const px=(v.x*.5+.5)*innerWidth, py=(-v.y*.5+.5)*innerHeight;
      R.x0=Math.min(R.x0,px);R.x1=Math.max(R.x1,px);R.y0=Math.min(R.y0,py);R.y1=Math.max(R.y1,py);}});
  R={x0:Math.round(R.x0),y0:Math.round(R.y0),x1:Math.round(R.x1),y1:Math.round(R.y1)};
  window.__scene.updateMatrixWorld(true);
  const spinInv=new THREE.Matrix4().copy(spin.matrixWorld).invert();
  const tris=[];
  spin.traverse(o=>{if(!o.isMesh)return;const g=o.geometry,pa=g.attributes.position,ix=g.index;
    const rel=new THREE.Matrix4().multiplyMatrices(spinInv,o.matrixWorld);
    const n=ix?ix.count/3:pa.count/3;
    for(let t=0;t<n;t++){const a=[];for(let k=0;k<3;k++){const i=ix?ix.getX(t*3+k):t*3+k;
      a.push(new THREE.Vector3().fromBufferAttribute(pa,i));}
      tris.push({rel,a});}});
  const W=innerWidth,H=innerHeight, P=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
  const sample=()=>{
    window.__scene.updateMatrixWorld(true);
    let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9, covered=0;
    const mask=new Uint8Array((R.x1-R.x0+1)*(R.y1-R.y0+1));
    for(const tr of tris){
      let ok=true;
      for(let k=0;k<3;k++){P[k].copy(tr.a[k]).applyMatrix4(tr.rel).applyMatrix4(spin.matrixWorld);
        const cz=-P[k].clone().applyMatrix4(cam.matrixWorldInverse).z;
        if(!(cz>0.05)) ok=false;
        P[k].project(cam);
        P[k].set((P[k].x*.5+.5)*W,(-P[k].y*.5+.5)*H,0);}
      if(!ok) continue;
      for(let k=0;k<3;k++){if(P[k].x<x0)x0=P[k].x;if(P[k].x>x1)x1=P[k].x;if(P[k].y<y0)y0=P[k].y;if(P[k].y>y1)y1=P[k].y;}
      const minx=Math.max(R.x0,Math.floor(Math.min(P[0].x,P[1].x,P[2].x))), maxx=Math.min(R.x1,Math.ceil(Math.max(P[0].x,P[1].x,P[2].x)));
      const miny=Math.max(R.y0,Math.floor(Math.min(P[0].y,P[1].y,P[2].y))), maxy=Math.min(R.y1,Math.ceil(Math.max(P[0].y,P[1].y,P[2].y)));
      if(minx>maxx||miny>maxy) continue;
      const d=(P[1].x-P[0].x)*(P[2].y-P[0].y)-(P[2].x-P[0].x)*(P[1].y-P[0].y);
      if(Math.abs(d)<1e-9) continue;
      for(let y=miny;y<=maxy;y++)for(let x=minx;x<=maxx;x++){
        const px=x+.5,py=y+.5;
        const w0=((P[1].x-px)*(P[2].y-py)-(P[2].x-px)*(P[1].y-py))/d;
        const w1=((P[2].x-px)*(P[0].y-py)-(P[0].x-px)*(P[2].y-py))/d;
        const w2=1-w0-w1;
        if(w0<0||w1<0||w2<0) continue;
        const idx=(y-R.y0)*(R.x1-R.x0+1)+(x-R.x0);
        if(!mask[idx]){mask[idx]=1;covered++;}
      }
    }
    return {covered, box:{x0:Math.round(x0),y0:Math.round(y0),x1:Math.round(x1),y1:Math.round(y1),w:Math.round(x1-x0),h:Math.round(y1-y0)}};
  };
  const rows=[];
  const base=spin.rotation.z;
  for(let a=0;a<=450;a+=5){ spin.rotation.z=base+a*Math.PI/180; spin.updateMatrixWorld(true); rows.push({deg:a, ...sample()}); }
  for(let a=450;a>=-450;a-=5){ spin.rotation.z=base+a*Math.PI/180; spin.updateMatrixWorld(true); rows.push({deg:a, ...sample()}); }
  for(let a=-450;a<=0;a+=5){ spin.rotation.z=base+a*Math.PI/180; spin.updateMatrixWorld(true); rows.push({deg:a, ...sample()}); }
  spin.rotation.z=base; spin.updateMatrixWorld(true);
  const maxCov=Math.max(...rows.map(r=>r.covered));
  const maxW=Math.max(...rows.map(r=>r.box.w));
  const worst=rows.filter(r=>r.covered===maxCov).slice(0,3);
  const widest=rows.filter(r=>r.box.w===maxW).slice(0,3);
  return {rect:R, samples:rows.length, maxCovered:maxCov, maxBoxW:maxW, worst, widest,
    histogram: rows.filter((r,i)=>i%10===0).map(r=>({deg:r.deg, cov:r.covered, w:r.box.w}))};
});
console.log(JSON.stringify({out,errs:errs.slice(0,2)}));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
