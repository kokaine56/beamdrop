import puppeteer from 'puppeteer';

async function testPair() {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--ignore-certificate-errors']
  });

  const hostPage = await browser.newPage();
  const guestPage = await browser.newPage();

  hostPage.on('console', msg => console.log('[HOST]', msg.type(), msg.text()));
  hostPage.on('pageerror', err => console.log('[HOST ERROR]', err.message));

  guestPage.on('console', msg => console.log('[GUEST]', msg.type(), msg.text()));
  guestPage.on('pageerror', err => console.log('[GUEST ERROR]', err.message));

  console.log('1. Loading host...');
  await hostPage.goto('https://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1500));

  // Get QR URL
  const qrUrl = await hostPage.evaluate(() => window.__appStore.getState().qrUrl);
  console.log('Host qrUrl:', qrUrl);

  const joinUrl = qrUrl.replace(/^https?:\/\/[^/]+/, 'https://localhost:5173');
  console.log('2. Loading guest with URL:', joinUrl);

  await guestPage.goto(joinUrl, { waitUntil: 'domcontentloaded' });

  console.log('3. Waiting 3 seconds for session state...');
  await new Promise(r => setTimeout(r, 3000));

  const hostSessionState = await hostPage.evaluate(() => window.__appStore.getState().sessionState);
  const guestSessionState = await guestPage.evaluate(() => window.__appStore.getState().sessionState);
  console.log('Host session state:', hostSessionState);
  console.log('Guest session state:', guestSessionState);

  // Check if Host has approval modal
  const hasApproveButton = await hostPage.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Approve'));
    return !!btn;
  });
  console.log('Host has Approve button:', hasApproveButton);

  if (hasApproveButton) {
    console.log('Clicking Approve button on host...');
    await hostPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Approve'));
      btn.click();
    });
  }

  console.log('4. Waiting 5s for WebRTC connection...');
  await new Promise(r => setTimeout(r, 5000));

  const finalHost = await hostPage.evaluate(() => ({
    isConnected: window.__appStore.getState().isConnected,
    sessionState: window.__appStore.getState().sessionState,
    webRTCState: window.__appStore.getState().webRTCState,
    error: window.__appStore.getState().error
  }));
  const finalGuest = await guestPage.evaluate(() => ({
    isConnected: window.__appStore.getState().isConnected,
    sessionState: window.__appStore.getState().sessionState,
    webRTCState: window.__appStore.getState().webRTCState,
    error: window.__appStore.getState().error
  }));

  console.log('Final Host:', finalHost);
  console.log('Final Guest:', finalGuest);
  console.log('Host Page URL:', hostPage.url());
  console.log('Guest Page URL:', guestPage.url());
  console.log('Guest Body Text:', await guestPage.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim()));

  await browser.close();
}

testPair().catch(console.error);
