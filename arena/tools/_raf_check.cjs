const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:8899';
async function run(browser, cpu, label) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/_perf.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 20000 });
  const client = await ctx.newCDPSession(page);
  await client.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.evaluate('window.__waitReady()');
  // 先跑 2 秒让自适应有机会触发
  const warm = await page.evaluate('window.__benchRAF(2.5)');
  const main = await page.evaluate('window.__benchRAF(4)');
  console.log(`  ${label} warm ` + JSON.stringify(warm));
  console.log(`  ${label} main ` + JSON.stringify(main));
  await ctx.close();
}
(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });
  console.log('=== 1x CPU ==='); await run(browser, 1, '1x');
  console.log('=== 4x CPU ==='); await run(browser, 4, '4x');
  console.log('=== 8x CPU ==='); await run(browser, 8, '8x');
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
