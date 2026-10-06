const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch();
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', error => console.log('PAGE ERROR:', error.message));
  page.on('requestfailed', request => console.log('REQUEST FAILED:', request.url(), request.failure().errorText));
  
  console.log('Navigating...');
  await page.goto('http://localhost:3001/j/123456#secret123', { waitUntil: 'networkidle0' });
  console.log('Navigation complete');
  
  const body = await page.evaluate(() => document.body.innerHTML);
  console.log('Body length:', body.length);
  if (body.length < 500) {
    console.log('Body content:', body);
  }
  
  await browser.close();
})();
