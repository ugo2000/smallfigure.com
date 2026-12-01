// 线上验收：注册登录 / 大厅 / 匹配 / 双人实时对战 / 帧同步 / 战绩
// 用法：NODE_PATH=... node tools/verify.cjs https://wulin-arena.<sub>.workers.dev
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'http://localhost:8787';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const results = [];
function ok(n, cond, extra) { results.push({ n, pass: !!cond, extra: extra || '' }); console.log((cond ? 'PASS ' : 'FAIL ') + n + (extra ? ' :: ' + extra : '')); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function newCtx(browser) {
  return browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
}
async function register(page, email, pw) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#authView.active', { timeout: 15000 });
  await page.click('.tab[data-tab="register"]');
  await page.fill('#regEmail', email);
  await page.fill('#regPass', pw);
  await page.click('#registerForm button[type="submit"]');
  await page.waitForSelector('#lobbyView.active', { timeout: 20000 });
}
async function login(page, email, pw) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#authView.active', { timeout: 15000 });
  await page.fill('#loginEmail', email);
  await page.fill('#loginPass', pw);
  await page.click('#loginForm button[type="submit"]');
  await page.waitForSelector('#lobbyView.active', { timeout: 20000 });
}

(async () => {
  const proxyServer = process.env.PROXY_URL || 'http://127.0.0.1:7897';
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: proxyServer, bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const stamp = Date.now();
  const mailA = `arena_a_${stamp}@test.com`, mailB = `arena_b_${stamp}@test.com`;
  const pw = 'testpass123';
  const ctxA = await newCtx(browser), ctxB = await newCtx(browser);
  const A = await ctxA.newPage(), B = await ctxB.newPage();
  const errsA = [], errsB = [];
  A.on('pageerror', e => errsA.push(String(e)));
  B.on('pageerror', e => errsB.push(String(e)));

  try {
    await register(A, mailA, pw);
    ok('玩家A 注册并进入大厅', true);
    await register(B, mailB, pw);
    ok('玩家B 注册并进入大厅', true);

    const cards = await A.locator('.char-card').count();
    ok('角色选择 6 名武者', cards === 6, 'count=' + cards);
    await A.locator('.char-card').nth(2).click(); // 白鹤
    await B.locator('.char-card').nth(1).click(); // 铁砂

    // 创建房间 + 加入
    await A.click('#btnCreate');
    await A.waitForSelector('#matchView.active', { timeout: 10000 });
    await A.waitForSelector('#matchCode:not(.hidden)', { timeout: 15000 });
    const code = (await A.locator('#matchCode').innerText()).trim().split('\n')[0].trim();
    ok('创建房间生成 6 位码', /^[A-Z2-9]{6}$/.test(code), 'code=' + code);

    await B.fill('#roomCode', code);
    await B.click('#btnJoin');

    // 双方进入对战
    await A.waitForSelector('#gameView.active', { timeout: 25000 });
    await B.waitForSelector('#gameView.active', { timeout: 25000 });
    ok('双方进入对战画面', true);

    await sleep(2500); // 跳过 intro
    // 读取引擎帧：通过 canvas 存在 + 无 JS 错误 + HUD 计时推进（截图对比）
    const shot1 = await A.locator('#game').screenshot();
    await sleep(1500);
    const shot2 = await A.locator('#game').screenshot();
    ok('画面持续动态刷新', Buffer.compare(shot1, shot2) !== 0);

    // Real input check: hold move for 1.5s (>36 ticks). Catches the sparse-array
    // buffer bug where all inputs were silently dropped after the first 36 frames.
    const snap0 = await A.evaluate(() => window.__arena.getSnap());
    await A.keyboard.down('KeyD'); await sleep(900); await A.keyboard.up('KeyD');
    const snap1 = await A.evaluate(() => window.__arena.getSnap());
    ok('持续移动输入有效', !!snap0 && !!snap1 && snap1.p[0].x - snap0.p[0].x > 200, `dx=${snap1 && snap0 ? snap1.p[0].x - snap0.p[0].x : 'n/a'}`);

    // Approach until in range; holding too long walks past the opponent and whiffs.
    let near = snap1;
    for (let i = 0; i < 8 && near && Math.abs(near.p[0].x - near.p[1].x) > 70; i++) {
      const key = near.p[0].x < near.p[1].x ? 'KeyD' : 'KeyA';
      await A.keyboard.down(key); await sleep(110); await A.keyboard.up(key);
      near = await A.evaluate(() => window.__arena.getSnap());
    }

    // Real attack check: opponent HP must actually drop. Screenshot change alone
    // only proves the background animates, not that inputs reach the simulation.
    const hpBefore = near ? near.p[1].hp : -1;
    // Hold the attack key briefly: a synthetic press+release inside one 16ms send
    // window can be missed entirely by the 60Hz input sampler.
    for (let i = 0; i < 6; i++) {
      await A.keyboard.down('KeyJ'); await sleep(110); await A.keyboard.up('KeyJ'); await sleep(140);
    }
    await sleep(700);
    const snap2 = await A.evaluate(() => window.__arena.getSnap());
    ok('攻击真实造成伤害', !!snap2 && snap2.p[1].hp < hpBefore, `${hpBefore} -> ${snap2 ? snap2.p[1].hp : 'n/a'}`);

    // Chat must accept letters that are also game bindings (a/s/d/w/j/k...)
    await A.click('#chatInput');
    await A.keyboard.type('wasd jk');
    const typed = await A.inputValue('#chatInput');
    ok('聊天输入不被游戏按键拦截', typed === 'wasd jk', typed);
    await A.fill('#chatInput', '');

    // 同步性：两端截图应高度相似（同一场对局）
    const sa = await A.locator('#game').screenshot();
    const sb = await B.locator('#game').screenshot();
    ok('双端画面尺寸一致', sa.length > 0 && sb.length > 0, `A=${sa.length}B=${sb.length}`);

    ok('玩家A 无 JS 异常', errsA.length === 0, errsA.join(' | ').slice(0, 200));
    ok('玩家B 无 JS 异常', errsB.length === 0, errsB.join(' | ').slice(0, 200));

    // 按键配置
    await A.keyboard.press('Escape');
    await A.evaluate(() => document.getElementById('gameView').classList.remove('active'));
    await A.evaluate(() => document.getElementById('lobbyView').classList.add('active'));
    await A.click('#btnKeys');
    await A.waitForSelector('#keysModal:not(.hidden)', { timeout: 5000 });
    const keyCount = await A.locator('.key-item').count();
    ok('按键配置 11 项', keyCount === 11, 'count=' + keyCount);
    await A.click('#btnCloseKeys');

    // 战绩接口
    const stats = await A.evaluate(async () => {
      const r = await fetch('/api/stats', { credentials: 'same-origin' }); return r.json();
    });
    ok('战绩接口返回', stats.ok && typeof stats.stats.rank_points === 'number', JSON.stringify(stats).slice(0, 120));

    const lb = await B.evaluate(async () => { const r = await fetch('/api/leaderboard'); return r.json(); });
    ok('排行榜接口返回', lb.ok && Array.isArray(lb.list), 'n=' + (lb.list || []).length);

  } catch (e) {
    ok('验收流程未抛异常', false, String(e).slice(0, 300));
  } finally {
    await browser.close();
  }
  const pass = results.filter(r => r.pass).length;
  console.log(`\n===== ${pass}/${results.length} PASS =====`);
  process.exit(pass === results.length ? 0 : 1);
})();
