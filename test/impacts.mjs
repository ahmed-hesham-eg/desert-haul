import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,140));});
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,2500));
const out=await p.evaluate(()=>{
  const miss=(window.__audioMissing||[]);
  const a=window.__audio;
  const r=[];
  for(const k of ['car','truck','barrier']) r.push({kind:k, played:a.impact(k,0.5)});
  const s=window.__IMPACTS();
  return {missing:miss, played:r, after:s, hasFn:typeof a.impact==='function'};
});
console.log(JSON.stringify(out,null,1));
console.log('errs', errs.slice(0,4));
await b.close();
