const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(1200);
  const info = await page.evaluate(() => {
    const out = [];
    for (const id of ['dhCam','dhSet','dhIcons']) {
      const el = document.getElementById(id) || document.querySelector('.'+id);
      if (!el) { out.push({id, missing:true}); continue; }
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      out.push({id, rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)},
        bg: cs.backgroundColor, bgImage: cs.backgroundImage.slice(0,60), border: cs.borderTopWidth+' '+cs.borderTopColor,
        color: cs.color, opacity: cs.opacity, cls: el.className});
    }
    const icons = [...document.querySelectorAll('.dh-icons button, .dh-icons > *')].map(b=>{const r=b.getBoundingClientRect();return {id:b.id,w:Math.round(r.width),h:Math.round(r.height),x:Math.round(r.x),y:Math.round(r.y),bg:getComputedStyle(b).backgroundColor};});
    return {out, icons, ver: (document.getElementById('ver')||{}).textContent};
  });
  console.log(JSON.stringify(info));
  await page.screenshot({ path: '/tmp/photo/topright.png', clip: { x: 620, y: 0, width: 224, height: 240 } });
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
