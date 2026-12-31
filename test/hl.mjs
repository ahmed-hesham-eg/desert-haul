import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1598,height:719,deviceScaleFactor:1});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:70000});
const r=await p.evaluate(()=>{
  const out={hasLightStats: typeof window.__lightStats==='function', hasHlIntensity: typeof window.__hlIntensity==='function'};
  try{ out.stats=window.__lightStats&&window.__lightStats(); }catch(e){ out.stats='err '+e.message; }
  return out;
});
console.log(JSON.stringify(r,null,1));
await b.close();
