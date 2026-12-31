import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1280,height:720,deviceScaleFactor:1});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,150)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:90000});
// a REFUSED run, in the shape the patched model now emits: same real rows the 13:03 build logged
const rep={job:'gravel',title:'Bagged gravel',cargo:'bagged gravel',weightT:22,delivered:true,
 refused:true,accepted:false,t:170.27,clock:'2:50',deadlineSec:248,lateSec:0,distanceM:2008,routeM:2003,
 maxSpeedKmh:76,condition:0,damage:100,impacts:{barrier:18,traffic:17},offroadM:0,damagePerImpact:2.9,
 score:0,scoreRaw:500,breakdown:{condition:0,time:0,distance:0},payBase:145,timeFactor:1,conditionFactor:0,
 deliveryFloor:0.5,floored:false,payout:0,fuelUsedL:4.96,fuelPricePerL:3.6,fuelCost:17.86,fuelSharePct:12.3,
 tolls:0,net:-17.86,
 faults:[{at:'0:00',kind:'start',cause:'Run started: Bagged gravel, 22 t of bagged gravel',detail:'deadline 4:08 for 2000 m',cost:0},
  {at:'0:04',kind:'impact',cause:'Hit traffic at 26 km/h',detail:'closed at 119 km/h',cost:100},
  {at:'0:50',kind:'impact',cause:'Hit the rail at 65 km/h',detail:'26 cm past the rail, 1.05 s in contact, 9 m slid',cost:0},
  {at:'2:50',kind:'refused',cause:'Delivered 2008 m in 2:50 but the load was refused',detail:'condition 0%, on time, paid 0 of 145',cost:0}]};
await p.evaluate((r)=>{ window.DesertHud.showEnd(r); }, rep);
await new Promise(r=>setTimeout(r,900));
const shown=await p.evaluate(()=>{
  const root=document.getElementById('dhEnd')||document.querySelector('.dh-end');
  const tag=document.querySelector('.dh-end__tag');
  const stats=[...document.querySelectorAll('.dh-end__stat')].map(e=>e.textContent.trim());
  const deltas=[...document.querySelectorAll('.dh-end__delta')].map(e=>e.textContent.trim());
  const fh=(document.querySelector('.dh-end__fhcost')||{}).textContent||'';
  const rows=document.querySelectorAll('.dh-end__row').length;
  const go=[...document.querySelectorAll('button')].find(b=>/CONTINUE/i.test(b.textContent||''));
  const r2=go?go.getBoundingClientRect():null;
  const tg=document.querySelector('.dh-end__tag');
  return {on: root?root.className:null, tag:tag?tag.textContent:null, tagCls:tg?tg.className:null, tagColor:tg?getComputedStyle(tg).color:null, stats, deltas, fh, rows,
    cont: r2?{x:Math.round(r2.left+r2.width/2),y:Math.round(r2.top+r2.height/2)}:null};
});
await p.screenshot({path:'/downloads/endcard-refused.png'});
let after=null;
if(shown.cont){ await p.mouse.click(shown.cont.x, shown.cont.y); await new Promise(r=>setTimeout(r,1000));
  after=await p.evaluate(()=>{
    const d=document.getElementById('done');
    return {endCard:(document.querySelector('.dh-end')||{}).className||'', doneCls:d?d.className:null, doneDisp:d?getComputedStyle(d).display:null,
      jobsOpen: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen()),
      doneButtons:[...document.querySelectorAll('#done button')].map(b=>b.textContent.trim()),
      visible:[...document.querySelectorAll('#done button')].filter(b=>b.getBoundingClientRect().width>2).map(b=>b.textContent.trim()),
      startCls:(document.getElementById('start')||{}).className||''};
  });
  await p.screenshot({path:'/downloads/endcard-after-continue.png'}); }
console.log(JSON.stringify({shown, after, errs:errs.slice(0,4)},null,1));
await b.close();
