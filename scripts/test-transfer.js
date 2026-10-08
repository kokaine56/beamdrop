import puppeteer from 'puppeteer';

async function testTransfer() {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const hostPage = await browser.newPage();
  const guestPage = await browser.newPage();

  console.log('1. Loading host...');
  await hostPage.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });

  const qrUrl = await hostPage.evaluate(() => window.__appStore.getState().qrUrl);
  const joinUrl = qrUrl.replace(/http:\/\/[^/]+/, 'http://localhost:5173');
  console.log('2. Loading guest with URL:', joinUrl);

  await guestPage.goto(joinUrl, { waitUntil: 'networkidle0' });

  console.log('3. Waiting for Host Approve button...');
  await hostPage.waitForFunction(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Approve'));
    return !!btn;
  }, { timeout: 10000 });

  console.log('Clicking Approve button on host...');
  await hostPage.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent && b.textContent.includes('Approve'));
    btn.click();
  });

  console.log('4. Waiting 5s for WebRTC P2P connection...');
  await new Promise(r => setTimeout(r, 5000));

  const hostConnected = await hostPage.evaluate(() => window.__appStore.getState().isConnected);
  const guestConnected = await guestPage.evaluate(() => window.__appStore.getState().isConnected);
  console.log('Host connected:', hostConnected, 'Guest connected:', guestConnected);

  // Trigger synthetic 5 MB file transfer from host to guest
  console.log('5. Initiating 5 MB file transfer over parallel striped channels...');
  await hostPage.evaluate(async () => {
    const size = 5 * 1024 * 1024;
    const buffer = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      buffer[i] = (i % 251);
    }
    const file = new File([buffer], 'high-speed-test.bin', { type: 'application/octet-stream' });
    
    await window.__transferEngine.sendFile(file);
  });

  console.log('6. Waiting for transfer completion...');
  await guestPage.waitForFunction(() => {
    const entries = window.__timelineStore?.getState().entries || [];
    const transferEntry = entries.find(e => e.type === 'file_transfer' && e.direction === 'received');
    return transferEntry && transferEntry.state === 'completed';
  }, { timeout: 15000 });

  const hostStats = await hostPage.evaluate(() => {
    const entries = window.__timelineStore?.getState().entries || [];
    return entries.find(e => e.type === 'file_transfer' && e.direction === 'sent');
  });

  const guestStats = await guestPage.evaluate(() => {
    const entries = window.__timelineStore?.getState().entries || [];
    return entries.find(e => e.type === 'file_transfer' && e.direction === 'received');
  });

  console.log('Transfer Succeeded!');
  console.log('Host Send Stats:', {
    fileName: hostStats?.fileName,
    fileSize: hostStats?.fileSize,
    state: hostStats?.state,
    speedMBps: ((hostStats?.speed || 0) / (1024 * 1024)).toFixed(2) + ' MB/s'
  });
  console.log('Guest Receive Stats:', {
    fileName: guestStats?.fileName,
    fileSize: guestStats?.fileSize,
    state: guestStats?.state,
    blobUrl: !!guestStats?.blobUrl
  });

  await browser.close();
}

testTransfer().catch(console.error);
