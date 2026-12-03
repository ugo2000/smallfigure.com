import { CHARACTERS, BTN, ACTIONS, charById } from '../shared/consts.js';import { FightEngine } from '../shared/engine.js';
import { Renderer, stageFor } from './render.js';
import { AudioEngine } from './audio.js';
import { InputManager, keyLabel } from './input.js';

const $ = id => document.getElementById(id);
const API = '';

// 每个标签页一个独立 id：同一账号在两个窗口同时点匹配时，
// 服务端能识别出「这不是两个人」，直接给出明确提示，而不是让两边都傻等。
const TAB_ID = (() => {
  try {
    let v = sessionStorage.getItem('arena_tab');
    if (!v) { v = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); sessionStorage.setItem('arena_tab', v); }
    return v;
  } catch (e) { return 'tab' + Math.random().toString(36).slice(2, 10); }
})();


const state = {
  user: null,
  selectedChar: 'longying',
  ws: null,
  side: -1,
  code: '',
  meta: null,
  running: false,
  localEngine: null,
  latestSnap: null,
  targetSnap: null,
  tick: 0,
  ackTick: 0,
  inputHistory: {},
  pollTimer: null,
  pingTimer: null,
  matchTimer: null,
  resetToken: null,
  matchDeadline: 0,
  botTried: false,
  enterTimer: null,
  quitIntent: false,
  chars: null,        // 本局双方角色，场景与配乐都从这里推
  stageRound: -1      // 已经为第几回合选过场了
};

const audio = new AudioEngine();
let renderer, input;

function show(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  $(id).classList.add('active');
}
function toast(msg, ms = 2400) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
async function api(path, opts) {
  // 任何网络/解析异常都收敛成 { ok:false }，绝不让某个请求把整条启动流程打断。
  // 以前这里是裸 fetch + r.json()，返回 HTML 错误页时直接抛错。
  try {
    const r = await fetch(API + path, Object.assign({ credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } }, opts || {}));
    const text = await r.text();
    if (!text) return { ok: r.ok };
    try { return JSON.parse(text); }
    catch (e) { return { ok: false, error: 'Server returned an unexpected response' }; }
  } catch (e) {
    return { ok: false, error: 'Network error, please retry' };
  }
}

// ---------------- Startup ----------------
async function boot() {
  renderer = new Renderer($('game'));
  window.__renderer = renderer;
  // 音频状态挂出来，验收脚本能直接确认 AudioContext 真的 running，
  // 而不是"代码跑了但一点声音没有"。
  window.__audio = audio;
  input = new InputManager((action, key, code) => {
    if (action === 'rebind') { renderKeys(); updateHint(); toast(keyLabel(code) + ' bound'); }
    else if (action === 'cancel') renderKeys();
  });
  bindUI();
  renderChars();
  renderKeys();
  updateHint();
  fitCanvas();

  // 渲染循环必须在任何网络请求之前启动。以前它排在 await api('/api/auth/me') 后面，
  // 那次请求一旦失败（网络抖动、网关返回 HTML），启动流程就断在这里，
  // rAF 永远不会被排上，进战斗后画面会彻底静止不动。
  requestAnimationFrame(loop);

  try {
    const me = await api('/api/auth/me');
    const resetToken = new URLSearchParams(location.search).get('reset');
    if (resetToken) {
      // A reset link always wins, even if an old session is still valid.
      state.resetToken = resetToken;
      document.querySelector('.tabs').classList.add('hidden');
      $('loginForm').classList.add('hidden');
      $('registerForm').classList.add('hidden');
      $('forgotForm').classList.add('hidden');
      $('resetForm').classList.remove('hidden');
      show('authView');
    } else if (me.ok && me.user) { state.user = me.user; enterLobby(); }
    else show('authView');
  } catch (e) {
    console.error('boot failed', e);
    show('authView');
  }
}

