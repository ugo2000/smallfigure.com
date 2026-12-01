// 线上音频链路检查：AudioContext 是否真的 running、BGM 调度是否在跑、
// 播放各类音效会不会抛异常。代码跑通不等于有声，这一步专门确认"真的会响"。
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log('PASS ' + m + (x !== undefined ? ' :: ' + x : '')); } else { fail++; console.log('FAIL ' + m + (x !== undefined ? ' :: ' + x : '')); } };

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e).slice(0, 160)));

  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.click('.tab[data-tab="register"]');
  await page.fill('#regEmail', `au_${Date.now()}@test.com`);
  await page.fill('#regPass', 'testpass123');
  await page.click('#registerForm button[type="submit"]');
  await page.waitForSelector('#lobbyView.active', { timeout: 25000 });

  const st = await page.evaluate(() => {
    const a = window.__audio;
    return {
      exists: !!a, built: !!(a && a.built),
      state: a && a.ctx ? a.ctx.state : null,
      master: a && a.master ? a.master.gain.value : null,
      hasReverb: !!(a && a.reverb && a.reverb.buffer),
      synth: !!(a && a.play)
    };
  });
  ok(st.exists && st.built, 'AudioEngine 已初始化', JSON.stringify(st));
  ok(st.state === 'running', 'AudioContext 处于 running（不是挂起）', st.state);
  ok(st.hasReverb, '卷积混响脉冲响应已生成');

  // 逐个音效试放，捕获异常
  const played = await page.evaluate(() => {
    const a = window.__audio;
    const names = ['hit', 'hitHeavy', 'block', 'swing', 'special', 'superFlash', 'superHit',
      'ko', 'fight', 'roundEnd', 'jump', 'land', 'blink', 'armor', 'projectile', 'ui', 'count'];
    const bad = [];
    for (const n of names) {
      try { a.play(n, { pan: 0.3, pitch: 1.02 }); } catch (e) { bad.push(n + ':' + e.message); }
    }
    return bad;
  });
  ok(played.length === 0, '全部 17 类音效播放无异常', played.join(',') || 'clean');

  // 进 AI 练习，确认 BGM 调度启动
  await page.waitForFunction(() => [...document.querySelectorAll('.char-portrait img')].every(i => i.complete && i.naturalWidth > 0), { timeout: 25000 });
  await page.click('#btnAI');
  await page.waitForSelector('#gameView.active', { timeout: 45000 });
  await page.waitForTimeout(2500);

  const bgm = await page.evaluate(() => {
    const a = window.__audio;
    return {
      timer: !!a.bgmTimer, step: a.stepIdx, musicDef: a.musicDef ? a.musicDef.bpm : null,
      crowd: !!a.crowdSrc, intensity: a.intensity, state: a.ctx.state
    };
  });
  ok(bgm.timer, 'BGM 调度器在运行');
  ok(bgm.step > 8, 'BGM 已推进多个十六分音符', 'step=' + bgm.step);
  ok(!!bgm.musicDef, 'BGM 已加载舞台曲目', 'bpm=' + bgm.musicDef);
  ok(bgm.crowd, '观众环境声已启动');

  const drawn = await page.evaluate(() => {
    const r = window.__renderer;
    return { ports: Object.keys(r.ports || {}).length, sparks: (r.sparks || []).length, quality: r.quality };
  });
  ok(drawn.ports >= 2, 'HUD 头像已从立绘裁出', drawn.ports + ' 张');

  ok(errs.length === 0, '无页面异常', errs.slice(0, 3).join(' | ') || 'clean');

  console.log('\n===== ' + pass + '/' + (pass + fail) + ' PASS =====');
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
