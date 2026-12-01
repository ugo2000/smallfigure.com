// 场景复现：A 先排队等待 N 秒后，B 再点快速匹配，检查能否配上
// 用法：node tools/diag_quick_late.cjs [baseUrl] [waitSeconds]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const WAIT = parseInt(process.argv[3] || '35', 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function mk(browser, tag) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log(tag, 'PAGE ERR', String(e).slice(0, 140)));
  p.on('response', async r => {
    if (!r.url().includes('/api/match/')) return;
    let b = '';
    try { b = (await r.text()).slice(0, 140); } catch (e) { b = '(unreadable)'; }
    console.log(tag, '<<', r.url().split('/api/match/')[1], r.status(), b);
  });
  const stamp = Date.now() + Math.floor(Math.random() * 999);
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForSelector('#authView.active', { timeout: 20000 });
  await p.click('.tab[data-tab="register"]');
  await p.fill('#regEmail', `L${tag}_${stamp}@test.com`);
  await p.fill('#regPass', 'testpass123');
  await p.click('#registerForm button[type="submit"]');
  await p.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await p.click('#charGrid .char-card:nth-child(1)');
  return p;
}
const view = p => p.evaluate(() => document.querySelector('.view.active')?.id);

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897' },
    args: ['--disable-quic']
  });
  const A = await mk(browser, 'A');
  const B = await mk(browser, 'B');
  await A.click('#btnQuick');
  console.log(`A queued, idling ${WAIT}s ...`);
  await sleep(WAIT * 1000);
  console.log('A view before B:', await view(A));
  await B.click('#btnQuick');
  for (let i = 0; i < 10; i++) {
    await sleep(1200);
    const va = await view(A), vb = await view(B);
    console.log(`t+${((i + 1) * 1.2).toFixed(1)}s A=${va} B=${vb}`);
    if (va === 'gameView' && vb === 'gameView') { console.log('RESULT: MATCHED'); break; }
  }
  const va = await view(A), vb = await view(B);
  if (!(va === 'gameView' && vb === 'gameView')) console.log('RESULT: FAILED TO MATCH');
  await browser.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
