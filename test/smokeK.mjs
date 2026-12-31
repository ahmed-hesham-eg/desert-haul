import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
const errs=[];
p.on('console',m=>{ if(m.type()==='error') errs.push(m.text().slice(0,200)); });
p.on('pageerror',e=>errs.push('pageerror: '+String(e).slice(0,200)));
const t0=Date.now();
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded',timeout:60000});
let ready=false; try{ await p.waitForFunction('window.__READY === true',{timeout:70000}); ready=true; }catch(e){}
const ms=Date.now()-t0;
const r1=await p.evaluate(()=>({boot:(window.__BOOT||{}).stage, err:(window.__BOOT||{}).err, texFailed:(window.__BOOT||{}).texFailed, errors:(window.__STATS||{}).errors, loop:window.__LOOP||null, jobsBtn:!!document.getElementById('jobsBtn')}));
// open the board
let board=null;
try{ await p.click('#jobsBtn'); await new Promise(r=>setTimeout(r,600));
  board=await p.evaluate(()=>({open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen()), text:(document.body.innerText.match(/JOBS[\s\S]{0,120}/)||[''])[0].slice(0,120)}));
  // pick the first job
  const clicked=await p.evaluate(()=>{ const els=[...document.querySelectorAll('button,[role=button],.dhj-job,.job')]; const t=els.find(e=>/accept|take|haul/i.test(e.textContent||'')); if(t){t.click(); return t.textContent.trim().slice(0,40);} return null; });
  await new Promise(r=>setTimeout(r,800));
  board.picked=clicked;
  board.after=await p.evaluate(()=>({loop:window.__LOOP||null, job:(document.getElementById('dhJob')||{}).textContent, mass:window.__truck?window.__truck.mass:null, open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen())}));
}catch(e){ board={err:String(e).slice(0,120)}; }
// start and drive
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,500));
await p.keyboard.down('w'); await new Promise(r=>setTimeout(r,4000)); await p.keyboard.up('w');
const drive=await p.evaluate(()=>({kmh:window.__truck?+(window.__truck.speed*3.6).toFixed(1):null, odo:window.__truck?+(window.__truck.odometer||0).toFixed(1):null, loop:window.__LOOP||null, errors:(window.__STATS||{}).errors}));
console.log(JSON.stringify({ms,ready,r1,board,drive,errs:errs.slice(0,6)},null,1));
await b.close();
