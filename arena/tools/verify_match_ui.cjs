// 快速匹配 / AI 陪练 / 招式帧动画 验收
// 用法：NODE_PATH=... node tools/verify_match_ui.cjs <base>
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e ? ' :: ' + String(e).slice(0, 200) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const out = 'D:/WB/smallfigure.com/arena/outputs/';
  const stamp = Date.now();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const A = await ctx.newPage();
  const errs = [];
  A.on('pageerror', e => errs.push(String(e)));
  let botResp = null;
  A.on('response', async r => {
    if (r.url().includes('/api/match/bot')) {
      try { botResp = await r.json(); } catch (e) {}
    }
  });
  try {
    await A.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await A.waitForSelector('#authView.active', { timeout: 20000 });
    await A.click('.tab[data-tab="register"]');
    await A.fill('#regEmail', `mm_${stamp}@test.com`);
    await A.fill('#regPass', 'testpass123');
    await A.click('#registerForm button[type="submit"]');
    await A.waitForSelector('#lobbyView.active', { timeout: 25000 });
    ok('注册进入大厅', true);
    await A.waitForFunction(() => [...document.querySelectorAll('.char-portrait img')].every(i => i.complete && i.naturalWidth > 0), { timeout: 25000 });
    ok('大厅提供独立的 AI 陪练入口', await A.locator('#btnAI').count() === 1);

    // ---- 快速匹配 + 倒计时 ----
    await A.click('#charGrid .char-card:nth-child(1)');
    await A.click('#btnQuick');
    await A.waitForSelector('#matchView.active', { timeout: 10000 });
    ok('进入匹配界面', true);
    const ringVisible = await A.locator('#matchRing').isVisible();
    ok('倒计时环可见', ringVisible);
    const n1 = parseInt(await A.locator('#matchCount').innerText(), 10);
    ok('倒计时显示秒数', n1 > 30 && n1 <= 45, 'first=' + n1);
    await sleep(2600);
    const n2 = parseInt(await A.locator('#matchCount').innerText(), 10);
    ok('倒计时在递减', n2 < n1, `${n1} -> ${n2}`);
    await A.screenshot({ path: out + 'arena_match_countdown.png' });

    // ---- 排队超时也不许自动塞 AI 进来 ----
    await sleep(17500);
    const stillWaiting = await A.locator('#matchView.active').count();
    ok('排队超过16秒仍不会被自动配对给 AI', stillWaiting === 1 && !botResp,
      `matchView=${stillWaiting} botResp=${JSON.stringify(botResp)}`);

    // ---- 玩家主动选择 AI 陪练 ----
    await A.click('#btnPracticeM');
    await A.waitForSelector('#gameView.active', { timeout: 40000 });
    ok('主动选择 AI 陪练可进入对战', true);
    ok('服务端返回 bot 标记', !!(botResp && botResp.bot === true), JSON.stringify(botResp).slice(0, 160));
    await sleep(2600); // 过场

    // ---- 后退实测：按住背离对手的方向必须真的位移 ----
    const backInfo = await A.evaluate(() => {
      const a = window.__arena, s = a.getSnap();
      if (!s) return null;
      const me = s.p[a.getSide()];
      return { x: me.x, facing: me.facing };
    });
    const backKey = backInfo && backInfo.facing === 1 ? 'KeyA' : 'KeyD';
    await A.keyboard.down(backKey);
    await sleep(700);
    await A.keyboard.up(backKey);
    await sleep(120);
    const afterX = await A.evaluate(() => { const a = window.__arena, s = a.getSnap(); return s ? s.p[a.getSide()].x : null; });
    ok('按住后方向角色真的在后退', !!backInfo && afterX !== null &&
      (backInfo.facing === 1 ? afterX < backInfo.x - 15 : afterX > backInfo.x + 15),
      `x ${backInfo && backInfo.x} -> ${afterX} (key=${backKey})`);

    // ---- 招式帧图：帧与帧必须不同 ----
    const frames = await A.evaluate(() => {
      const r = window.__renderer || null;
      const rigs = r && r.rigs;
      if (!rigs) return { err: 'no rigs' };
      const ids = Object.keys(rigs);
      const rig = rigs[ids[0]];
      const diff = (a, b) => {
        const ca = rig.frame(a[0], a[1]), cb = rig.frame(b[0], b[1]);
        if (ca.width !== cb.width || ca.height !== cb.height) return 1;
        const g1 = ca.getContext('2d').getImageData(0, 0, ca.width, ca.height).data;
        const g2 = cb.getContext('2d').getImageData(0, 0, cb.width, cb.height).data;
        let d = 0;
        for (let i = 0; i < g1.length; i += 16) if (g1[i] !== g2[i]) d++;
        return d / (g1.length / 16);
      };
      const t0 = performance.now();
      rig.frame('idle', 0); rig.frame('idle', 0);
      const bake = performance.now() - t0;
      return {
        chars: ids,
        hp: diff(['hp', 0], ['hp', 11]),
        hk: diff(['hk', 0], ['hk', 13]),
        sp: diff(['sp', 0], ['sp', 20]),
        walk: diff(['walk', 0], ['walk', 18]),
        bakeMs: bake
      };
    });
    ok('角色骨骼全部绑定', frames.chars && frames.chars.length >= 6, JSON.stringify(frames.chars));
    ok('重拳有独立帧序列', frames.hp > 0.02, 'diff=' + frames.hp);
    ok('重脚有独立帧序列', frames.hk > 0.02, 'diff=' + frames.hk);
    ok('必杀有独立帧序列', frames.sp > 0.02, 'diff=' + frames.sp);
    ok('走动作有循环帧', frames.walk > 0.02, 'diff=' + frames.walk);

    // ---- 实测对帧动画：连续出拳截图 ----
    const shots = [];
    for (let i = 0; i < 3; i++) {
      await A.keyboard.press('KeyJ');
      await sleep(90);
      shots.push(out + `arena_frame_${i}.png`);
      await A.locator('#gameWrap').screenshot({ path: shots[i] });
      await sleep(420);
    }
    await A.keyboard.press('KeyI');
    await sleep(130);
    await A.screenshot({ path: out + 'arena_battle_v3.png' });

    // 血量应因 AI 反击或自己命中而变化（说明对局真的在跑）
    const hp = await A.evaluate(() => {
      const s = window.__snap || null;
      return s ? s.p.map(p => p.hp) : null;
    });
    ok('对局实时推进（有快照）', !!hp, JSON.stringify(hp));
    ok('无 JS 异常', errs.length === 0, errs.slice(0, 2).join(' | '));
    console.log('FRAMES', JSON.stringify(frames));
  } catch (e) {
    ok('执行过程未抛出异常', false, String(e).slice(0, 240));
    try { await A.screenshot({ path: out + 'arena_fail.png' }); } catch (e2) {}
  }
  const pass = results.filter(r => r.pass).length;
  console.log(`\n${pass}/${results.length} PASS`);
  await browser.close();
  process.exit(pass === results.length ? 0 : 1);
})();
