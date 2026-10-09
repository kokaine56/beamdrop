import puppeteer from 'puppeteer';

async function capture() {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--no-sandbox', '--ignore-certificate-errors'],
  });

  // 1. Mobile viewport with menu open (Dark)
  const mobilePage = await browser.newPage();
  await mobilePage.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await mobilePage.goto('https://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 600));

  const mobileBtn = await mobilePage.$('button[aria-label="Application menu"]');
  if (mobileBtn) {
    await mobileBtn.click();
    await new Promise((r) => setTimeout(r, 400));
  }

  const debugStyles = await mobilePage.evaluate(() => {
    const menu = document.querySelector('div[role="menu"]');
    const firstBtn = menu ? menu.querySelector('button') : null;
    const firstIcon = firstBtn ? firstBtn.querySelector('svg') : null;
    const toggle = menu ? menu.querySelector('div[role="switch"]') : null;
    return {
      menuRect: menu ? menu.getBoundingClientRect() : null,
      menuPadding: menu ? window.getComputedStyle(menu).padding : null,
      btnPadding: firstBtn ? window.getComputedStyle(firstBtn).padding : null,
      iconRect: firstIcon ? firstIcon.getBoundingClientRect() : null,
      toggleRect: toggle ? toggle.getBoundingClientRect() : null,
    };
  });
  console.log('DEBUG STYLES:', JSON.stringify(debugStyles, null, 2));

  await mobilePage.screenshot({ path: 'docs/screenshots/header_mobile_menu_open.png' });

  // 2. Mobile viewport with menu open (Light mode)
  await mobilePage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await new Promise((r) => setTimeout(r, 300));
  await mobilePage.screenshot({ path: 'docs/screenshots/header_mobile_menu_light.png' });

  // 3. Desktop viewport with menu open (Dark)
  const desktopPage = await browser.newPage();
  await desktopPage.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
  await desktopPage.goto('https://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 600));

  const desktopBtn = await desktopPage.$('button[aria-label="Application menu"]');
  if (desktopBtn) {
    await desktopBtn.click();
    await new Promise((r) => setTimeout(r, 400));
  }
  await desktopPage.screenshot({ path: 'docs/screenshots/header_desktop_menu_open.png' });

  await browser.close();
  console.log('Screenshots saved!');
}

capture().catch(console.error);
