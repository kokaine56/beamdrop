import puppeteer from 'puppeteer';

async function testHttpsTransfer() {
  console.log('=== BeamDrop HTTPS & Secure Context Verification ===\n');

  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--ignore-certificate-errors', // simulates a browser that has the local Root CA installed
      '--use-fake-ui-for-media-stream',
    ],
  });

  const hostPage = await browser.newPage();
  const guestPage = await browser.newPage();

  // Forward console logs for debugging
  hostPage.on('console', (msg) => console.log('[Host Console]:', msg.text()));
  guestPage.on('console', (msg) => console.log('[Guest Console]:', msg.text()));
  hostPage.on('pageerror', (err) => console.error('[Host Page Error]:', err.message));
  guestPage.on('pageerror', (err) => console.error('[Guest Page Error]:', err.message));

  console.log('1. Loading host on https://localhost:5173/ ...');
  await hostPage.goto('https://localhost:5173/', { waitUntil: 'networkidle0' });

  // Verify Host Secure Context & OPFS
  const hostCapabilities = await hostPage.evaluate(async () => {
    return {
      isSecureContext: window.isSecureContext,
      hasStorage: Boolean(navigator.storage),
      hasGetDirectory: typeof navigator.storage?.getDirectory === 'function',
      protocol: window.location.protocol,
    };
  });
  console.log('Host Capabilities:', hostCapabilities);

  // Wait for session and qrUrl
  await hostPage.waitForFunction(() => {
    return Boolean(window.__appStore?.getState().qrUrl);
  }, { timeout: 10000 });

  const qrUrl = await hostPage.evaluate(() => window.__appStore.getState().qrUrl);
  console.log('Host Generated QR URL:', qrUrl);

  if (!qrUrl.startsWith('https://')) {
    throw new Error(`FAIL: QR URL is not HTTPS: ${qrUrl}`);
  }
  console.log('✓ Host QR URL uses HTTPS protocol');

  console.log('\n2. Simulating LAN Guest connecting via generated HTTPS URL...');
  console.log('Target URL:', qrUrl);
  await guestPage.goto(qrUrl, { waitUntil: 'networkidle0' });

  // Verify Guest Secure Context & OPFS on the LAN address
  const guestCapabilities = await guestPage.evaluate(async () => {
    return {
      isSecureContext: window.isSecureContext,
      hasStorage: Boolean(navigator.storage),
      hasGetDirectory: typeof navigator.storage?.getDirectory === 'function',
      origin: window.location.origin,
      protocol: window.location.protocol,
    };
  });
  console.log('Guest Capabilities on LAN:', guestCapabilities);

  if (!guestCapabilities.isSecureContext) {
    throw new Error('FAIL: Guest on LAN origin is NOT in Secure Context');
  }
  if (!guestCapabilities.hasGetDirectory) {
    throw new Error('FAIL: Guest navigator.storage.getDirectory is missing');
  }
  console.log('✓ Guest is in Secure Context with OPFS storage enabled!');

  // Wait for Host to see guest request and show Approve button
  console.log('\n3. Waiting for Host Approve button...');
  await hostPage.waitForFunction(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent && b.textContent.includes('Approve')
    );
    return !!btn;
  }, { timeout: 15000 });

  console.log('Clicking Approve button on host...');
  await hostPage.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent && b.textContent.includes('Approve')
    );
    btn?.click();
  });

  // Wait 5s for WebRTC P2P connection to establish
  console.log('4. Waiting 5s for WebRTC P2P connection...');
  await new Promise((r) => setTimeout(r, 5000));

  const hostState = await hostPage.evaluate(() => {
    const s = window.__appStore.getState();
    return { isConnected: s.isConnected, sessionState: s.sessionState, webRTCState: s.webRTCState, connType: s.connectionType };
  });
  const guestState = await guestPage.evaluate(() => {
    const s = window.__appStore.getState();
    return { isConnected: s.isConnected, sessionState: s.sessionState, webRTCState: s.webRTCState, connType: s.connectionType };
  });
  console.log('Host State:', hostState);
  console.log('Guest State:', guestState);

  // 5. Test File Transfer over WebRTC DataChannels in HTTPS
  console.log('\n5. Sending test file (5 MB) across WebRTC DataChannels over HTTPS origin...');
  await hostPage.evaluate(async () => {
    const size = 5 * 1024 * 1024;
    const buffer = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      buffer[i] = (i % 251);
    }
    const file = new File([buffer], 'https-verify-test.bin', { type: 'application/octet-stream' });
    await window.__transferEngine.sendFile(file);
  });

  console.log('6. Waiting for receiver worker and transfer completion...');
  await guestPage.waitForFunction(() => {
    const entries = window.__timelineStore?.getState().entries || [];
    const transferEntry = entries.find((e) => e.type === 'file_transfer' && e.direction === 'received');
    return transferEntry && transferEntry.state === 'completed';
  }, { timeout: 20000 });

  const guestStats = await guestPage.evaluate(() => {
    const entries = window.__timelineStore?.getState().entries || [];
    return entries.find((e) => e.type === 'file_transfer' && e.direction === 'received');
  });

  console.log('✓ HTTPS File Transfer Completed Successfully!');
  console.log('Stats:', {
    fileName: guestStats?.fileName,
    fileSize: guestStats?.fileSize,
    state: guestStats?.state,
    hasBlob: Boolean(guestStats?.blobUrl),
  });

  await browser.close();
  console.log('\n=== ALL HTTPS ACCEPTANCE TESTS PASSED ===\n');
}

testHttpsTransfer().catch((err) => {
  console.error('\n❌ HTTPS Test Failed:', err);
  process.exit(1);
});
