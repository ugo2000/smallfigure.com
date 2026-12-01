// 渲染性能与稳定性实测：不依赖后端，只验证 rig 烘焙成本 / 连续渲染耗时 / 异常次数
// 用法：NODE_PATH=... node tools/_perf_check.cjs http://127.0.0.1:8899
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:8899';

async function run(browser, opts) {
  const ctx = await browser.newContext({ viewport: opts.viewport, deviceScaleFactor: opts.dpr });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', m => { if (m.type() === 'error') logs.push(m.text()); });
  page.on('pageerror', e => logs.push('pageerror: ' + e.message));

  await page.goto(BASE + '/_perf.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 20000 });

  const client = await ctx.newCDPSession(page);
  await client.send('Emulation.setCPUThrottlingRate', { rate: opts.cpu });

  const ready = await page.evaluate('window.__waitReady()');
  const idle = await page.evaluate('window.__bench(90, "idle")');
  const walk = await page.evaluate('window.__bench(120, "walk")');
  const attack = await page.evaluate('window.__bench(120, "attack")');
  const fight = await page.evaluate('window.__benchFight(240)');
  const errs = await page.evaluate('window.__errors');

  console.log(`\n=== ${opts.label} (dpr=${opts.dpr} cpu=${opts.cpu}x view=${opts.viewport.width}x${opts.viewport.height}) ===`);
  console.log('  canvas', ready.canvasW + 'x' + ready.canvasH, 'css', ready.cssW, ready.cssH, 'ratio', (parseFloat(ready.cssW) / parseFloat(ready.cssH)).toFixed(3), 'dpr', ready.dpr, 'filter', ready.filterOk, 'rigs', ready.rigs + '/' + ready.total);
  console.log('  idle  ', JSON.stringify(idle));
  console.log('  walk  ', JSON.stringify(walk));
  console.log('  attack', JSON.stringify(attack));
  console.log('  FIGHT ', JSON.stringify(fight));
  if (errs.length) console.log('  ERRORS', JSON.stringify(errs.slice(0, 6)));
  if (logs.length) console.log('  CONSOLE', JSON.stringify(logs.slice(0, 6)));

  if (opts.shot) await page.screenshot({ path: opts.shot });
  await ctx.close();
  return { ready, idle, walk, attack, errs };
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--no-proxy-server', '--disable-quic']
  });
  // 1) 正常机器
  await run(browser, { label: 'baseline', dpr: 1, cpu: 1, viewport: { width: 1280, height: 800 }, shot: 'tools/_perf_1x.png' });
  // 2) 高分屏（Retina / 4K 常见）
  await run(browser, { label: 'hidpi', dpr: 2, cpu: 1, viewport: { width: 1440, height: 900 }, shot: 'tools/_perf_2x.png' });
  // 3) 慢电脑：6 倍 CPU 降速，模拟老机器 / 集显
  await run(browser, { label: 'slowpc', dpr: 1, cpu: 6, viewport: { width: 1366, height: 768 }, shot: 'tools/_perf_slow.png' });
  // 4) 4:3 老显示器（最容易暴露拉伸变形的比例）
  await run(browser, { label: '4:3', dpr: 1, cpu: 2, viewport: { width: 1024, height: 768 }, shot: 'tools/_perf_43.png' });
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
