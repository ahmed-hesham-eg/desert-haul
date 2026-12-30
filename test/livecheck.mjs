import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
const errs=[], fails=[], req=[];
p.on('console',m=>{ if(m.type()==='error') errs.push(m.text().slice(0,160)); });
p.on('pageerror',e=>errs.push('pageerror: '+String(e).slice(0,160)));
p.on('requestfailed',r=>fails.push(r.url()+' '+(r.failure()||{}).errorText));
p.on('response',r=>{ const u=r.url(); if(/tyre-scrub|sw\.js|controls\.js|bundle\.js|brake-/.test(u)) req.push(r.status()+' '+u.replace('https://ahmed-hesham-eg.github.io/desert-haul/','')); });
const t0=Date.now();
await p.goto('https://ahmed-hesham-eg.github.io/desert-haul/?v='+Date.now(),{waitUntil:'domcontentloaded',timeout:60000});
let ready=false; try{ await p.waitForFunction('window.__READY === true',{timeout:60000}); ready=true; }catch(e){}
const ms=Date.now()-t0;
const info=await p.evaluate(async()=>{
  const r={stamp:(window.__STATS&&window.__STATS.boot)||null, errors:window.__STATS?window.__STATS.errors:null};
  try{ const reg=await navigator.serviceWorker.getRegistration(); r.sw=!!reg; }catch(e){ r.sw='err'; }
  try{ const c=await caches.keys(); r.caches=c; }catch(e){ r.caches='err'; }
  try{ const res=await fetch('./sw.js',{cache:'no-store'}); const t=await res.text(); r.servedCache=(t.match(/const CACHE = '([^']+)'/)||[])[1]; r.hasScrub=/tyre-scrub\.ogg/.test(t); }catch(e){ r.servedCache='err'; }
  try{ const res=await fetch('./assets/tyre-scrub.ogg',{cache:'no-store'}); r.scrubStatus=res.status; r.scrubBytes=(await res.arrayBuffer()).byteLength; }catch(e){ r.scrubStatus='err'; }
  r.audioLayers=window.__AUDIO_LAYERS||null;
  return r;
});
console.log(JSON.stringify({ms,ready,errs:errs.slice(0,6),fails:fails.slice(0,6),req:req.slice(0,10),info},null,1));
await b.close();