function bindUI() {
  document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    const reg = t.dataset.tab === 'register';
    $('loginForm').classList.toggle('hidden', reg);
    $('registerForm').classList.toggle('hidden', !reg);
    $('forgotForm').classList.add('hidden');
    $('resetForm').classList.add('hidden');
    $('authMsg').textContent = '';
    $('authMsg').classList.remove('ok');
  });
  $('loginForm').onsubmit = async e => {
    e.preventDefault(); audio.resume();
    const r = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: $('loginEmail').value, password: $('loginPass').value }) });
    if (r.ok) { state.user = r.user; audio.play('ui'); enterLobby(); }
    else $('authMsg').textContent = r.error || 'Sign in failed';
  };
  $('registerForm').onsubmit = async e => {
    e.preventDefault(); audio.resume();
    const r = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ email: $('regEmail').value, password: $('regPass').value }) });
    if (r.ok) { state.user = r.user; audio.play('ui'); toast('Account created. Welcome to the arena!'); enterLobby(); }
    else $('authMsg').textContent = r.error || 'Registration failed';
  };
  $('btnForgot').onclick = () => {
    document.querySelector('.tabs').classList.add('hidden');
    $('loginForm').classList.add('hidden');
    $('registerForm').classList.add('hidden');
    $('forgotForm').classList.remove('hidden');
    $('authMsg').textContent = ''; $('authMsg').classList.remove('ok');
  };
  $('btnForgotBack').onclick = () => {
    $('forgotForm').classList.add('hidden');
    document.querySelector('.tabs').classList.remove('hidden');
    $('loginForm').classList.remove('hidden');
    $('authMsg').textContent = ''; $('authMsg').classList.remove('ok');
  };
  $('forgotForm').onsubmit = async e => {
    e.preventDefault(); audio.resume();
    const r = await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email: $('forgotEmail').value }) });
    const msg = $('authMsg');
    msg.classList.toggle('ok', !!r.ok);
    msg.textContent = r.ok ? (r.message || 'If the account exists, a reset link has been sent.') : (r.error || 'Could not send the email');
  };
  $('resetForm').onsubmit = async e => {
    e.preventDefault(); audio.resume();
    if ($('resetPass').value !== $('resetPass2').value) {
      $('authMsg').textContent = 'Passwords do not match'; $('authMsg').classList.remove('ok');
      return;
    }
    const r = await api('/api/auth/reset', { method: 'POST', body: JSON.stringify({ token: state.resetToken, password: $('resetPass').value }) });
    if (r.ok) {
      state.user = r.user; state.resetToken = null;
      history.replaceState(null, '', location.pathname);
      $('authMsg').textContent = ''; $('authMsg').classList.remove('ok');
      $('resetForm').classList.add('hidden');
      toast('Password updated. Welcome back!');
      enterLobby();
    } else {
      $('authMsg').textContent = r.error || 'Could not reset password'; $('authMsg').classList.remove('ok');
    }
  };
  $('btnLogout').onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    document.querySelector('.tabs').classList.remove('hidden');
    $('loginForm').classList.remove('hidden');
    $('registerForm').classList.add('hidden');
    $('forgotForm').classList.add('hidden');
    $('resetForm').classList.add('hidden');
    $('authMsg').textContent = ''; $('authMsg').classList.remove('ok');
    show('authView');
  };
  $('btnQuick').onclick = () => quickMatch();
  $('btnAI').onclick = () => practiceVsAI();
  $('btnPracticeM').onclick = () => practiceVsAI();
  $('btnCreate').onclick = () => createRoom();
  $('btnJoin').onclick = () => joinRoom();
  $('roomCode').onkeydown = e => { if (e.key === 'Enter') joinRoom(); };
  $('btnCancel').onclick = () => cancelMatch();
  $('btnKeys').onclick = $('btnKeys2').onclick = () => { input.paused = true; input.state = 0; $('keysModal').classList.remove('hidden'); renderKeys(); };
  $('btnCloseKeys').onclick = () => { $('keysModal').classList.add('hidden'); input.paused = false; };
  $('btnMoves').onclick = $('btnMovesLobby').onclick = () => { input.paused = true; input.state = 0; renderMoves(); $('movesModal').classList.remove('hidden'); };
  $('btnCloseMoves').onclick = () => { $('movesModal').classList.add('hidden'); input.paused = false; };
  $('btnResetKeys').onclick = () => { input.reset(); renderKeys(); updateHint(); toast('Default keys restored'); };
  $('btnRematch').onclick = () => { send({ t: 'rematch' }); toast('Waiting for opponent…'); };
  $('btnBackLobby').onclick = () => backToLobby();
  $('btnExitMatch').onclick = () => {
    if (!state.running) { backToLobby(); return; }
    input.paused = true; input.state = 0;   // 确认框期间不要偷偷移动角色
    $('exitModal').classList.remove('hidden');
  };
  $('btnStay').onclick = () => { $('exitModal').classList.add('hidden'); input.paused = false; };
  $('btnConfirmExit').onclick = () => {
    $('exitModal').classList.add('hidden');
    input.paused = false;
    state.quitIntent = true;
    toast('You left the match');
    backToLobby();
  };
  $('chatInput').onkeydown = e => {
    if (e.key === 'Enter' && e.target.value.trim()) {
      send({ t: 'chat', msg: e.target.value.trim() }); e.target.value = '';
    }
    e.stopPropagation();
  };
  $('btnEmoji').onclick = () => send({ t: 'emoji', emoji: '😤' });
}

