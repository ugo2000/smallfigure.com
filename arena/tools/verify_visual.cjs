// 视觉与交互验收：立绘加载 / 朝向 / 退出入口 / 界面截图
// 用法：NODE_PATH=... node tools/verify_visual.cjs <base>
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e ? ' :: ' + String(e).slice(0, 180) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function register(page, email, pw) {
  for (let i = 0; i < 3; i++) {
    try {
      await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('#authView.active', { timeout: 15000 });
      await page.click('.tab[data-tab="register"]');
      await page.fill('#regEmail', email);
      await page.fill('#regPass', pw);
      await page.click('#registerForm button[type="submit"]');
      await page.waitForSelector('#lobbyView.active', { timeout: 20000 });
      return;
    } catch (e) { if (i === 2) throw e; await sleep(1200); }
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const stamp = Date.now();
  const mailA = `vis_a_${stamp}@test.com`, mailB = `vis_b_${stamp}@test.com`;
  const pw = 'testpass123';
  const out = 'D:/WB/smallfigure.com/arena/outputs/';
  try {
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
    const A = await ctxA.newPage(), B = await ctxB.newPage();
    const errs = [];
    A.on('pageerror', e => errs.push('A:' + String(e)));
    B.on('pageerror', e => errs.push('B:' + String(e)));

    await register(A, mailA, pw);
    ok('玩家A 注册进入大厅', true);
    await A.waitForSelector('.char-portrait img', { timeout: 10000 });
    await A.waitForFunction(() => [...document.querySelectorAll('.char-portrait img')].every(i => i.complete && i.naturalWidth > 0), { timeout: 20000 });
    const imgs = await A.locator('.char-portrait img').count();
    ok('6 张主站立绘缩略图全部加载', imgs === 6, 'count=' + imgs);
    const credit = await A.locator('.portrait-credit').innerText();
    ok('标注立绘来源 smallfigure.com', /smallfigure\.com/.test(credit), credit);
    await sleep(2800); // 让注册成功提示气泡消失，出干净交付图
    await A.screenshot({ path: out + 'arena_lobby_v2.png', fullPage: false });

    await register(B, mailB, pw);
    ok('玩家B 注册进入大厅', true);

    await A.locator('.char-card').nth(2).click(); // 白鹤
    await B.locator('.char-card').nth(1).click(); // 铁砂
    await A.click('#btnCreate');
    await A.waitForSelector('#matchCode:not(.hidden)', { timeout: 15000 });
    const code = (await A.locator('#matchCode').innerText()).trim().split('\n')[0].trim();
    await B.fill('#roomCode', code);
    await B.click('#btnJoin');
    await A.waitForSelector('#gameView.active', { timeout: 25000 });
    await B.waitForSelector('#gameView.active', { timeout: 25000 });
    ok('双方进入对战画面', true);

    await sleep(3000);
    // 朝向断言：左侧玩家朝右(+1)，右侧玩家朝左(-1)
    const snap = await A.evaluate(() => window.__arena.getSnap());
    ok('对战快照存在', !!snap);
    if (snap) ok('左侧角色面向右 / 右侧角色面向左', snap.p[0].facing === 1 && snap.p[1].facing === -1,
      `p0=${snap.p[0].facing} p1=${snap.p[1].facing}`);

    await A.screenshot({ path: out + 'arena_battle_v2.png', fullPage: false });
    await A.locator('#game').screenshot({ path: out + 'arena_canvas_v2.png' });

    // 退出入口
    const exitVisible = await A.locator('#btnExitMatch').isVisible();
    ok('对战画面有退出按钮', exitVisible);
    await A.click('#btnExitMatch');
    await A.waitForSelector('#exitModal:not(.hidden)', { timeout: 5000 });
    ok('点击退出弹出确认框', true);
    await A.click('#btnStay');
    await A.waitForFunction(() => document.querySelector('#exitModal').classList.contains('hidden'), { timeout: 5000 });
    ok('取消后继续对战', await A.locator('#gameView.active').count() === 1);

    // 键盘仍可操作（确认框关闭后输入未卡死）
    await A.keyboard.down('d'); await sleep(700); await A.keyboard.up('d');
    const snap2 = await A.evaluate(() => window.__arena.getSnap());
    ok('取消退出后对局仍在推进', !!snap2 && snap2.f !== snap.f, `f ${snap && snap.f} -> ${snap2 && snap2.f}`);

    await A.click('#btnExitMatch');
    await A.click('#btnConfirmExit');
    await A.waitForSelector('#lobbyView.active', { timeout: 10000 });
    ok('确认退出返回大厅', true);
    ok('退出后无「对手断线」误报', !(await A.locator('#battleOverlay:not(.hidden)').count()), '');

    ok('无 JS 运行时异常', errs.length === 0, errs.join(' | '));
  } catch (e) {
    ok('流程异常', false, String(e).slice(0, 400));
  } finally {
    await browser.close();
    const pass = results.filter(r => r.pass).length;
    console.log(`\n===== ${pass}/${results.length} PASS =====`);
    process.exit(pass === results.length ? 0 : 1);
  }
})();
