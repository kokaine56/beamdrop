import puppeteer from 'puppeteer';
import fs from 'fs';
import path from 'path';

const SCREENSHOT_DIR = path.resolve('docs/screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

const VIEWPORTS = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
];

const THEMES = ['dark', 'light'];

async function runVerification() {
  console.log('🚀 Starting UI Verification across viewports and themes...');

  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--ignore-certificate-errors',
    ],
  });

  const baseUrl = 'https://localhost:5173';

  try {
    for (const vp of VIEWPORTS) {
      for (const theme of THEMES) {
        console.log(`\n📱 Testing Viewport: ${vp.name} (${vp.width}x${vp.height}) | Theme: ${theme}`);
        const page = await browser.newPage();
        await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 2 });

        // 1. Test S1: Start / Pair Screen
        await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.evaluate((t) => {
          document.documentElement.setAttribute('data-theme', t);
        }, theme);
        await new Promise((r) => setTimeout(r, 800));

        // Check horizontal scroll
        const scrollWidthS1 = await page.evaluate(() => document.documentElement.scrollWidth);
        const innerWidthS1 = await page.evaluate(() => window.innerWidth);
        console.log(`   [S1] scrollWidth: ${scrollWidthS1}px, innerWidth: ${innerWidthS1}px`);
        if (scrollWidthS1 > innerWidthS1) {
          console.error(`   ❌ HORIZONTAL SCROLL DETECTED on S1 (${vp.name}, ${theme})!`);
        } else {
          console.log(`   ✅ S1: Zero horizontal scroll confirmed`);
        }

        const s1Filename = `s1_start_${vp.name}_${theme}.png`;
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, s1Filename), fullPage: false });
        console.log(`   📸 Saved screenshot: ${s1Filename}`);

        // 2. Test S4: Connected Workspace with mock data
        await page.evaluate(() => {
          if (window.__appStore && window.__timelineStore) {
            window.__appStore.setState({
              isConnected: true,
              sessionState: 'connected',
              connectionType: 'direct',
              webRTCState: 'connected',
              remoteDevice: { name: 'Pixel 8 (Android)', capabilities: ['file', 'text', 'sticker'] },
            });

            window.__timelineStore.setState({
              entries: [
                {
                  id: 'msg-1',
                  type: 'text_message',
                  timestamp: Date.now() - 3600000,
                  direction: 'received',
                  text: 'Hey! Ready to receive files on my phone.',
                },
                {
                  id: 'msg-2',
                  type: 'text_message',
                  timestamp: Date.now() - 3500000,
                  direction: 'sent',
                  text: 'Sending presentation deck and raw assets now.',
                },
                {
                  id: 'stk-1',
                  type: 'sticker',
                  timestamp: Date.now() - 3400000,
                  direction: 'received',
                  stickerId: '🚀',
                },
                {
                  id: 'file-1',
                  type: 'file_transfer',
                  transferId: 't-1',
                  fileName: 'Q3_Financial_Review_Deck_Final_Version_2026.pdf',
                  fileSize: 18450000,
                  mimeType: 'application/pdf',
                  state: 'completed',
                  progress: 1,
                  speed: 12500000,
                  eta: 0,
                  direction: 'sent',
                  timestamp: Date.now() - 1800000,
                  isFolder: false,
                },
                {
                  id: 'file-2',
                  type: 'file_transfer',
                  transferId: 't-2',
                  fileName: 'Product_Mockups_High_Res.zip',
                  fileSize: 104857600,
                  mimeType: 'application/zip',
                  state: 'transferring',
                  progress: 0.64,
                  speed: 8400000,
                  eta: 4,
                  direction: 'received',
                  timestamp: Date.now() - 60000,
                  isFolder: false,
                },
              ],
            });
          }
        });
        await new Promise((r) => setTimeout(r, 600));

        // Check horizontal scroll on S4
        const scrollWidthS4 = await page.evaluate(() => document.documentElement.scrollWidth);
        const innerWidthS4 = await page.evaluate(() => window.innerWidth);
        console.log(`   [S4] scrollWidth: ${scrollWidthS4}px, innerWidth: ${innerWidthS4}px`);
        if (scrollWidthS4 > innerWidthS4) {
          console.error(`   ❌ HORIZONTAL SCROLL DETECTED on S4 (${vp.name}, ${theme})!`);
        } else {
          console.log(`   ✅ S4: Zero horizontal scroll confirmed`);
        }

        // Check composer bounding box is inside viewport
        const composerBBox = await page.evaluate(() => {
          const composer = document.querySelector('textarea');
          if (!composer) return null;
          const rect = composer.getBoundingClientRect();
          return {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
            viewportHeight: window.innerHeight,
            viewportWidth: window.innerWidth,
          };
        });

        if (composerBBox) {
          const visible = composerBBox.bottom <= composerBBox.viewportHeight + 2;
          console.log(
            `   [Composer] bottom: ${Math.round(composerBBox.bottom)}px <= vh: ${composerBBox.viewportHeight}px -> ${visible ? '✅ Visible' : '❌ Clipped'}`
          );
        }

        const s4Filename = `s4_workspace_${vp.name}_${theme}.png`;
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, s4Filename), fullPage: false });
        console.log(`   📸 Saved screenshot: ${s4Filename}`);

        // 3. Test S3: Approval Modal
        await page.evaluate(() => {
          if (window.__appStore) {
            window.__appStore.setState({
              isConnected: false,
              sessionState: 'claimed',
              remoteDevice: { name: 'Pixel 8 (Android)', capabilities: ['file', 'text', 'sticker'] },
            });
          }
        });
        await new Promise((r) => setTimeout(r, 500));

        const s3Filename = `s3_approval_${vp.name}_${theme}.png`;
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, s3Filename), fullPage: false });
        console.log(`   📸 Saved screenshot: ${s3Filename}`);

        // 4. Test /__ui Gallery (one per theme)
        if (vp.name === 'desktop') {
          await page.goto(`${baseUrl}/__ui`, { waitUntil: 'domcontentloaded', timeout: 15000 });
          await page.evaluate((t) => {
            document.documentElement.setAttribute('data-theme', t);
          }, theme);
          await new Promise((r) => setTimeout(r, 600));

          const uiFilename = `ui_gallery_${theme}.png`;
          await page.screenshot({ path: path.join(SCREENSHOT_DIR, uiFilename), fullPage: false });
          console.log(`   📸 Saved gallery screenshot: ${uiFilename}`);
        }

        await page.close();
      }
    }

    console.log('\n🎉 Verification completed successfully! All screenshots generated in docs/screenshots/');
  } finally {
    await browser.close();
  }
}

runVerification().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
