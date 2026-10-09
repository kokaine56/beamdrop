import puppeteer from 'puppeteer';

async function verifyMobileUi() {
  console.log('=== BeamDrop Mobile UI/UX Verification ===\n');

  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--ignore-certificate-errors',
      '--use-fake-ui-for-media-stream',
    ],
  });

  const hostPage = await browser.newPage();
  const mobilePage = await browser.newPage();

  // Test mobile viewport matrix
  const viewports = [
    { name: '360px Compact Android', width: 360, height: 740 },
    { name: '375px Standard Compact', width: 375, height: 667 },
    { name: '390px Pixel / Modern', width: 390, height: 844 },
    { name: '412px Galaxy S21 / Pixel 7', width: 412, height: 915 },
    { name: '430px Large Phone', width: 430, height: 932 },
    { name: '740x360 Landscape Phone', width: 740, height: 360 },
  ];

  // 1. Establish session between Host (Desktop) and Guest (Mobile)
  console.log('1. Loading host session on https://localhost:5173/ ...');
  await hostPage.goto('https://localhost:5173/', { waitUntil: 'networkidle0' });

  await hostPage.waitForFunction(() => Boolean(window.__appStore?.getState().qrUrl), { timeout: 10000 });
  const qrUrl = await hostPage.evaluate(() => window.__appStore.getState().qrUrl);
  console.log('Host generated pairing URL:', qrUrl);

  // Set mobile page to initial 390px viewport
  await mobilePage.setViewport(viewports[2]);
  console.log('\n2. Mobile guest loading URL:', qrUrl);
  await mobilePage.goto(qrUrl, { waitUntil: 'networkidle0' });

  hostPage.on('console', (msg) => console.log('[Host]:', msg.text()));
  mobilePage.on('console', (msg) => console.log('[Mobile]:', msg.text()));

  // Host approves
  console.log('3. Waiting for Host Approve button...');
  await hostPage.waitForFunction(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent && b.textContent.includes('Approve')
    );
    return !!btn;
  }, { timeout: 15000 });

  await hostPage.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent && b.textContent.includes('Approve')
    );
    btn?.click();
  });

  // Wait 5s for WebRTC P2P connection
  console.log('4. Waiting 5s for WebRTC P2P connection...');
  await new Promise((r) => setTimeout(r, 5000));
  const hostConnected = await hostPage.evaluate(() => Boolean(window.__appStore?.getState().isConnected));
  const mobileConnected = await mobilePage.evaluate(() => Boolean(window.__appStore?.getState().isConnected));
  console.log(`✓ WebRTC States: Host connected = ${hostConnected}, Mobile connected = ${mobileConnected}`);

  // 5. Verify Mobile Layout & Elements on Mobile Page
  console.log('\n5. Verifying Mobile UI elements on 390px viewport...');
  const mobileUiCheck = await mobilePage.evaluate(() => {
    const peerCard = document.querySelector('h2'); // PeerStatusCard title
    const sendFilesBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent && b.textContent.includes('Select Files')
    );
    const sendFolderBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent && b.textContent.includes('Select Folder')
    );
    const composer = document.querySelector('textarea');
    const transfersHeader = Array.from(document.querySelectorAll('span')).find((s) =>
      s.textContent && s.textContent.includes('Transfers')
    );

    const docEl = document.documentElement;
    const bodyEl = document.body;
    const hasHorizontalOverflow = docEl.scrollWidth > docEl.clientWidth || bodyEl.scrollWidth > bodyEl.clientWidth;

    return {
      hasPeerCard: Boolean(peerCard),
      peerName: peerCard?.textContent,
      hasSendFiles: Boolean(sendFilesBtn),
      hasSendFolder: Boolean(sendFolderBtn),
      hasComposer: Boolean(composer),
      hasTransfersHeader: Boolean(transfersHeader),
      hasHorizontalOverflow,
      clientWidth: docEl.clientWidth,
      scrollWidth: docEl.scrollWidth,
    };
  });

  console.log('Mobile UI Checks:', mobileUiCheck);
  if (!mobileUiCheck.hasPeerCard) throw new Error('FAIL: Mobile PeerStatusCard missing');
  if (!mobileUiCheck.hasSendFiles) throw new Error('FAIL: Select Files button missing on mobile');
  if (!mobileUiCheck.hasSendFolder) throw new Error('FAIL: Select Folder button missing on mobile');
  if (!mobileUiCheck.hasTransfersHeader) throw new Error('FAIL: Transfers section header missing');
  if (!mobileUiCheck.hasComposer) throw new Error('FAIL: Composer input missing');
  if (mobileUiCheck.hasHorizontalOverflow) throw new Error('FAIL: Horizontal overflow detected');
  console.log('✓ Mobile hierarchy and layout validated successfully!');

  // 6. Test File Transfer over WebRTC and measure card layout
  console.log('\n6. Initiating test transfer to verify compact card rendering and performance...');
  await hostPage.evaluate(async () => {
    const size = 5 * 1024 * 1024; // 5 MB
    const buffer = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      buffer[i] = (i % 251);
    }
    const file = new File([buffer], 'compact-mobile-test.mkv', { type: 'video/x-matroska' });
    await window.__transferEngine.sendFile(file);
  });

  console.log('Waiting for transfer completion...');
  await mobilePage.waitForFunction(() => {
    const entries = window.__timelineStore?.getState().entries || [];
    const t = entries.find((e) => e.type === 'file_transfer' && e.direction === 'received');
    return t && t.state === 'completed';
  }, { timeout: 20000 });

  const cardMetrics = await mobilePage.evaluate(() => {
    const cards = document.querySelectorAll('h4');
    const firstCard = cards[0]?.closest('div[class*="border"]');
    if (!firstCard) return null;
    const rect = firstCard.getBoundingClientRect();
    return {
      width: rect.width,
      height: rect.height,
    };
  });
  console.log('Completed File Card Dimensions:', cardMetrics);
  if (cardMetrics && cardMetrics.height > 100) {
    console.warn(`Warning: Card height ${cardMetrics.height}px is larger than ideal target (~72-90px)`);
  } else {
    console.log(`✓ Card height is compact: ${cardMetrics?.height}px`);
  }

  // 7. Test Mobile Viewport Matrix
  console.log('\n7. Testing Responsive Viewport Matrix...');
  for (const vp of viewports) {
    await mobilePage.setViewport({ width: vp.width, height: vp.height });
    await new Promise((r) => setTimeout(r, 200));

    const overflowCheck = await mobilePage.evaluate(() => {
      const doc = document.documentElement;
      return {
        clientWidth: doc.clientWidth,
        scrollWidth: doc.scrollWidth,
        overflow: doc.scrollWidth > doc.clientWidth,
      };
    });

    if (overflowCheck.overflow) {
      throw new Error(`FAIL: Horizontal overflow on viewport ${vp.name} (${overflowCheck.scrollWidth} > ${overflowCheck.clientWidth})`);
    }
    console.log(`  ✓ ${vp.name} (${vp.width}x${vp.height}): No overflow (scrollWidth: ${overflowCheck.scrollWidth}px)`);
  }

  await browser.close();
  console.log('\n=== ALL MOBILE UI & VIEWPORT TESTS PASSED ===\n');
}

verifyMobileUi().catch((err) => {
  console.error('\n❌ Mobile UI Verification Failed:', err);
  process.exit(1);
});
