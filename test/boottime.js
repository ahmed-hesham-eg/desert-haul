// Where the boot time goes: stage by stage, over N cold loads.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root=process.env.ROOT||'/workspace/truck-phase0';
const N=Number(process.env.N||3);
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8135,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const rows=[];
for(let i=0;i<N;i++){
  const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  const t0=Date.now();
  await p.goto('http://127.0.0.1:8135/index.html',{waitUntil:'domcontentloaded',timeout:90000});
  const nav=Date.now()-t0;
  const marks=[];
  for(let k=0;k<200;k++){
    const s=await p.evaluate(()=>({ready:!!window.__READY, stage:(window.__BOOT||{}).stage, tex:(window.__BOOT||{}).tex||null})).catch(()=>null);
    if(s){ if(!marks.length || marks[marks.length-1].stage!==s.stage || marks[marks.length-1].tex!==s.tex) marks.push({t:Date.now()-t0, stage:s.stage, tex:s.tex}); if(s.ready) break; }
    await sleep(100);
  }
  const ready=Date.now()-t0;
  // where the time actually went: fetch timings for the biggest assets
  const res=await p.evaluate(()=>performance.getEntriesByType('resource').map(r=>({n:r.name.split('/').pop(), d:Math.round(r.duration), s:Math.round(r.startTime)})).sort((a,b)=>b.d-a.d).slice(0,6));
  rows.push({nav, ready, marks, slowest:res});
  await p.close();
}
console.log(JSON.stringify(rows,null,1));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
