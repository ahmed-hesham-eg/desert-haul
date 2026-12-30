// Transit test: sample cluster coverage every 100 ms while the wheel sweeps lock to lock.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root=process.env.ROOT||'/workspace/truck-phase0';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8117,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:1600,height:720,deviceScaleFactor:1,isMobile:true,hasTouch:true});
const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8117/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1200);
for(let i=0;i<10;i++){const m=await p.evaluate(()=>(window.__STATS||{}).camMode);if(m==='cockpit')break;await p.evaluate(()=>document.getElementById('dhCam').click());await sleep(800);}
await p.evaluate(()=>{
  const THREE=window.__THREE, cam=window.__camera, spin=window.__truck.cab.wheelSpin;
  window.__FREEZE=true;
  const cd=window.__truck.cab.centreDisplay, gauge=cd&&cd.mesh?cd.mesh.parent:null;
  const rectOf=(obj)=>{let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;const v=new THREE.Vector3();
    obj.traverse(o=>{if(!o.isMesh)return;const pa=o.geometry.attributes.position;
      for(let i=0;i<pa.count;i++){v.fromBufferAttribute(pa,i).applyMatrix4(o.matrixWorld).project(cam);
        const px=(v.x*.5+.5)*innerWidth, py=(-v.y*.5+.5)*innerHeight;x0=Math.min(x0,px);x1=Math.max(x1,px);y0=Math.min(y0,py);y1=Math.max(y1,py);}});
    return {x0:Math.round(x0),y0:Math.round(y0),x1:Math.round(x1),y1:Math.round(y1)};};
  window.__rect=rectOf(gauge);
  const tris=[];
  spin.traverse(o=>{if(!o.isMesh)return;const g=o.geometry,pa=g.attributes.position,ix=g.index;
    const n=ix?ix.count/3:pa.count/3;
    for(let t=0;t<n;t++){const a=[];for(let k=0;k<3;k++){const i=ix?ix.getX(t*3+k):t*3+k;
      a.push(new THREE.Vector3().fromBufferAttribute(pa,i).applyMatrix4(o.matrixWorld));}
      tris.push({m:o,a});}});
  window.__tris=tris;
  window.__sample=()=>{
    const R=window.__rect, W=innerWidth, H=innerHeight;
    window.__scene.updateMatrixWorld(true);
    let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9, minz=1e9;
    const mask=new Uint8Array((R.x1-R.x0+1)*(R.y1-R.y0+1)); let covered=0;
    const P=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
    for(const tr of window.__tris){
      for(let k=0;k<3;k++){P[k].copy(tr.a[k]).applyMatrix4(tr.m.matrixWorld).project(cam);
        P[k].set((P[k].x*.5+.5)*W,(-P[k].y*.5+.5)*H,0);}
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
    return {t:+(performance.now()/1000).toFixed(2), deg:window.__STATS.wheelDeg, covered,
      box:{x0:Math.round(x0),y0:Math.round(y0),x1:Math.round(x1),y1:Math.round(y1),w:Math.round(x1-x0),h:Math.round(y1-y0)}};
  };
});
const rect = await p.evaluate(()=>window.__rect);
const samples=[];
const take=async()=>{samples.push(await p.evaluate(()=>window.__sample()));};
await take();
const geom = await p.evaluate(()=>{
  const el=document.getElementById('wheel'), r=el.getBoundingClientRect();
  window.__wc={cx:r.left+r.width/2, cy:r.top+r.height/2, rw:r.width/2,
    mk:(t,x,y)=>new PointerEvent(t,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:81,pointerType:'touch',isPrimary:true})};
  const w=window.__wc, rad=0.8*w.rw;
  el.dispatchEvent(w.mk('pointerdown', w.cx+rad, w.cy));
  window.__arc=0;
  return {cx:w.cx,cy:w.cy,rw:w.rw};
});
const step=async(dDeg)=>{await p.evaluate((dDeg)=>{
  const w=window.__wc, el=document.getElementById('wheel'), rad=0.8*w.rw;
  window.__arc += dDeg*Math.PI/180;
  el.dispatchEvent(w.mk('pointermove', w.cx+Math.cos(window.__arc)*rad, w.cy+Math.sin(window.__arc)*rad));
}, dDeg);};
for(let k=0;k<6;k++){await step(78);await sleep(60);await take();await sleep(60);await take();}
for(let k=0;k<12;k++){await step(-78);await sleep(60);await take();await sleep(60);await take();}
await p.evaluate(()=>{const w=window.__wc, el=document.getElementById('wheel');el.dispatchEvent(w.mk('pointerup', w.cx+0.8*w.rw, w.cy));});
const out={rect, samples};
console.log(JSON.stringify({out,errs:errs.slice(0,2)}));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
