// does the rig re-couple itself inside range? drop, park close, wait, and look
import puppeteer from 'puppeteer-core';
const URL='https://ahmed-hesham-eg.github.io/desert-haul/?bust='+Date.now();
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390});
await p.setCacheEnabled(false);
await p.goto(URL,{waitUntil:'domcontentloaded',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:120000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:30000});
await new Promise(r=>setTimeout(r,800));
const out = await p.evaluate(async () => {
  const T=window.__truck; const S=()=>({coupled:T.coupled, label:document.getElementById('hitchState').textContent, cls:document.getElementById('hitch').className,
    trailerZ:+T.trailerWrap.getWorldPosition(new window.__THREE.Vector3()).z.toFixed(2)});
  const r={ beforeDrop:S() };
  T.setCoupled(false);
  r.afterDrop = S();
  // park 4 m behind the parked kingpin, dead still, and wait 3 s with no input
  T.pos.z = T.parkedTrailer.elements[14] + 4; T.pos.x = T.parkedTrailer.elements[12]; T.speed=0; T.dl.v=0;
  await new Promise(res=>setTimeout(res,3000));
  r.parkedAt4m = S();
  await new Promise(res=>setTimeout(res,3000));
  r.after6s = S();
  return r;
});
console.log(JSON.stringify(out,null,1));
await b.close();
