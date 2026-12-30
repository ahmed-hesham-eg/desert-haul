import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
await new Promise(r=>setTimeout(r,600));
const shot=async(cs,file)=>{
  await p.evaluate((cs)=>{
    const THREE=window.__THREE, rn=window.__renderer, sc=window.__scene;
    const cam=new THREE.PerspectiveCamera(cs.fov||45,844/390,0.1,900);
    cam.position.set(cs.pos[0],cs.pos[1],cs.pos[2]); cam.lookAt(new THREE.Vector3(cs.at[0],cs.at[1],cs.at[2]));
    cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
    if(!window.__RT){ window.__RT=new THREE.WebGLRenderTarget(844,390); window.__RT.texture.colorSpace=THREE.SRGBColorSpace; window.__BUF=new Uint8Array(844*390*4); }
    rn.setRenderTarget(window.__RT); rn.render(sc,cam); rn.readRenderTargetPixels(window.__RT,0,0,844,390,window.__BUF); rn.setRenderTarget(null);
    const c2=document.createElement('canvas'); c2.width=844; c2.height=390; const ctx=c2.getContext('2d'); const im=ctx.createImageData(844,390);
    for(let y=0;y<390;y++){ const s=(389-y)*844*4, d=y*844*4; im.data.set(window.__BUF.subarray(s,s+844*4),d); }
    ctx.putImageData(im,0,0);
    let ov=document.getElementById('__shotbg');
    if(!ov){ ov=document.createElement('img'); ov.id='__shotbg'; ov.style.cssText='position:fixed;left:0;top:0;width:844px;height:390px;z-index:0;'; document.body.insertBefore(ov,document.body.firstChild); }
    ov.src=c2.toDataURL('image/png');
    const gcv=document.querySelector('canvas'); if(gcv) gcv.style.visibility='hidden';
  },cs);
  await new Promise(r=>setTimeout(r,250)); await p.screenshot({path:file});
};
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,4000)); await p.keyboard.up('ArrowUp');
const drop=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck; const node=t.trailerWrap||t.trailerPivot;
  const ok=t.setCoupled(false); node.updateWorldMatrix(true,true);
  const v=new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
  return {ok, coupled:t.coupled, mass:t.mass, dropPos:[+v.x.toFixed(2),+v.z.toFixed(2)], truckPos:[+t.pos.x.toFixed(2),+t.pos.z.toFixed(2)]};});
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,6000)); await p.keyboard.up('ArrowUp');
await new Promise(r=>setTimeout(r,400));
const after=await p.evaluate(()=>{const THREE=window.__THREE,t=window.__truck; const node=t.trailerWrap||t.trailerPivot; node.updateWorldMatrix(true,true);
  const v=new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
  return {trailerPos:[+v.x.toFixed(2),+v.z.toFixed(2)], truckPos:[+t.pos.x.toFixed(2),+t.pos.z.toFixed(2)], coupled:t.coupled,
    gap:+Math.hypot(v.x-t.pos.x, v.z-t.pos.z).toFixed(2)};});
const d=drop.dropPos, a=after;
await shot({pos:[a.truckPos[0], 26, a.truckPos[1]], at:[d[0], 1.5, d[1]], fov:50}, '/tmp/tr-proof-back.png');
await shot({pos:[d[0]+14, 7, d[1]-16], at:[d[0], 1.8, d[1]], fov:50}, '/tmp/tr-proof-parked.png');
console.log(JSON.stringify({drop, after},null,1));
await b.close(); srv.close();
