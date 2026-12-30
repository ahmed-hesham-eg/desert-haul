// Point the truck at a model that does not exist: it must reach "failed" with a RETRY
// button, not sit on "stalled" for ever.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root='/workspace/truck-phase0';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8143,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.evaluateOnNewDocument(()=>{ window.__TRUCK_URL='./assets/does-not-exist.glb'; });
const t0=Date.now();
await p.goto('http://127.0.0.1:8143/index.html',{waitUntil:'domcontentloaded',timeout:90000});
const marks=[];
for(let k=0;k<200;k++){
  const s=await p.evaluate(()=>({stage:(window.__BOOT||{}).stage, tex:(window.__BOOT||{}).tex||null, err:(window.__BOOT||{}).err||null,
    retry:!!document.querySelector('#loading .retry'), pe:(getComputedStyle(document.getElementById('loading')).pointerEvents),
    errText:(document.getElementById('err')||{}).textContent||null})).catch(()=>null);
  if(s && (!marks.length || marks[marks.length-1].stage!==s.stage || marks[marks.length-1].tex!==s.tex)){
    marks.push({t:Date.now()-t0, ...s});
  }
  if(s && s.stage==='failed') break;
  await sleep(500);
}
console.log(JSON.stringify({marks},null,1));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
