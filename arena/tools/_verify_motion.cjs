// 线上验收：画面是否真的在动 + 画布比例 + 渲染异常
// 用法：NODE_PATH=... node tools/_verify_motion.cjs [base]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e ? ' :: ' + String(e).slice(0, 220) : '')); };

// 采样画布签名：均匀取点做哈希，能低成本判断两帧是否不同
const SIG = () => {
  const c = document.getElementById('game');
  const g = c.getContext('2d');
  try {
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let h = 2166136261;
    let opaque = 0;
    for (let i = 0; i < d.length; i += 4 * 53) {
      const a = d[i + 3];
      if (a > 8) opaque++;
      h ^= (d[i] + d[i + 1] * 3 + d[i + 2] * 7 + a * 11);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return { hash: h >>> 0, opaque, w: c.width, h: c.height };
  } catch (e) { return { err: String(e.message) }; }
};

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message)));

  const email = `mv_${Date.now()}@test.com`;
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#authView.active', { timeout: 20000 });
  await page.click('.tab[data-tab="register"]');
  await page.fill('#regEmail', email);
  await page.fill('#regPass', 'testpass123');
  await page.click('#registerForm button[type="submit"]');
  await page.waitForSelector('#lobbyView.active', { timeout: 25000 });

  // 进人机对战
  await page.click('#btnAI');
  await page.waitForSelector('#gameView.active', { timeout: 30000 });
  await sleep(1500);   // 等开场动画 + 立绘解码

  // 帧计数是否在涨
  const fc0 = await page.evaluate('window.__frameCount || 0');
  await sleep(1000);
  const fc1 = await page.evaluate('window.__frameCount || 0');
  ok('渲染循环持续运行', fc1 - fc0 > 20, `frameCount ${fc0} -> ${fc1}`);

  // 画布比例
  const canvasInfo = await page.evaluate(() => {
    const c = document.getElementById('game');
    const r = c.getBoundingClientRect();
    return { w: c.width, h: c.height, cssW: Math.round(r.width), cssH: Math.round(r.height), ratio: +(r.width / r.height).toFixed(3), q: window.__renderer && window.__renderer.quality };
  });
  ok('画布宽高比正确(1.852±0.01)', Math.abs(canvasInfo.ratio - 1000 / 540) < 0.01, JSON.stringify(canvasInfo));
  ok('画布内部宽高比正确', Math.abs(canvasInfo.w / canvasInfo.h - 1000 / 540) < 0.02, canvasInfo.w + 'x' + canvasInfo.h);

  // 连续采样，看画面是否在变化
  const sigs = [];
  for (let i = 0; i < 14; i++) {
    sigs.push(await page.evaluate(SIG));
    await sleep(120);
  }
  const bad = sigs.filter(s => s.err);
  ok('画布可读（未被跨域污染）', bad.length === 0, bad[0] && bad[0].err);
  const hashes = sigs.filter(s => !s.err).map(s => s.hash);
  const distinct = new Set(hashes).size;
  let changes = 0;
  for (let i = 1; i < hashes.length; i++) if (hashes[i] !== hashes[i - 1]) changes++;
  ok('画面在持续变化（不是静止画面）', changes >= 8, `变化 ${changes}/13 次，不同帧 ${distinct}/${hashes.length}`);
  ok('画布有实际内容（非全透明）', sigs.every(s => !s.err && s.opaque > 200), JSON.stringify(sigs.map(s => s.opaque).slice(0, 5)));

  // 打一拳，确认招式切换时画面仍继续变化
  await page.keyboard.down('KeyK');
  await sleep(90);
  await page.keyboard.up('KeyK');
  const afterAtk = [];
  for (let i = 0; i < 8; i++) { afterAtk.push(await page.evaluate(SIG)); await sleep(90); }
  const atkHashes = afterAtk.filter(s => !s.err).map(s => s.hash);
  const atkChanges = atkHashes.filter((h, i) => i > 0 && h !== atkHashes[i - 1]).length;
  ok('出招期间画面继续变化', atkChanges >= 4, `变化 ${atkChanges}/7`);

  const renderErr = await page.evaluate('window.__renderErr || 0');
  ok('渲染未产生异常', renderErr === 0, 'renderErr=' + renderErr);
  ok('页面无未捕获异常', errors.length === 0, errors[0]);

  const q = await page.evaluate('window.__renderer && window.__renderer.quality');
  console.log('  quality =', q, ' canvas =', canvasInfo.w + 'x' + canvasInfo.h, ' css =', canvasInfo.cssW + 'x' + canvasInfo.cssH);

  await page.screenshot({ path: 'tools/_motion_shot.png' });
  await browser.close();

  const pass = results.filter(r => r.pass).length;
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
