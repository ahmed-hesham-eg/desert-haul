const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root='/workspace/live-0902';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8114,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:1600,height:720,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:8114/index.html',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1000);
const out=await p.evaluate(()=>{
 const THREE=window.__THREE, spin=window.__truck.cab.wheelSpin;
 const inv=new THREE.Matrix4().copy(spin.matrixWorld).invert();
 const res=[];
 spin.traverse(o=>{ if(!o.isMesh) return;
  const m=new THREE.Matrix4().multiplyMatrices(inv,o.matrixWorld);
  const pa=o.geometry.attributes.position, v=new THREE.Vector3();
  let n=0, rmax=0, amax=0, far=0, near=0; const hist={};
  for(let i=0;i<pa.count;i++){
    v.fromBufferAttribute(pa,i).applyMatrix4(m);
    const r=Math.hypot(v.x,v.y), a=Math.abs(v.z);
    n++; rmax=Math.max(rmax,r); amax=Math.max(amax,a);
    if(a>0.08) far++; else near++;
    const k=Math.floor(r*20)/20; hist[k]=(hist[k]||0)+1;
  }
  res.push({name:o.name||'(anon)', mat:(o.material&&o.material.name)||null, n, rmax:+rmax.toFixed(3), amax:+amax.toFixed(3), outOfPlane:far, inPlane:near, rimRing:(hist[3.3]||0)+(hist[3.35]||0)+(hist[3.4]||0)+(hist[3.45]||0)+(hist[3.5]||0)+(hist[3.55]||0)+(hist[3.6]||0)});
 });
 return {spinScale:spin.matrixWorld.elements.slice(0,3), res};
});
console.log(JSON.stringify(out,null,1));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
