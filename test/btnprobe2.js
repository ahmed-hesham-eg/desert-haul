const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  const out = await page.evaluate(() => {
    const rules = [];
    for (const sh of document.styleSheets) {
      let rs; try { rs = sh.cssRules; } catch(e) { rules.push({sheet: sh.href, err: e.message}); continue; }
      for (const r of rs) {
        const t = r.selectorText || r.cssText.slice(0,40);
        if (/dh-rnd|dh-top/.test(t)) rules.push({sheet: (sh.href||'inline').split('/').pop(), sel: t, css: r.cssText.slice(0,140)});
      }
    }
    const el = document.getElementById('dhCam');
    return { rules, inline: el.getAttribute('style'), html: el.outerHTML.slice(0,100),
      bg: getComputedStyle(el).background.slice(0,90), bs: getComputedStyle(el).boxShadow.slice(0,60),
      parentClass: el.parentElement.className, parentW: el.parentElement.getBoundingClientRect().width };
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
