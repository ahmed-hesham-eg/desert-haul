const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--allow-file-access-from-files'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 60000 });
  const o = await p.evaluate(() => {
    const e = document.getElementById('ver');
    const cs = getComputedStyle(e);
    const hits = [];
    for (const sh of document.styleSheets) {
      let rs; try { rs = sh.cssRules; } catch (x) { continue; }
      for (const r of rs) { if (!r.selectorText) continue;
        let m = false; try { m = e.matches(r.selectorText); } catch (x) {}
        if (m && /font/.test(r.style.cssText)) hits.push({ sheet: (sh.href||'inline').split('/').pop(), sel: r.selectorText, css: r.style.cssText.slice(0,90) }); }
    }
    return { fs: cs.fontSize, ff: cs.fontFamily.slice(0,40), hits, inlineSheetRules: [...document.styleSheets].filter(s=>!s.href).map(s=>s.cssRules.length) };
  });
  console.log(JSON.stringify(o, null, 1));
  await b.close();
})();
