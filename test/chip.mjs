import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1280,height:720,deviceScaleFactor:1});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
await new Promise(r=>setTimeout(r,800));
const out=await p.evaluate(()=>{
  const hits=[];
  document.querySelectorAll('*').forEach(el=>{
    const t=(el.textContent||'').trim();
    if(/jobs/i.test(t) && t.length<24){
      const r=el.getBoundingClientRect();
      hits.push({tag:el.tagName, id:el.id, cls:el.className, text:t, rect:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)], parent:(el.parentElement&&el.parentElement.id)||(el.parentElement&&el.parentElement.className)||''});
    }
  });
  return {hits, boot:{tex:window.__BOOT&&window.__BOOT.tex, trailer:window.__TRAILER_READY, stage:window.__BOOT&&window.__BOOT.stage}};
});
console.log(JSON.stringify(out,null,1));
await b.close();
