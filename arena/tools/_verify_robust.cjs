// 健壮性回归：后端全挂 / 返回非 JSON 时，页面必须仍然可用，且渲染循环必须在跑
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:8899';
const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e ? ' :: ' + String(e).slice(0, 200) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });

  // 场景一：所有 /api/* 返回 502 + HTML（最典型的网关故障）
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.route('**/api/**', route => route.fulfill({
      status: 502, contentType: 'text/html',
      body: '<html><body>502 Bad Gateway</body></html>'
    }));
    await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1200);

    const fc0 = await page.evaluate('window.__frameCount || 0');
    await sleep(800);
    const fc1 = await page.evaluate('window.__frameCount || 0');
    ok('API 全挂时页面无未捕获异常', errs.length === 0, errs[0]);
    ok('API 全挂时仍显示登录页', await page.locator('#authView.active').count() === 1);
    ok('API 全挂时渲染循环在跑', fc1 > fc0 + 10, `frameCount ${fc0} -> ${fc1}`);
    ok('渲染器已创建', await page.evaluate('!!window.__renderer'));
    await ctx.close();
  }

  // 场景二：/api/auth/me 超时后返回 JSON，同时图片资源缺失（模拟立绘加载失败）
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.route('**/api/auth/me', async route => {
      await sleep(400);
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false }) });
    });
    await page.route('**/assets/chars/*.png', route => route.abort());
    await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1500);
    const fc0 = await page.evaluate('window.__frameCount || 0');
    await sleep(700);
    const fc1 = await page.evaluate('window.__frameCount || 0');
    ok('立绘全部加载失败时页面无异常', errs.length === 0, errs[0]);
    ok('立绘全部加载失败时循环仍在跑', fc1 > fc0 + 10, `frameCount ${fc0} -> ${fc1}`);
    // 直接用假快照驱动一次渲染，确认缺图也不会抛错
    const renderErr = await page.evaluate(() => {
      try {
        window.__renderer.render({
          f: 1, r: 1, t: 3000, phase: 'fight', pf: 10, winner: -1, rw: -1,
          p: [{ charId: 'longying', x: 300, y: 470, facing: 1, hp: 900, meter: 30, state: 'idle', sf: 0, mf: 0, move: null, combo: 0, flash: 0, sflash: 0, guard: false, wins: 0 },
              { charId: 'baihe', x: 700, y: 470, facing: -1, hp: 800, meter: 60, state: 'attack', sf: 0, mf: 10, move: '重拳', combo: 2, flash: 0, sflash: 0, guard: false, wins: 1 }],
          proj: []
        }, 1, 16.7);
        return 'ok';
      } catch (e) { return 'ERR ' + e.message; }
    });
    ok('缺立绘时渲染不抛错', renderErr === 'ok', renderErr);
    await ctx.close();
  }

  // 场景三：快照字段残缺 / 异常数据，渲染必须扛住
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(600);
    const bad = await page.evaluate(() => {
      const cases = [
        { p: [], proj: [] },
        { p: [null, null], proj: null },
        { p: [{ charId: 'unknown', x: NaN, y: 470, facing: 1, hp: undefined, meter: NaN, state: 'attack', sf: undefined, mf: undefined, move: '重拳' }], proj: [null] },
        null
      ];
      const out = [];
      for (const c of cases) {
        try { window.__renderer.render(c, 1, 16.7); out.push('ok'); }
        catch (e) { out.push('ERR ' + e.message); }
      }
      return out;
    });
    ok('残缺快照全部被安全处理', bad.every(x => x === 'ok'), JSON.stringify(bad));
    ok('残缺快照未产生未捕获异常', errs.length === 0, errs[0]);
    await ctx.close();
  }

  await browser.close();
  const pass = results.filter(r => r.pass).length;
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