function renderChars() {
  const grid = $('charGrid'); grid.innerHTML = '';
  for (const c of CHARACTERS) {
    const el = document.createElement('div');
    el.className = 'char-card' + (c.id === state.selectedChar ? ' selected' : '');
    el.style.setProperty('--cc', c.color); el.style.setProperty('--ca', c.accent);
    el.innerHTML = `<div class="char-portrait">
        <img src="${c.thumb}" alt="${c.en}" loading="eager">
        <span class="char-portrait-tag">${c.portrait}</span>
        ${c.id === state.selectedChar ? '<span class="selected-tag">SELECTED</span>' : ''}
      </div>
      <div class="char-body">
        <div class="char-name">${c.en}</div>
        <div class="char-en">${c.artEn}</div>
        <div class="char-desc">${c.descEn}</div>
        <div class="char-stats">
          ${['speed','jump','power','reach'].map((k,i) => `<div class="stat"><span>${['SPD','JMP','PWR','RCH'][i]}</span><div class="bar"><i style="width:${c.stats[k]*10}%"></i></div></div>`).join('')}
        </div>
      </div>`;
    el.onclick = () => {
      state.selectedChar = c.id; audio.play('ui'); renderChars();
      const hint = c.specialsEn; toast(`${c.en} · SP: ${hint.sp} / DP: ${hint.dp} / SUP: ${hint.sup}`);
    };
    grid.appendChild(el);
  }
}

function renderMoves() {
  const c = charById(state.selectedChar);
  const K = (a) => keyLabel(input.bindings[a]);
  const punch = `${K('LP')} / ${K('HP')}`;
  const kick = `${K('LK')} / ${K('HK')}`;
  const rows = [
    ['↓↘→ + P', c.specialsEn.sp, c.specials.sp, punch, '30% meter'],
    ['→↓↘ + P', c.specialsEn.dp, c.specials.dp, punch, '30% meter · invincible'],
    ['←↙↓↘→ + P', c.specialsEn.sup, c.specials.sup, punch, 'full meter'],
    ['↓↙← + K', 'Whirlwind Kick', '旋风腿', kick, 'spinning · 3 hits'],
    [`${K('LP')} + ${K('LK')}`, 'Side Step', '闪身', 'both at once', 'brief invincibility'],
    [`${K('HP')} + ${K('HK')}`, 'Guard Crush', '崩防撞', 'both at once', 'breaks guard'],
    [`${K('LP')} + ${K('HP')}`, 'Beam Blade', '光波刃', 'both at once', '30% meter · projectile'],
    [`${K('LK')} + ${K('HK')}`, 'Handstand Wheel', '倒立风车', 'both at once', 'spinning · 4 hits'],
    [`${K('LP')} + ${K('HK')}`, 'Rising Spiral', '旋身升龙', 'both at once', '30% meter · invincible'],
    [`${K('HP')} + ${K('LK')}`, 'Phantom Strike', '影袭', 'both at once', '20% meter · teleport'],
    ['→↓→ + K', 'Fire Wheel', '风火轮', kick, '50% meter · 3 hits']
  ];
  $('moveList').innerHTML = rows.map(([cmd, en, zh, keys, note]) =>
    `<div class="move-row">
      <div class="cmd">${cmd}</div>
      <div class="nm">${en}<span>${zh}${note ? ' · ' + note : ''}</span></div>
      <div class="key">${keys}</div>
    </div>`).join('') +
    `<div class="move-sect">Also on single keys</div>
     <div class="move-row"><div class="cmd">${K('SP')} / ${K('DP')} / ${K('SUP')}</div>
       <div class="nm">Quick Specials<span>单键直接出必杀 / 对空 / 超必杀</span></div>
       <div class="key">no motion needed</div></div>`;
}

function renderKeys() {
  const list = $('keyList'); list.innerHTML = '';
  for (const a of ACTIONS) {
    const el = document.createElement('div'); el.className = 'key-item';
    el.innerHTML = `<span>${a.label}</span><button data-k="${a.key}">${keyLabel(input.bindings[a.key])}</button>`;
    el.querySelector('button').onclick = ev => {
      document.querySelectorAll('.key-item button').forEach(b => { b.classList.remove('listening'); b.textContent = keyLabel(input.bindings[b.dataset.k]); });
      ev.target.classList.add('listening'); ev.target.textContent = 'Press a key…';
      input.listening = a.key;
      setTimeout(() => { if (input.listening === a.key) { input.listening = null; renderKeys(); } }, 4000);
    };
    list.appendChild(el);
  }
}
function updateHint() { $('keyHint').textContent = input.hint(); }

