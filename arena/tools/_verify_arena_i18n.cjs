/* 线上验收：首页游戏按钮 + /arena 介绍页中英切换 */
const fs = require('fs');
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = 'https://smallfigure.com';
const OUT = 'D:/WB/smallfigure.com/arena/outputs';
function ce() { const e = Object.assign({}, process.env); ['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy'].forEach(k => delete e[k]); return e; }

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-proxy-server', '--disable-quic', '--mute-audio'], env: ce() });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
  const p = await ctx.newPage();
  const errs = [], bad = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  p.on('response', r => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
  let pass = 0, fail = 0;
  const check = (name, ok, extra) => { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra !== undefined ? ' | ' + extra : '')); ok ? pass++ : fail++; };
  const T = (sel, prop) => p.evaluate(([s, q]) => { const el = document.querySelector(s); return el ? (q === 'href' ? el.getAttribute('href') : el[q || 'textContent']) : null; }, [sel, prop]);

  await p.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForSelector('#grid .card[data-id]', { timeout: 25000 });
  const BTN = 'a.hero-cta.btn.ghost[href="/net/"] span';
  check('H1 EN 默认游戏按钮', (await T(BTN)) === '⚔ Wulin Arena · Play Online', await T(BTN));
  await p.screenshot({ path: OUT + '/_i18n_home_en.png' });
  await p.click('.site-header .lang-btn[data-lang="zh"]');
  check('H2 切中文游戏按钮', (await T(BTN)) === '⚔ 武林争锋 · 联网对战', await T(BTN));
  await p.click('.site-header .lang-btn[data-lang="en"]');
  check('H3 切回英文游戏按钮', (await T(BTN)) === '⚔ Wulin Arena · Play Online', await T(BTN));

  // 直接打开介绍页（同一 context，语言状态应继承）
  await p.goto(BASE + '/arena', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => window.SF && document.querySelector('[data-i18n="arena.cta.net"]'), { timeout: 20000 });
  const CTA = '.cta .btn.primary';
  check('A1 /arena 英文标题', (await T('title')) === 'Wulin Arena · Original Online Fighter | smallfigure', await T('title'));
  check('A2 /arena 英文主按钮', (await T(CTA)) === '⚔ Play Online (Matchmaking)', await T(CTA));
  check('A3 /arena 英文副按钮', (await T('.cta .btn.ghost')) === '🎮 Solo / Local 2-Player', await T('.cta .btn.ghost'));
  check('A4 /arena 英文 H1', (await T('h1')) === 'WULIN ARENA', await T('h1'));
  check('A5 /arena 英文卡片', (await T('.card b')) === 'Six original fighters', await T('.card b'));
  check('A6 /arena 英文操作标签', (await T('.keys span')) === 'Back / Forward', await T('.keys span'));
  check('A7 /arena 英文 meta', (await p.evaluate(() => document.querySelector('meta[name=description]').content)).indexOf('Wulin Arena is a 2D fighter') === 0);
  check('A8 /arena 英文图片 alt', (await p.evaluate(() => document.querySelector('.shot img').alt)) === 'Wulin Arena gameplay: heavy punch connecting');
  check('A9 /arena 英文页脚含 smallfigure.com', (await T('footer')).indexOf('Character art from') === 0);
  // 中文残留（排除语言切换器按钮名、书法印章、本来就是英文的副标题、kbd 方向符号）
  const left = await p.evaluate(() => {
    const CJK = /[\u4e00-\u9fff\u3001-\u303f\uff01-\uff5e]/;
    const out = [];
    document.querySelectorAll('body *').forEach(el => {
      if (el.closest('.lang-toggle') || el.closest('.seal') || el.classList.contains('sub') || el.tagName === 'KBD') return;
      const own = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
      if (own && CJK.test(own)) out.push(el.tagName + (el.id ? '#' + el.id : '') + ':' + own.slice(0, 50));
      ['title', 'aria-label', 'alt'].forEach(a => { const v = el.getAttribute(a); if (v && CJK.test(v)) out.push(el.tagName + '[' + a + ']:' + v.slice(0, 50)); });
    });
    return out;
  });
  check('A10 /arena 英文模式无中文残留', left.length === 0, JSON.stringify(left));
  await p.screenshot({ path: OUT + '/_i18n_arena_en.png', fullPage: false });

  // 页内点「中文」应即时生效，无需刷新
  await p.click('.lang-toggle .lang-btn[data-lang="zh"]');
  check('A11 页内切中文主按钮', (await T(CTA)) === '⚔ 联网对战（真人匹配）', await T(CTA));
  check('A12 页内切中文卡片', (await T('.card b')) === '六位原创角色', await T('.card b'));
  await p.screenshot({ path: OUT + '/_i18n_arena_zh.png', fullPage: false });
  await p.click('.lang-toggle .lang-btn[data-lang="en"]');
  check('A13 页内切回英文', (await T(CTA)) === '⚔ Play Online (Matchmaking)', await T(CTA));

  // 未登录时主站 /api/auth/me 返回 401 是正常业务响应，不计入错误
  const realErrs = errs.filter(e => e.indexOf('401 ') === -1);
  const realBad = bad.filter(b => !/\/api\/auth\/me$/.test(b));
  check('Z1 页面错误', realErrs.length === 0, JSON.stringify(realErrs));
  check('Z2 资源 4xx', realBad.length === 0, JSON.stringify(realBad));
  console.log('RESULT ' + pass + ' pass / ' + fail + ' fail');
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e.stack || e); process.exit(1); });
