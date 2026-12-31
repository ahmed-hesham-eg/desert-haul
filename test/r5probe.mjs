import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1280,height:720,deviceScaleFactor:1});
const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,160)));
await p.goto('http://127.0.0.1:'+port+'/',{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,9000));
const out=await p.evaluate(()=>{
  const T=window.__THREE, S=window.__scene;
  const named=[]; S.traverse(o=>{ if(o.name&&/wheel|steer|rim/i.test(o.name)){ const bb=new T.Box3().setFromObject(o); const sz=bb.getSize(new T.Vector3()); named.push({n:o.name,t:o.type,kids:o.children.length,size:[+sz.x.toFixed(3),+sz.y.toFixed(3),+sz.z.toFixed(3)],vis:o.visible,sc:[+o.scale.x.toFixed(2),+o.scale.y.toFixed(2),+o.scale.z.toFixed(2)]}); } });
  const rim=S.getObjectByName('steeringRim');
  let rimBox=null;
  if(rim){ const bb=new T.Box3().setFromObject(rim); const s=bb.getSize(new T.Vector3()); rimBox={x:+s.x.toFixed(3),y:+s.y.toFixed(3),z:+s.z.toFixed(3)}; }
  const glass=[]; S.traverse(o=>{ if(o.isMesh&&o.material&&o.material.map&&o.material.map.texture&&o.material.color){ } });
  const mirrors=[]; S.traverse(o=>{ if(o.isMesh&&o.name&&/mirror/i.test(o.name)) mirrors.push({name:o.name,color:o.material&&o.material.color?o.material.color.getHexString():null,type:o.material&&o.material.type}); });
  const roofish=[]; S.traverse(o=>{ if(o.isMesh&&o.geometry&&o.geometry.parameters&&o.geometry.parameters.width>2.2&&o.geometry.parameters.height<0.1&&o.geometry.parameters.depth>2){ roofish.push({name:o.name||'(unnamed)',type:o.material.type,color:o.material.color?o.material.color.getHexString():null}); } });
  const eye=window.__camera?{x:+window.__camera.position.x.toFixed(2),y:+window.__camera.position.y.toFixed(2),z:+window.__camera.position.z.toFixed(2)}:null;
  return {named:named.slice(0,10), rimBox, mirrors:mirrors.slice(0,6), roofish:roofish.slice(0,4), eye, camMode:window.__camMode||null};
});
console.log(JSON.stringify({...out, errs:errs.slice(0,3)},null,1));
await b.close(); srv.close();
