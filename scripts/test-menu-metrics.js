import puppeteer from 'puppeteer';

async function test() {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--no-sandbox', '--ignore-certificate-errors'],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto('https://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 600));

  const mobileBtn = await page.$('button[aria-label="Application menu"]');
  if (mobileBtn) {
    await mobileBtn.click();
    await new Promise((r) => setTimeout(r, 400));
  }

  const res = await page.evaluate(() => {
    const el = document.querySelector('div[role="menu"]');
    const sheets = Array.from(document.styleSheets);
    const rules = [];
    for (const s of sheets) {
      try {
        const check = (rList) => {
          for (const r of rList) {
            if (r.selectorText && el.matches(r.selectorText)) {
              rules.push({ sel: r.selectorText, css: r.cssText });
            }
            if (r.cssRules) check(r.cssRules);
          }
        };
        check(s.cssRules);
      } catch (e) {}
    }
    return rules;
  });
  console.log('ALL MATCHING RULES FOR MENU:', JSON.stringify(res, null, 2));

  await browser.close();
}

test().catch(console.error);