async function enterLobby() {
  show('lobbyView'); $('userEmail').textContent = state.user.email;
  loadStats(); loadLeaderboard();
}

async function loadStats() {
  const r = await api('/api/stats');
  if (!r.ok || !r.stats) { $('statsBox').innerHTML = '<div class="loading">Failed to load</div>'; return; }
  const s = r.stats;
  const winRate = s.matches ? Math.round(s.wins / s.matches * 100) : 0;
  $('statsBox').innerHTML = `<div class="stats-grid">
      <div class="stat-num"><b>${s.wins}</b><span>Wins</span></div>
      <div class="stat-num"><b>${s.losses}</b><span>Losses</span></div>
      <div class="stat-num"><b>${s.rank_points}</b><span>Rating</span></div>
      <div class="stat-num"><b>${winRate}%</b><span>Win Rate</span></div>
    </div><div class="rank-line">Total matches <b>${s.matches}</b></div>`;
}
async function loadLeaderboard() {
  const r = await api('/api/leaderboard');
  if (!r.ok || !r.list || !r.list.length) { $('leaderBox').innerHTML = '<div class="loading">No rankings yet</div>'; return; }
  $('leaderBox').innerHTML = r.list.map((x, i) => `<div class="leader-row"><span class="idx">${i+1}</span><span class="nm">${esc(x.email.split('@')[0])}</span><span class="pts">${x.rank_points}</span></div>`).join('');
}

// ---------------- Matchmaking ----------------
const BOT_AFTER = 16000;   // 只是过了这个时间给一句提示，绝不自动塞 AI
const QUEUE_LIMIT = 45000;  // 客户端等待上限（服务端队列 TTL 更长，避免先等的一方被踢掉）

function playerInfo() {
  return { id: state.user.id, name: state.user.email.split('@')[0], char: state.selectedChar, tabId: TAB_ID };
}

function stopMatchTimers() {
  if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
  if (state.matchTimer) { clearInterval(state.matchTimer); state.matchTimer = null; }
}

function tickCountdown() {
  const left = Math.max(0, state.matchDeadline - Date.now());
  const ring = $('matchRing');
  ring.style.setProperty('--p', (left / QUEUE_LIMIT).toFixed(3));
  $('matchCount').textContent = Math.ceil(left / 1000);
  if (left <= QUEUE_LIMIT - BOT_AFTER && !state.botTried) {
    state.botTried = true;      // 只用来提示一次，不再自动塞 AI 进来
    $('matchSub').textContent = 'No human rival yet — keep waiting, or practice against an AI';
  }
}

async function quickMatch() {
  audio.resume(); audio.play('ui');
  $('matchTitle').textContent = 'Searching for an opponent…';
  $('matchSub').textContent = 'Finding a worthy rival, please wait';
  $('matchCode').classList.add('hidden');
  $('matchRing').classList.remove('hidden', 'bot');
  $('btnCancel').textContent = 'Cancel';
  show('matchView');
  state.matchDeadline = Date.now() + QUEUE_LIMIT;
  state.botTried = false;
  stopMatchTimers();
  tickCountdown();
  state.matchTimer = setInterval(tickCountdown, 200);

  const r = await api('/api/match/queue', { method: 'POST', body: JSON.stringify(playerInfo()) });
  if (r.ok && r.matched) { stopMatchTimers(); connect(r.code, r.side, r.opponent); return; }
  if (!r.ok) {
    stopMatchTimers();
    $('lobbyMsg').textContent = r.error || 'Matchmaking failed';
    toast(r.error || 'Matchmaking failed');
    backToLobby();
    return;
  }
  state.pollTimer = setInterval(pollMatch, 700);
}

// 人机陪练：只由玩家主动选择（大厅卡片或匹配页按钮），绝不自动接管排队
async function practiceVsAI() {
  audio.resume(); audio.play('ui');
  stopMatchTimers();
  await api('/api/match/cancel', { method: 'POST', body: JSON.stringify({ id: state.user.id }) }).catch(() => {});
  $('matchTitle').textContent = 'Preparing a training partner…';
  $('matchSub').textContent = 'An arena master is stepping onto the stage';
  $('matchRing').classList.add('hidden', 'bot');
  $('matchCode').classList.add('hidden');
  show('matchView');
  const b = await api('/api/match/bot', { method: 'POST', body: JSON.stringify(playerInfo()) });
  if (!b.ok || !b.matched) {
    $('lobbyMsg').textContent = b.error || 'Could not start practice match';
    backToLobby(); return;
  }
  toast('Practice partner: ' + (b.opponent && b.opponent.name ? b.opponent.name : 'Arena Master'));
  connect(b.code, b.side, b.opponent);
}

