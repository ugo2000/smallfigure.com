const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:8899';
const ROOT = 'D:/WB/smallfigure.com/arena';
const HARNESS = '_audio';
function copyHarness() { require('fs').copyFileSync(ROOT + '/tools/_audio_page.html', ROOT + '/public/_audio.html'); }
function dropHarness() { try { require('fs').unlinkSync(ROOT + '/public/_audio.html'); } catch (e) {} }

(async () => {
  copyHarness();
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await page.goto(BASE + '/_audio.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 20000 });

  const sfx = await page.evaluate('window.__testSFX()');
  console.log('=== SFX ===');
  console.log(`total peak=${sfx.total.peak} rms=${sfx.total.rms} clip=${sfx.total.clip}`);
  for (const r of sfx.list) {
    const flag = r.rms < 0.001 ? '  <-- SILENT!' : (r.clip > 0 ? '  <-- CLIP' : '');
    console.log(`  ${r.name.padEnd(11)} peak=${String(r.peak).padEnd(6)} rms=${String(r.rms).padEnd(7)} clip=${r.clip}${flag}`);
  }

  const voice = await page.evaluate('window.__testVoice()');
  console.log('=== VOICE ===');
  console.log(`total peak=${voice.total.peak} rms=${voice.total.rms} clip=${voice.total.clip}`);
  for (const r of voice.list) {
    const flag = r.rms < 0.004 ? '  <-- TOO QUIET!' : (r.clip > 0 ? '  <-- CLIP' : '');
    console.log(`  ${r.name.padEnd(26)} peak=${String(r.peak).padEnd(6)} rms=${String(r.rms).padEnd(7)} clip=${r.clip}${flag}`);
  }

  const mix = await page.evaluate('window.__testMix()');
  console.log('=== MIX (BGM + 打击 + 人声) ===');
  console.log(`bgm-only rms=${mix.bgm}  impact rms=${mix.impact}  ratio=${mix.ratio}x  peak=${mix.total.peak} clip=${mix.total.clip}`);

  const bgm = await page.evaluate('window.__testBGM()');
  console.log('=== BGM (16 bars, 128bpm) ===');
  console.log(`total peak=${bgm.total.peak} rms=${bgm.total.rms} clip=${bgm.total.clip}`);
  console.log('per-second RMS:', bgm.bars.join(' '));

  if (errs.length) { console.log('=== CONSOLE ERRORS ==='); errs.slice(0, 8).forEach(e => console.log('  ' + e)); }
  await browser.close();
  dropHarness();
})().catch(e => { console.error('FATAL', e); dropHarness(); process.exit(1); });
