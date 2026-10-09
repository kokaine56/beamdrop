import puppeteer from 'puppeteer';

async function verifyDesktopMatrix() {
  console.log('=== BeamDrop Desktop Viewport Matrix Verification ===\n');

  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--ignore-certificate-errors',
    ],
  });

  const page = await browser.newPage();
  const desktopWidths = [1024, 1280, 1366, 1440, 1600, 1920];

  await page.goto('https://localhost:5173/', { waitUntil: 'domcontentloaded' });

  // Simulate connected workspace state
  await page.evaluate(() => {
    if (window.__appStore && window.__timelineStore) {
      window.__appStore.setState({
        isConnected: true,
        sessionState: 'connected',
        connectionType: 'direct',
        webRTCState: 'connected',
        remoteDevice: { name: 'Windows PC (Desktop)', capabilities: ['file', 'text'] },
      });
      window.__timelineStore.setState({
        entries: [
          {
            id: 't-1',
            type: 'file_transfer',
            transferId: 'tr-1',
            direction: 'received',
            fileName: '13800.mkv',
            fileSize: 2254857830, // 2.1 GB
            mimeType: 'video/x-matroska',
            progress: 0.67,
            speed: 19713228, // 18.8 MB/s
            eta: 38,
            state: 'transferring',
            timestamp: Date.now(),
          },
          {
            id: 't-2',
            type: 'file_transfer',
            transferId: 'tr-2',
            direction: 'received',
            fileName: '10248.mkv',
            fileSize: 1288490188, // 1.2 GB
            mimeType: 'video/x-matroska',
            progress: 1.0,
            speed: 0,
            eta: 0,
            state: 'completed',
            timestamp: Date.now() - 60000,
          },
        ],
      });
    }
  });

  await new Promise((r) => setTimeout(r, 600));

  let allPassed = true;

  for (const width of desktopWidths) {
    await page.setViewport({ width, height: 900 });
    await new Promise((r) => setTimeout(r, 200));

    const metrics = await page.evaluate(() => {
      const scrollWidth = document.documentElement.scrollWidth;
      const innerWidth = window.innerWidth;
      const workspace = document.querySelector('.max-w-\\[720px\\]');
      const workspaceWidth = workspace ? workspace.getBoundingClientRect().width : null;
      return {
        scrollWidth,
        innerWidth,
        workspaceWidth,
        hasOverflow: scrollWidth > innerWidth,
      };
    });

    console.log(`Testing Desktop ${width}px:`);
    console.log(`  innerWidth: ${metrics.innerWidth}px, scrollWidth: ${metrics.scrollWidth}px`);
    console.log(`  workspace width: ${metrics.workspaceWidth}px (clamped to max-w-720px)`);

    if (metrics.hasOverflow) {
      console.error(`  ❌ Overflow detected at ${width}px!`);
      allPassed = false;
    } else if (metrics.workspaceWidth > 760) {
      console.error(`  ❌ Content stretched excessively (${metrics.workspaceWidth}px) at ${width}px!`);
      allPassed = false;
    } else {
      console.log(`  ✓ Perfectly bounded & zero overflow!`);
    }
  }

  await browser.close();

  if (allPassed) {
    console.log('\n=== ALL DESKTOP VIEWPORT TESTS PASSED ===');
    process.exit(0);
  } else {
    console.error('\n=== SOME DESKTOP TESTS FAILED ===');
    process.exit(1);
  }
}

verifyDesktopMatrix().catch((err) => {
  console.error(err);
  process.exit(1);
});