async function pollMatch() {
  const now = Date.now();
  if (now > state.matchDeadline) {
    stopMatchTimers();
    await api('/api/match/cancel', { method: 'POST', body: JSON.stringify({ id: state.user.id }) }).catch(() => {});
    $('lobbyMsg').textContent = 'No opponent found. Please try again, or start a Practice vs AI match.';
    backToLobby(); return;
  }
  const r2 = await api('/api/match/result', { method: 'POST', body: JSON.stringify(playerInfo()) });
  if (r2.ok && r2.matched) { stopMatchTimers(); connect(r2.code, r2.side, r2.opponent); return; }
  // 万一服务端说已经不在队列里（标签页被节流、状态被回收），立刻重新排队，
  // 而不是继续假装"正在寻找"——那正是两边都配不上的根源。
  if (r2.ok && r2.queued === false) {
    await api('/api/match/queue', { method: 'POST', body: JSON.stringify(playerInfo()) }).catch(() => {});
  }
}

async function createRoom() {
  audio.resume(); audio.play('ui');
  stopMatchTimers();
  const r = await api('/api/match/create', { method: 'POST', body: JSON.stringify(playerInfo()) });
  if (!r.ok) { toast(r.error || 'Could not create room'); return; }
  $('matchTitle').textContent = 'Room created';
  $('matchSub').textContent = 'Share the room code and wait for your opponent';
  $('matchRing').classList.add('hidden');
  $('matchCode').innerHTML = r.code + '<small>Room code · Share with a friend</small>';
  $('matchCode').classList.remove('hidden');
  $('btnCancel').textContent = 'Close Room';
  show('matchView');
  state.waitCode = r.code; state.waitSide = r.side;
  state.matchDeadline = Date.now() + 180000;
  state.pollTimer = setInterval(async () => {
    if (Date.now() > state.matchDeadline) {
      clearInterval(state.pollTimer); state.pollTimer = null;
      await closeRoom(r.code);
      $('lobbyMsg').textContent = 'Room closed after 3 minutes with no opponent.';
      backToLobby(); return;
    }
    const p = await api('/api/match/wait', { method: 'POST', body: JSON.stringify({ code: r.code, id: state.user.id }) });
    if (p.ok && p.joined) { clearInterval(state.pollTimer); state.pollTimer = null; connect(r.code, r.side, p.opponent); }
  }, 700);
}
async function joinRoom() {
  const code = $('roomCode').value.trim().toUpperCase();
  if (code.length !== 6) { $('lobbyMsg').textContent = 'Please enter a 6-character room code'; return; }
  audio.resume(); audio.play('ui');
  const r = await api('/api/match/join', { method: 'POST', body: JSON.stringify(Object.assign({ code }, playerInfo())) });
  if (!r.ok) { $('lobbyMsg').textContent = r.error || 'Could not join room'; return; }
  connect(code, r.side, r.opponent);
}
async function closeRoom(code) {
  if (!code) return;
  await api('/api/match/close', { method: 'POST', body: JSON.stringify({ code, id: state.user.id }) }).catch(() => {});
}
async function cancelMatch() {
  stopMatchTimers();
  await api('/api/match/cancel', { method: 'POST', body: JSON.stringify({ id: state.user.id }) }).catch(() => {});
  if (state.waitCode) { await closeRoom(state.waitCode); state.waitCode = ''; }
  if (state.ws) state.ws.close();
  backToLobby();
}
function backToLobby() {
  stopMatchTimers();
  if (state.enterTimer) { clearTimeout(state.enterTimer); state.enterTimer = null; }
  // 离开匹配/房间时清掉服务端残留，避免下次排队直接拿到废弃房间
  if (state.user) api('/api/match/cancel', { method: 'POST', body: JSON.stringify({ id: state.user.id }) }).catch(() => {});
  state.waitCode = ''; state.matchDeadline = 0;
  state.quitIntent = true; // suppress the "opponent disconnected" popup on our own socket close
  if (state.ws) { try { state.ws.close(); } catch (e) {} state.ws = null; }
  if (audio.bgmTimer) audio.stopBGM();
  state.running = false;
  $('battleOverlay').classList.add('hidden');
  enterLobby();
}

