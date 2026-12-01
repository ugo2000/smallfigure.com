// 抓招式帧对比图，目检蒙皮变形质量
const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:8899';

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(BASE + '/_perf.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 20000 });
  await page.evaluate('window.__waitReady()');

  const jobs = [
    ['longying', 'hp', [0, 11, 14]],
    ['longying', 'hk', [0, 13, 17]],
    ['longying', 'sup', [0, 20, 34]]
  ];
  for (const [ch, anim, frames] of jobs) {
    const url = await page.evaluate(([c, a, f]) => window.__sheet(c, a, f), [ch, anim, frames]);
    if (!url) { console.log('MISS', ch, anim); continue; }
    const buf = Buffer.from(url.split(',')[1], 'base64');
    const out = `tools/_sheet_${ch}_${anim}.png`;
    fs.writeFileSync(out, buf);
    console.log('WROTE', out, buf.length);
  }
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
