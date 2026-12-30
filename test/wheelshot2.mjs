import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
await p.evaluateOnNewDocument(()=>{ try{ localStorage.setItem('dh.ctrl', JSON.stringify({mode:'wheel',sens:1.0})); }catch(e){} });
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
await new Promise(r=>setTimeout(r,500));
const shot=async(cs,file)=>{
  await p.evaluate((cs)=>{const THREE=window.__THREE,rn=window.__renderer,sc=window.__scene;
    const cam=new THREE.PerspectiveCamera(cs.fov||45,844/390,0.05,900);
    cam.position.set(cs.pos[0],cs.pos[1],cs.pos[2]); cam.lookAt(new THREE.Vector3(cs.at[0],cs.at[1],cs.at[2])); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
    if(!window.__RT){ window.__RT=new THREE.WebGLRenderTarget(844,390); window.__RT.texture.colorSpace=THREE.SRGBColorSpace; window.__BUF=new Uint8Array(844*390*4); }
    rn.setRenderTarget(window.__RT); rn.render(sc,cam); rn.readRenderTargetPixels(window.__RT,0,0,844,390,window.__BUF); rn.setRenderTarget(null);
    const c2=document.createElement('canvas'); c2.width=844; c2.height=390; const ctx=c2.getContext('2d'); const im=ctx.createImageData(844,390);
    for(let y=0;y<390;y++){const s=(389-y)*844*4,d=y*844*4; im.data.set(window.__BUF.subarray(s,s+844*4),d);} ctx.putImageData(im,0,0);
    let ov=document.getElementById('__shotbg');
    if(!ov){ov=document.createElement('img'); ov.id='__shotbg'; ov.style.cssText='position:fixed;left:0;top:0;width:844px;height:390px;z-index:0;'; document.body.insertBefore(ov,document.body.firstChild);}
    ov.src=c2.toDataURL('image/png'); const g=document.querySelector('canvas'); if(g) g.style.visibility='hidden';},cs);
  await new Promise(r=>setTimeout(r,250)); await p.screenshot({path:file});
};
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,1500)); await p.keyboard.up('ArrowUp');
await p.keyboard.down('ArrowLeft'); await new Promise(r=>setTimeout(r,2500)); await p.keyboard.up('ArrowLeft');
const st=await p.evaluate(()=>({road:window.__STATS.roadDeg, lock:window.__STATS.steerLockDeg, v:+(window.__STATS.speed*3.6).toFixed(1),
  drawn:(window.__truck.scaniaWheels||[]).filter(w=>w.steer).map(w=>+(w.pivot.rotation.y*57.2958).toFixed(2)),
  pos:[+window.__truck.pos.x.toFixed(2),+window.__truck.pos.z.toFixed(2)], yaw:+window.__truck.yaw.toFixed(3)}));
const px=st.pos[0], pz=st.pos[1];
const fwd=[Math.sin(st.yaw), Math.cos(st.yaw)];
const ax=[px+fwd[0]*2.2, pz+fwd[1]*2.2]; await shot({pos:[ax[0], 16, ax[1]+1], at:[ax[0], 0.4, ax[1]], fov:55}, '/tmp/wheel-lock-front.png');
await shot({pos:[ax[0]-4, 3.2, ax[1]+5], at:[ax[0], 0.5, ax[1]], fov:55}, '/tmp/wheel-lock-side.png');
console.log(JSON.stringify(st,null,1));
await b.close(); srv.close();