// ---------------- WebSocket battle ----------------
function connect(code, side, opponent) {
  state.code = code; state.side = side; state.meta = opponent;
  state.quitIntent = false;
  $('battleRoom').textContent = 'ROOM ' + code;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const name = encodeURIComponent(state.user.email.split('@')[0]);
  const ws = new WebSocket(`${proto}://${location.host}/ws/${code}?t=${state.user.id}&n=${name}&s=${side}`);
  state.ws = ws;
  $('matchTitle').textContent = 'Entering the arena…';
  $('matchSub').textContent = opponent ? 'Opponent: ' + (opponent.name || 'Fighter') : 'Waiting for opponent';
  // 进房后 20 秒还没开打，多半是对手那边没连上；别让玩家无限干等。
  if (state.enterTimer) clearTimeout(state.enterTimer);
  state.enterTimer = setTimeout(() => {
    state.enterTimer = null;
    if (state.running) return;
    toast('Opponent did not connect — back to lobby');
    backToLobby();
  }, 20000);

  ws.onopen = () => {
    audio.resume();
    send({ t: 'ready', char: state.selectedChar });
    state.tick = 0;
    state.sendTimer = setInterval(() => {
      if (!state.running && !ws) return;
      send({ t: 'input', n: state.tick, b: input.mask() });
      state.inputHistory[state.tick] = input.mask();
      send({ t: 'ack', n: state.ackTick });
      state.tick++;
    }, 1000 / 60);
  };
  ws.onmessage = ev => onNet(JSON.parse(ev.data));
  ws.onclose = () => {
    if (state.sendTimer) clearInterval(state.sendTimer);
    if (state.quitIntent) return;
    if (state.running) { toast('Opponent disconnected — match over'); showBattleOver(-1, 'Opponent disconnected'); }
  };
  ws.onerror = () => { toast('Connection failed'); };
}
function send(o) { if (state.ws && state.ws.readyState === 1) state.ws.send(JSON.stringify(o)); }

