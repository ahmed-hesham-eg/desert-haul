const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  const out = await page.evaluate(() => {
    const el = document.getElementById('dhCam');
    const hits = [];
    for (const sh of document.styleSheets) {
      let rs; try { rs = sh.cssRules; } catch(e) { continue; }
      const walk = (rules, media) => { for (const r of rules) {
        if (r.cssRules && r.conditionText !== undefined) { walk(r.cssRules, r.conditionText); continue; }
        if (!r.selectorText) continue;
        let m = false; try { m = el.matches(r.selectorText); } catch(e) {}
        if (m && /background|border/.test(r.style.cssText)) hits.push({sheet:(sh.href||'inline').split('/').pop(), media: media||'', sel: r.selectorText, css: r.style.cssText.slice(0,120)});
      }};
      walk(rs, '');
    }
    return hits;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
