import puppeteer from 'puppeteer';

async function testVerifiedPair() {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--no-sandbox', '--ignore-certificate-errors'],
  });

  const hostPage = await browser.newPage();
  const guestPage = await browser.newPage();

  hostPage.on('console', msg => console.log('[HOST]', msg.text()));
  guestPage.on('console', msg => console.log('[GUEST]', msg.text()));

  console.log('1. Loading host on https://localhost:5173/ ...');
  await hostPage.goto('https://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 2000));

  const hostInfo = await hostPage.evaluate(() => {
    const s = window.__appStore ? window.__appStore.getState() : null;
    return {
      qrUrl: s ? s.qrUrl : null,
      tunnelUrl: s ? s.tunnelUrl : null,
      tunnelActive: s ? s.tunnelActive : null,
      linkMode: s ? s.linkMode : null,
    };
  });
  console.log('Host store status:', hostInfo);

  if (!hostInfo.qrUrl) {
    throw new Error('Host qrUrl is missing');
  }

  console.log('2. Loading guest using host pairing URL:', hostInfo.qrUrl);
  // Guest navigates directly to the verified tunnel URL!
  await guestPage.goto(hostInfo.qrUrl, { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 3000));

  // Check if Host has approval modal and approve
  console.log('3. Checking for approve prompt on host...');
  const approved = await hostPage.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent && b.textContent.includes('Approve')
    );
    if (btn) {
      btn.click();
      return true;
    }
    return false;
  });
  console.log('Approved guest on host:', approved);

  console.log('4. Waiting 4s for direct WebRTC connection...');
  await new Promise((r) => setTimeout(r, 4000));

  const finalHost = await hostPage.evaluate(() => {
    const s = window.__appStore ? window.__appStore.getState() : null;
    return {
      isConnected: s ? s.isConnected : false,
      sessionState: s ? s.sessionState : null,
      webRTCState: s ? s.webRTCState : null,
      remoteDevice: s && s.remoteDevice ? s.remoteDevice.name : null,
    };
  });
  const finalGuest = await guestPage.evaluate(() => {
    const s = window.__appStore ? window.__appStore.getState() : null;
    return {
      isConnected: s ? s.isConnected : false,
      sessionState: s ? s.sessionState : null,
      webRTCState: s ? s.webRTCState : null,
      remoteDevice: s && s.remoteDevice ? s.remoteDevice.name : null,
    };
  });

  console.log('Final Host Status:', finalHost);
  console.log('Final Guest Status:', finalGuest);

  await browser.close();
  console.log('Test complete!');
}

testVerifiedPair().catch(console.error);