function onNet(m) {
  if (m.t === 'welcome') {
    state.side = m.side;
  } else if (m.t === 'start') {
    if (state.enterTimer) { clearTimeout(state.enterTimer); state.enterTimer = null; }
    state.running = true;
    show('gameView');
    $('battleOverlay').classList.add('hidden');
    // 战斗界面刚显示出来，容器此时才有真实尺寸，先算一次再等布局稳定后补一次
    fitCanvas();
    requestAnimationFrame(fitCanvas);
    state.localEngine = new FightEngine(m.chars[0], m.chars[1], 12345);
    state.latestSnap = null; state.targetSnap = null;
    state.chars = m.chars;
    state.stageRound = 1;   // 引擎的 round 从 1 开始，这里跟着走，别再减一次
    // 场地不再按房间号乱算：每个角色有自己的主场，第一局打在 P1 的主场。
    // stageFor 是纯函数（只吃 chars + 回合，0 基），所以两端算出来必定是同一座。
    renderer.setStage(stageFor(m.chars[0], m.chars[1], 0));
    // 对手印记：本端看的是"对面那位"，换个对手，天上的纹样和地上的图腾跟着换
    renderer.setRival(m.chars[state.side === 1 ? 0 : 1]);
    // 只预热参战双方：开场 intro 那一秒正好把帧图烘好，出第一拳时不会缺姿势
    try { renderer.prewarm([m.chars[0], m.chars[1]]); } catch (e) { /* 预热失败不影响对战 */ }
    audio.startBGM(renderer.stageIndex);
    updateHint();
  } else if (m.t === 'frame') {
    state.ackTick = m.n;
    state.latestSnap = m.s;
    window.__snap = m.s;
    // 新回合开场换场：同一对角色打三局，场地和配乐也跟着换一套。
    // 引擎的 round 从 1 开始，stageFor 收的是 0 基回合号，所以要减一。
    if (m.s && m.s.phase === 'intro' && m.s.r !== state.stageRound && state.chars) {
      state.stageRound = m.s.r;
      const si = stageFor(state.chars[0], state.chars[1], m.s.r - 1);
      if (si !== renderer.stageIndex) {
        renderer.setStage(si);
        audio.startBGM(si);
      }
    }
    renderer.handleEvents(m.ev || []);
    // 立体声定位：谁在左边，声音就从左边来。格斗游戏的打击音没有声像会很"平"。
    const panFor = (i) => {
      const p = m.s && m.s.p && m.s.p[i];
      if (!p) return 0;
      return Math.max(-0.8, Math.min(0.8, (p.x / 1000) * 1.7 - 0.85));
    };
    // 每个 side 现在用哪个角色——人声的音色要按角色走
    const charAt = (i) => (m.s && m.s.p && m.s.p[i] && m.s.p[i].charId) || 'longying';
    for (const e of (m.ev || [])) {
      const pan = e.side != null ? panFor(e.side) : 0;
      const who = e.side != null ? charAt(e.side) : 'longying';
      switch (e.type) {
        case 'hit':
          // 同一招连打时给一点音高微差，否则听起来像一张采样在复制
          audio.play(e.super ? 'superHit' : (e.heavy ? 'hitHeavy' : 'hit'), { pan, pitch: 0.94 + Math.random() * 0.14 });
          // 被打的人闷哼一声。连段时不是每一下都喊，否则糊成一片。
          if (Math.random() < (e.heavy ? 0.8 : 0.35)) audio.shout('hurt', { charId: who, pan });
          break;
        case 'block': audio.play('block', { pan }); break;
        case 'swing':
          audio.play('swing', { pan, heavy: !!e.heavy });
          // 出招的呼喝：重招必喊，轻招偶尔。拳皇的节奏感一半来自这个。
          if (e.heavy) audio.shout('heavy', { charId: who, pan });
          else if (Math.random() < 0.3) audio.shout('light', { charId: who, pan });
          break;
        case 'whiff': audio.play('swing', { pan, heavy: true }); break;
        case 'fight': audio.play('fight'); audio.shout('fight', { charId: charAt(state.side >= 0 ? state.side : 0) }); break;
        case 'special':
          audio.play('special', { pan });
          audio.shout('special', { charId: who, name: e.name, pan });
          break;
        case 'super':
          audio.play('superFlash', { pan });
          audio.shout('super', { charId: who, name: e.name, pan });
          break;
        case 'spin':
          audio.play('swing', { pan, heavy: true });
          audio.shout('special', { charId: who, name: '旋风腿', pan });
          break;
        case 'beam':
        case 'wheel':
          audio.play('projectile', { pan });
          audio.shout('special', { charId: who, name: e.name, pan });
          break;
        case 'handspin':
          audio.play('swing', { pan, heavy: true });
          audio.shout('special', { charId: who, name: e.name, pan });
          break;
        case 'rise':
          audio.play('special', { pan });
          audio.shout('special', { charId: who, name: e.name, pan });
          break;
        case 'phantom':
          audio.play('blink', { pan });
          audio.shout('dodge', { charId: who, pan });
          break;
        case 'gb':
          audio.play('swing', { pan, heavy: true });
          audio.shout('heavy', { charId: who, pan });
          break;
        case 'dodge': audio.play('blink', { pan }); audio.shout('dodge', { charId: who, pan }); break;
        case 'guardBreak': audio.play('armor', { pan }); audio.play('block', { pan }); break;
        case 'dodgeWin': audio.play('ui', { pan }); break;
        case 'jump': audio.play('jump', { pan }); break;
        case 'land': audio.play('land', { pan }); break;
        case 'dive': audio.play('swing', { pan, heavy: true }); break;
        case 'blink': audio.play('blink', { pan }); break;
        case 'armor': case 'armorHit': audio.play('armor', { pan }); break;
        case 'projectile': audio.play('projectile', { pan }); break;
        case 'roundEnd': {
          const koed = e.reason === 'ko' ? (1 - e.winner) : -1;
          audio.play(e.reason === 'ko' ? 'ko' : 'roundEnd');
          if (koed >= 0) audio.shout('ko', { charId: charAt(koed) });
          else if (e.winner >= 0) audio.shout('win', { charId: charAt(e.winner) });
          break;
        }
        case 'matchEnd': audio.play('roundEnd'); break;
      }
    }
    // 残血或读秒阶段给 BGM 加花，临场感全靠这个
    const p0 = m.s && m.s.p && m.s.p[0], p1 = m.s && m.s.p && m.s.p[1];
    const low = (p0 && p0.hp <= 300) || (p1 && p1.hp <= 300);
    audio.setIntensity(low ? 2 : (m.s && m.s.t < 30 ? 1 : 0));
  } else if (m.t === 'err') {
    // 服务端某一帧算炸了（房间会自动续跑，不会卡画面）。留痕便于线上定位。
    console.error('server tick error @' + m.n + ': ' + m.msg);
  } else if (m.t === 'ready') {
    toast((m.name || 'Opponent') + ' is ready');
  } else if (m.t === 'chat') {
    toast((m.name || 'Opponent') + ': ' + m.msg, 3200);
  } else if (m.t === 'emoji') {
    toast('Opponent ' + m.emoji);
  } else if (m.t === 'over') {
    showBattleOver(m.winner, null, m.rounds);
  } else if (m.t === 'restart') {
    $('battleOverlay').classList.add('hidden');
    state.latestSnap = null;
    toast('Rematch starting');
  } else if (m.t === 'peer' && m.left) {
    if (state.running) toast('Opponent has left');
    else { toast('Opponent left before the fight'); setTimeout(() => { if (!state.running) backToLobby(); }, 900); }
  } else if (m.t === 'full') {
    toast('The room is full');
    backToLobby();
  } else if (m.t === 'rematchWait') {
    toast('Waiting for opponent to confirm rematch…');
  }
}

