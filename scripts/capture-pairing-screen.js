import puppeteer from 'puppeteer';

async function capture() {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--no-sandbox', '--ignore-certificate-errors'],
  });

  // 1. Desktop Dark
  const desktopPage = await browser.newPage();
  await desktopPage.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
  await desktopPage.goto('https://localhost:5173/', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1200));
  await desktopPage.screenshot({ path: 'docs/screenshots/pair_screen_desktop.png' });

  // 2. Desktop Light
  await desktopPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await new Promise((r) => setTimeout(r, 400));
  await desktopPage.screenshot({ path: 'docs/screenshots/pair_screen_desktop_light.png' });

  // Reset to dark for LAN test
  await desktopPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  const allBtns = await desktopPage.$$('button');
  for (const b of allBtns) {
    const text = await desktopPage.evaluate((el) => el.textContent, b);
    if (text && text.includes('Direct LAN')) {
      await b.click();
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 600));
  await desktopPage.screenshot({ path: 'docs/screenshots/pair_screen_lan_mode.png' });

  // 3. Mobile Dark
  const mobilePage = await browser.newPage();
  await mobilePage.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await mobilePage.goto('https://localhost:5173/', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1200));
  await mobilePage.screenshot({ path: 'docs/screenshots/pair_screen_mobile.png' });

  // 4. Mobile Light
  await mobilePage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await new Promise((r) => setTimeout(r, 400));
  await mobilePage.screenshot({ path: 'docs/screenshots/pair_screen_mobile_light.png' });

  await browser.close();
  console.log('Pairing screen screenshots saved!');
}

capture().catch(console.error);
