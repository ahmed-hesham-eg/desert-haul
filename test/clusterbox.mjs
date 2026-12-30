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
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390; const proj=(v)=>{const q=v.clone().project(cam);return[+((q.x*0.5+0.5)*W).toFixed(1),+((-q.y*0.5+0.5)*H).toFixed(1)];};
  const boxOf=(o)=>{const b=new THREE.Box3().setFromObject(o);let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(const cx of [b.min.x,b.max.x])for(const cy of [b.min.y,b.max.y])for(const cz of [b.min.z,b.max.z]){
      const s=proj(new THREE.Vector3(cx,cy,cz));x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]);}
    return [+x0.toFixed(1),+y0.toFixed(1),+x1.toFixed(1),+y1.toFixed(1)];};
  const r={};
  let g=null,disp=null;
  scene.traverse(o=>{if(!g&&o.isMesh&&o.name==='Gauge_Faces'){const wp=o.getWorldPosition(new THREE.Vector3());if(wp.z>12.0)g=o;}
                     if(!disp&&o.name==='centreDisplay')disp=o;});
  if(g){ r.gauge=boxOf(g);
    // dial centres from the texture: (270.5,265.5) and (1008.5,265.5), r 204 in a 1280x512 sheet
    const bb=new THREE.Box3().setFromObject(g);
    const w=bb.max.x-bb.min.x, h=bb.max.y-bb.min.y;
    const at=(u,v)=>proj(new THREE.Vector3(bb.min.x+u*w, bb.max.y-v*h, (bb.min.z+bb.max.z)/2));
    r.speedo=at(270.5/1280,265.5/512); r.tacho=at(1008.5/1280,265.5/512);
    const a=at(270.5/1280-204/1280,265.5/512), c=at(1008.5/1280+204/1280,265.5/512);
    r.speedoLeftX=a[0]; r.tachoRightX=c[0];
    r.speedoRightX=at(270.5/1280+204/1280,265.5/512)[0]; r.tachoLeftX=at(1008.5/1280-204/1280,265.5/512)[0];
    r.dialDiaPx=+(r.speedoRightX-r.speedoLeftX).toFixed(1);
    r.gapPx=+(r.tachoLeftX-r.speedoRightX).toFixed(1);
  }
  if(disp) r.display=boxOf(disp);
  return r;
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