function showBattleOver(winner, reason, rounds) {
  $('battleOverlay').classList.remove('hidden');
  const myWin = winner === state.side;
  if (reason) { $('overlayTitle').textContent = 'Opponent Disconnected'; $('overlaySub').textContent = 'You win by forfeit'; }
  else {
    $('overlayTitle').textContent = myWin ? 'VICTORY' : 'DEFEAT';
    $('overlaySub').textContent = `Score ${(rounds ? rounds[state.side] : '?')} : ${(rounds ? rounds[1-state.side] : '?')} · ` + (myWin ? 'Rating +16' : 'Rating -10');
  }
  audio.stopBGM();
  setTimeout(loadStats, 800);
}

// ---------------- Main loop ----------------
let last = performance.now(), acc = 0, renderErr = 0;
window.__frameCount = 0;
window.__renderErr = 0;
function loop(now) {
  // 先排下一帧再干活：渲染里无论抛什么异常，rAF 链都不会断。
  // 以前是先渲染再 requestAnimationFrame，任何一次抛错都会让画面永久定格。
  requestAnimationFrame(loop);
  window.__frameCount++;
  const dt = Math.min(50, Math.max(0, now - last)); last = now; acc += dt;
  try {
    if (state.running && state.latestSnap) {
      // 输入记录每帧采一次，左下角的箭头串要真实反映玩家按了什么
      renderer.pushInput(input.mask());
      renderer.render(state.latestSnap, 1, dt);
      renderer.adapt(dt);
    } else {
      acc = 0;
    }
  } catch (e) {
    // 只在第一次和之后每 300 次打一条，避免把控制台刷爆
    if (renderErr === 0 || renderErr % 300 === 0) console.error('render error', e);
    renderErr++;
    window.__renderErr = renderErr;
  }
}

// 窗口尺寸 / 缩放变化时重新等比适配画布，避免不同比例的屏幕上被拉扁
function fitCanvas() {
  try { if (renderer) renderer.fit(); } catch (e) { /* 忽略：不影响战斗 */ }
}
window.addEventListener('resize', fitCanvas);
window.addEventListener('orientationchange', fitCanvas);
if (typeof ResizeObserver !== 'undefined') {
  try { new ResizeObserver(fitCanvas).observe(document.getElementById('gameWrap')); }
  catch (e) { /* 老浏览器直接不支持就算了，resize 事件已经够用 */ }
}

// Apply authoritative snapshots to the engine (does not interrupt rendering)
FightEngine.prototype.applySnapshot = function(s) {
  this.frame = s.f; this.round = s.r; this.time = s.t; this.phase = s.phase; this.phaseFrame = s.pf;
  this.winner = s.winner; this.roundWinner = s.rw;
  for (let i = 0; i < 2; i++) {
    const f = this.p[i], d = s.p[i];
    f.x = d.x; f.y = d.y; f.facing = d.facing; f.hp = d.hp; f.meter = d.meter;
    f.state = d.state; f.stateFrame = d.sf; f.moveFrame = d.mf; f.combo = d.combo;
    f.flash = d.flash; f.sflash = d.sflash; f.guard = d.guard; f.wins = d.wins;
    f.move = d.move ? { name: d.move, special: d.special } : null;
  }
  this.projectiles = (s.proj || []).map(p => ({ kind: p.kind, x: p.x, y: p.y, w: p.w, h: p.h, vx: 0, vy: 0, life: 1, owner: p.owner, color: p.color }));
};

// Read-only debug hook for automated acceptance tests.
window.__arena = {
  getSnap: () => state.latestSnap,
  getSide: () => state.side,
  getRunning: () => state.running,
  getInput: () => input.mask(),
  getBindings: () => Object.assign({}, input.bindings),
  getTick: () => state.tick,
  // 场景与配乐状态：验收要能读到"这局打在哪座场、放的是哪首、对手是谁"
  getStage: () => ({
    stage: renderer.stageIndex,
    rival: renderer.rivalId,
    chars: state.chars,
    round: state.stageRound,
    music: audio.musicDef ? audio.musicDef.id : null
  })
};

boot();
