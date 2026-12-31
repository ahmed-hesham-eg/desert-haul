import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1280,height:720,deviceScaleFactor:1});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
await new Promise(r=>setTimeout(r,1500));
const out=await p.evaluate(()=>{
  return {
    near:document.elementsFromPoint(640,430).slice(0,4).map(e=>e.tagName+'#'+e.id+'.'+e.className),
    anyJobsBtn: !!document.getElementById('jobsBtn'),
    boot:{tex:window.__BOOT&&window.__BOOT.tex, trailer:window.__BOOT&&window.__BOOT.trailer, stage:window.__BOOT&&window.__BOOT.stage, err:window.__BOOT&&window.__BOOT.err}};
});
console.log(JSON.stringify(out,null,1));
await p.screenshot({path:'/downloads/start-chip.png'});
await b.close();
