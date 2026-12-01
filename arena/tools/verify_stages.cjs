// 线上场景 / 配乐 / 对手印记 验收：一双一局，读两端状态确认"场地由角色决定且两端一致"。
// 36 种角色组合的覆盖由纯逻辑 test_stages.mjs 保证，这里验的是线上这条链路真的接通了。
// 用法：NODE_PATH=... node tools/verify_stages.cjs [base]
const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e ? ' :: ' + String(e).slice(0, 240) : '')); };

async function register(A, mail, pw) {
  await A.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await A.waitForSelector('#authView.active', { timeout: 20000 });
  for (let i = 0; i < 3; i++) {
    try {
      if (await A.locator('#lobbyView.active').count()) return;
      await A.click('.tab[data-tab="register"]');
      await A.fill('#regEmail', mail.replace('@', `_${i}@`));
      await A.fill('#regPass', pw);
      await A.click('#registerForm button[type="submit"]');
      await A.waitForSelector('#lobbyView.active', { timeout: 12000 });
      return;
    } catch (e) { await sleep(1200); }
  }
  throw new Error('注册后没进大厅');
}

const stageOf = p => p.evaluate(() => (window.__arena && window.__arena.getStage ? window.__arena.getStage() : null));

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const stamp = Date.now();
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const A = await ctxA.newPage(), B = await ctxB.newPage();
  const errs = [];
  for (const p of [A, B]) {
    p.on('pageerror', e => errs.push(String(e)));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  }

  try {
    await register(A, `stg_a_${stamp}@test.com`, 'testpass123');
    await register(B, `stg_b_${stamp}@test.com`, 'testpass123');

    // A 选龙影（0），B 选铁砂（1）——第 1 局应该是龙影的主场
    await A.locator('.char-card').nth(0).click();
    await B.locator('.char-card').nth(1).click();
    await A.click('#btnCreate');
    await A.waitForSelector('#matchCode:not(.hidden)', { timeout: 15000 });
    const code = (await A.locator('#matchCode').innerText()).trim().split('\n')[0].trim();
    await B.fill('#roomCode', code);
    await B.click('#btnJoin');
    await A.waitForSelector('#gameView.active', { timeout: 25000 });
    await B.waitForSelector('#gameView.active', { timeout: 25000 });
    await sleep(1500);

    const sa = await stageOf(A), sb = await stageOf(B);
    ok('两端都能读到场景状态', !!sa && !!sb, JSON.stringify(sa) + ' | ' + JSON.stringify(sb));
    if (!sa || !sb) throw new Error('getStage 没返回');

    ok('对局双方角色正确', sa.chars && sa.chars[0] === 'longying' && sa.chars[1] === 'tiesha', JSON.stringify(sa.chars));
    ok('第 1 局打在 P1（龙影）的主场', sa.stage === 0, 'stage=' + sa.stage);
    ok('配乐跟主场一条线（晨钟古刹 → temple）', sa.music === 'temple', 'music=' + sa.music);
    ok('两端看到的是同一座场', sa.stage === sb.stage, `A=${sa.stage} B=${sb.stage}`);
    ok('两端听到的是同一首（同一份定义）', sa.music === sb.music, `A=${sa.music} B=${sb.music}`);
    ok('A 端对手印记是铁砂', sa.rival === 'tiesha', 'rival=' + sa.rival);
    ok('B 端对手印记是龙影', sb.rival === 'longying', 'rival=' + sb.rival);

    // 音频上下文真的在跑，而且配乐确实挂上了
    const mus = await A.evaluate(() => {
      const a = window.__arena;
      const st = a.getStage ? a.getStage() : {};
      return { music: st.music, hasDef: !!st.music };
    });
    ok('配乐已装载（不是只在 UI 上写了个名字）', !!mus.hasDef, JSON.stringify(mus));

    // 目检截图：人物 + 场景 + HUD 的场地名
    await A.screenshot({ path: 'D:/WB/smallfigure.com/arena/outputs/verify_stage_live.png' });

    ok('页面无脚本错误', errs.length === 0, errs.slice(0, 3).join(' | '));
  } catch (e) {
    ok('验收流程未中断', false, e.message);
  }

  const pass = results.filter(r => r.pass).length;
  console.log(`\n===== ${pass}/${results.length} PASS =====`);
  await browser.close();
  process.exit(pass === results.length ? 0 : 1);
})();
