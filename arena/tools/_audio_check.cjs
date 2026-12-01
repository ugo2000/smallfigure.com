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

  // 六座主场配乐：证明不是同一段换音高
  const stages = await page.evaluate('window.__testStages()');
  console.log('=== 六座主场配乐 ===');
  for (const s of stages) {
    console.log(`  ${s.id.padEnd(7)} bpm=${String(s.bpm).padEnd(4)} lead=${String(s.lead).padEnd(6)} fx=${String(s.extra).padEnd(6)} rms=${String(s.rms).padEnd(7)} zcr=${String(s.zcr).padEnd(5)} attacks=${String(s.att).padEnd(4)} peak=${s.peak} clip=${s.clip}`);
  }
  // 两两比较：响度+高频+节奏三项都接近，才算"听起来是同一首"
  let samePairs = 0;
  const pairNotes = [];
  for (let i = 0; i < stages.length; i++) {
    for (let j = i + 1; j < stages.length; j++) {
      const a = stages[i], b = stages[j];
      const dz = Math.abs(a.zcr - b.zcr) / Math.max(1, a.zcr, b.zcr);
      const da = Math.abs(a.att - b.att) / Math.max(1, a.att, b.att);
      const dr = Math.abs(a.rms - b.rms) / Math.max(0.001, a.rms, b.rms);
      if (dz < 0.08 && da < 0.08 && dr < 0.08) {
        samePairs++;
        pairNotes.push(`${a.id}/${b.id} zcr ${a.zcr}~${b.zcr} att ${a.att}~${b.att} rms ${a.rms}~${b.rms}`);
      }
    }
  }
  console.log(`  两两可区分: ${15 - samePairs}/15 对` + (samePairs ? '  近似对: ' + pairNotes.join(' | ') : ''));

  // 六个人声：同一句「龙吟波」
  const voices = await page.evaluate('window.__testVoices()');
  console.log('=== 六人声线（同一句：龙吟波）===');
  for (const v of voices) {
    console.log(`  ${v.id.padEnd(9)} f0=${String(v.f0).padEnd(6)} dur=${String(v.dur).padEnd(5)} zcr=${String(v.zcr).padEnd(5)} rms=${String(v.rms).padEnd(7)} peak=${v.peak} clip=${v.clip}`);
  }
  const f0s = voices.map(v => v.f0);
  const durs = voices.map(v => v.dur);
  console.log(`  f0 范围 ${Math.min(...f0s)}~${Math.max(...f0s)}Hz（跨度 ${(Math.max(...f0s) / Math.min(...f0s)).toFixed(2)}x）  时长范围 ${Math.min(...durs)}~${Math.max(...durs)}s`);

  if (errs.length) { console.log('=== CONSOLE ERRORS ==='); errs.slice(0, 8).forEach(e => console.log('  ' + e)); }
  await browser.close();
  dropHarness();
})().catch(e => { console.error('FATAL', e); dropHarness(); process.exit(1); });
