// Web Audio 合成音效与 BGM：无外部素材，全部实时生成。
//
// 街机格斗（KOF 系）打击感的三层公式，缺一层就"像敲木头"：
//   ① 低频冲击 body —— 正弦波从 150~200Hz 快速下坠到 40Hz 左右，负责"肉"
//   ② 中频碎裂 crack —— 带通白噪声 1.5~2.5kHz，几十毫秒，负责"破"
//   ③ 高频脆点 click —— 高通 5kHz 以上的极短噪声，负责"扎耳朵"
// 每次播放都带随机音高/时长偏移，同一次连打不会听起来像同一个采样在复制。
// 再叠一层卷积混响（程序生成的脉冲响应）营造道场/擂台空间感。

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 三个舞台各用一套五声音阶与节奏，听感上分得开
// 六首配乐，一座主场一首。不是"同一段换个音高"——每首的鼓型、低音走向、
// 旋律骨架、主奏音色、特色乐器都是单独写的，听两小节就知道换地方了。
export const STAGE_MUSIC = [
  {
    id: 'temple', root: 146.83, scale: [0, 2, 4, 7, 9], bpm: 128,
    leadKind: 'pluck', leadWave: 'triangle', padGain: 0.09,
    drums: { kick: [0, 6, 8, 14], snare: [4, 12], hatOn: 2, hatAccent: [0, 4, 8, 12] },
    bassPat: [0, null, null, 4, null, 0, null, 2, 0, null, 3, null, 4, null, null, 2],
    leadPat: [
      [0, 0, 2, null, 4, null, 2, 0, 3, null, 2, null, 0, null, null, null],
      [4, null, 3, 2, null, 0, null, 2, 4, null, 6, null, 4, 2, null, null],
      [0, null, 0, 3, null, 4, null, 2, null, 0, null, 2, 3, null, 2, null],
      [4, null, 6, null, 4, 3, null, 2, 0, null, 2, null, 4, null, null, null]
    ],
    extra: { kind: 'bell', steps: [0], barEvery: 2 }
  },
  {
    // 铁砂的主场：慢、重、铁味。鼓点故意留空一拍，让铁砧声单独露出来
    id: 'forge', root: 164.81, scale: [0, 3, 5, 7, 10], bpm: 106,
    leadKind: 'brass', leadWave: 'square', padGain: 0.11,
    drums: { kick: [0, 3, 8, 10, 14], snare: [4, 12], hatOn: 4, hatAccent: [2, 6, 12] },
    bassPat: [0, null, 0, null, 4, null, null, null, 0, null, 0, null, 3, null, 4, null],
    leadPat: [
      [0, null, null, null, 4, null, 3, null, null, null, 2, null, 0, null, null, null],
      [0, null, null, 2, null, null, 4, null, null, null, 3, null, null, 2, null, null],
      [0, null, null, null, 4, null, null, 5, null, null, 4, null, 3, null, null, null],
      [0, null, 2, null, 4, null, 5, null, 4, null, 3, null, 2, null, 0, null]
    ],
    extra: { kind: 'anvil', steps: [2, 7, 11], barEvery: 1 }
  },
  {
    // 白鹤：留白最多的那首。鼓几乎不落，靠笛子的长音和雪一样薄的铺底撑住
    id: 'snow', root: 196.00, scale: [0, 2, 4, 7, 11], bpm: 92,
    leadKind: 'flute', leadWave: 'sine', padGain: 0.10,
    drums: { kick: [0, 8], snare: [], hatOn: 4, hatAccent: [0] },
    bassPat: [0, null, null, null, null, null, null, null, 4, null, null, null, null, null, null, null],
    leadPat: [
      [0, null, null, null, null, null, 4, null, null, null, null, null, 2, null, null, null],
      [2, null, null, null, 4, null, null, null, null, null, 5, null, null, null, null, null],
      [0, null, null, null, null, null, null, null, 4, null, null, null, null, null, 2, null],
      [5, null, null, null, 4, null, null, null, 2, null, null, null, 0, null, null, null]
    ],
    extra: { kind: 'ice', steps: [6, 14], barEvery: 2 }
  },
  {
    // 醉仙的酒肆：6/8 味儿的摇摆，切分密，拨弦往前赶，配上酒盏碰响
    id: 'tavern', root: 110.00, scale: [0, 2, 5, 7, 9], bpm: 138, swing: 0.17,
    leadKind: 'pluck', leadWave: 'triangle', padGain: 0.07,
    drums: { kick: [0, 6, 10, 12], snare: [4, 12], hatOn: 2, hatAccent: [0, 3, 8, 11] },
    bassPat: [0, null, 4, null, 0, null, 2, 4, 0, null, 4, null, 3, 2, null, 4],
    leadPat: [
      [0, 2, null, 4, null, 2, 3, null, 4, null, 2, 0, null, 2, null, 4],
      [4, null, 3, 4, null, 2, null, 0, 2, 3, null, 4, null, 5, 4, null],
      [0, 2, 4, null, 3, null, 2, 3, 4, null, 5, null, 4, 2, null, 0],
      [5, null, 4, 3, null, 2, 0, null, 2, null, 3, 4, null, 2, 0, null]
    ],
    extra: { kind: 'clink', steps: [6, 14], barEvery: 2 }
  },
  {
    // 蝎尾的沙丘：小二度在那支旋律里反复出现，那种"酸"就是异域感
    id: 'desert', root: 174.61, scale: [0, 1, 5, 7, 8], bpm: 116,
    leadKind: 'pluck', leadWave: 'sawtooth', padGain: 0.075,
    drums: { kick: [0, 4, 8, 12], snare: [6, 14], hatOn: 2, hatAccent: [0, 2, 8, 10] },
    bassPat: [0, null, null, 0, null, null, 4, null, 0, null, null, 0, 3, null, 2, null],
    leadPat: [
      [0, null, 1, null, 0, null, null, 4, null, 1, null, 0, null, null, null, null],
      [0, null, 1, null, 2, null, 1, null, 0, null, null, null, 4, null, null, null],
      [0, 1, null, 2, null, 1, 0, null, null, 1, null, 2, null, 3, null, null],
      [4, null, 3, null, 2, null, 1, null, 0, null, null, 1, 0, null, null, null]
    ],
    extra: { kind: 'tin', steps: [3, 11], barEvery: 2 }
  },
  {
    // 石僧的夜擂：最快、最紧的一首。战鼓从头压到尾，saw 主奏往上顶
    id: 'night', root: 110.00, scale: [0, 2, 3, 7, 8], bpm: 148,
    leadKind: 'saw', leadWave: 'sawtooth', padGain: 0.10,
    drums: { kick: [0, 4, 6, 8, 12, 14], snare: [4, 12], hatOn: 1, hatAccent: [0, 2, 6, 10, 14] },
    bassPat: [0, null, 0, null, 0, 4, null, 0, 0, null, 0, null, 3, null, 4, null],
    leadPat: [
      [0, null, 2, null, 3, null, 2, 0, 4, null, 3, null, 2, null, 0, null],
      [4, 3, null, 2, null, 0, null, 2, 3, null, 4, null, 5, null, 4, 3],
      [0, null, 0, 2, null, 3, null, 4, null, 2, null, 0, null, 2, 3, null],
      [5, null, 4, null, 3, 4, null, 2, 3, null, 2, null, 0, 2, null, 0]
    ],
    extra: { kind: 'gong', steps: [0], barEvery: 4 }
  }
];

// ---------------------------------------------------------------------------
// 人声：共振峰（formant）合成
//
// 拳皇的"打击感"里有一半是人声——出招的那声吼、被打的闷哼、超必杀念的招名。
// 没有录音素材，但人声并不神秘：声门脉冲（声带）+ 几个窄带通（口腔/鼻腔的
// 共振峰）就能合成出可辨识的元音。关键在于三点，缺一条就不像人：
//   ① 起音极快（10ms 内到峰值）——慢一点就变成"朗读"而不是"喊"
//   ② 基频从高处下滑——喊叫的音高比说话高，且句尾必然掉下来
//   ③ 掺一点噪声当气声，嗓子"炸"的那点毛刺全靠它
// 每个角色给一组基频/共振峰缩放/粗糙度，六个人听起来就不是同一个人在吼。
// ---------------------------------------------------------------------------
const VOWEL_F = {
  a: [730, 1120, 2500],
  i: [300, 2280, 3000],
  u: [330, 860, 2280],
  e: [520, 1820, 2500],
  o: [560, 880, 2400],
  v: [320, 2100, 2900]   // ü
};

// 声母：爆破音是"砰"一下的瞬态，摩擦音是一小段高频噪声，响音是低沉的过渡
const ONSETS = {
  b: { k: 'burst', f: 380, d: 0.018, g: 0.55 },
  p: { k: 'burst', f: 560, d: 0.016, g: 0.6 },
  d: { k: 'burst', f: 1900, d: 0.014, g: 0.45 },
  t: { k: 'burst', f: 2700, d: 0.013, g: 0.5 },
  g: { k: 'burst', f: 900, d: 0.020, g: 0.45 },
  k: { k: 'burst', f: 2300, d: 0.016, g: 0.55 },
  h: { k: 'fric', f0: 1150, f1: 850, d: 0.055, g: 0.34 },
  f: { k: 'fric', f0: 4200, f1: 2500, d: 0.060, g: 0.24 },
  s: { k: 'fric', f0: 6200, f1: 5200, d: 0.070, g: 0.26 },
  sh: { k: 'fric', f0: 3000, f1: 2100, d: 0.070, g: 0.32 },
  x: { k: 'fric', f0: 4300, f1: 3000, d: 0.065, g: 0.28 },
  j: { k: 'fric', f0: 2600, f1: 2000, d: 0.050, g: 0.26 },
  q: { k: 'fric', f0: 2900, f1: 2200, d: 0.050, g: 0.28 },
  z: { k: 'fric', f0: 5600, f1: 4600, d: 0.060, g: 0.24 },
  c: { k: 'fric', f0: 6000, f1: 4800, d: 0.060, g: 0.24 },
  l: { k: 'sonor', f0: 270, d: 0.030, g: 0.34 },
  m: { k: 'sonor', f0: 230, d: 0.036, g: 0.38 },
  n: { k: 'sonor', f0: 270, d: 0.030, g: 0.34 },
  r: { k: 'sonor', f0: 310, d: 0.026, g: 0.30 }
};

// 韵母 → 元音序列。鼻音尾（n/ng）不做真正的鼻化，只用略带 u 的过渡近似，
// 反正战斗里没人会去分辨 zh 和 z 的区别，节奏对就够了。
const FINAL_V = {
  a: ['a'], o: ['o'], e: ['e'], i: ['i'], u: ['u'], v: ['v'],
  ai: ['a', 'i'], ei: ['e', 'i'], ao: ['a', 'u'], ou: ['o', 'u'],
  an: ['a'], ang: ['a'], en: ['e'], eng: ['e'], ong: ['o'], on: ['o'],
  in: ['i'], ing: ['i'], un: ['u'], er: ['e'], '': ['e'],
  ia: ['i', 'a'], ie: ['i', 'e'], iao: ['i', 'a', 'u'], iu: ['i', 'o', 'u'],
  ian: ['i', 'e'], iang: ['i', 'a'], iong: ['i', 'o'],
  ua: ['u', 'a'], uo: ['u', 'o'], uai: ['u', 'a', 'i'], ui: ['u', 'e', 'i'],
  uan: ['u', 'a'], uang: ['u', 'a'], ue: ['v', 'e'], ve: ['v', 'e'],
  IONG: ['i', 'o']
};

// 每个角色的声线。只改音高会听起来像"同一个人换了速度"，所以这里拆成一组参数：
//   f0   基频（低=厚重，高=清亮）      fm   共振峰缩放（小=口腔大、听着壮）
//   rough 粗糙度（声带摩擦）            rate 语速（<1 拖长，>1 赶）
//   breath 气声量（高手轻功型气声多）    vib  颤音速率
//   growl 低八度方波比重（厚嗓子的"喉音"）
//   vow  起手元音（口型习惯）            tail 句尾滑向（>1 往上挑，<1 往下沉）
const CHAR_VOICE = {
  longying: { f0: 142, fm: 1.00, rough: 0.10, rate: 1.00, breath: 0.9, vib: 5.4, growl: 0.22, vow: 'e', tail: 0.82 },
  tiesha:   { f0: 104, fm: 0.88, rough: 0.34, rate: 0.84, breath: 0.6, vib: 4.6, growl: 0.44, vow: 'o', tail: 0.74 },
  baihe:    { f0: 196, fm: 1.18, rough: 0.05, rate: 1.12, breath: 1.9, vib: 6.2, growl: 0.12, vow: 'i', tail: 1.16 },
  zuixian:  { f0: 126, fm: 1.03, rough: 0.22, rate: 0.90, breath: 1.3, vib: 6.9, growl: 0.26, vow: 'a', tail: 0.54 },
  xiewei:   { f0: 168, fm: 1.08, rough: 0.16, rate: 1.06, breath: 1.1, vib: 5.8, growl: 0.18, vow: 'e', tail: 1.10 },
  shiseng:  { f0: 90,  fm: 0.84, rough: 0.42, rate: 0.74, breath: 0.5, vib: 4.2, growl: 0.54, vow: 'o', tail: 0.68 }
};

// 招名拼音。不靠字典，直接写死——二十来个招名，硬编码比引入拼音库划算得多。
const MOVE_PY = {
  '龙吟波': 'long yin bo', '升龙掌': 'sheng long zhang', '双龙戏珠': 'shuang long xi zhu',
  '崩山拳': 'beng shan quan', '罗汉震': 'luo han zhen', '万佛朝宗': 'wan fo chao zong',
  '鹤羽飞': 'he yu fei', '白鹤亮翅': 'bai he liang chi', '千鹤归巢': 'qian he gui chao',
  '醉步闪': 'zui bu shan', '醉仙倒': 'zui xian dao', '八仙过海': 'ba xian guo hai',
  '蝎尾刺': 'xie wei ci', '旋风腿': 'xuan feng tui', '百足天罡': 'bai zu tian gang',
  '金钟罩': 'jin zhong zhao', '大洪拳': 'da hong quan', '金刚怒目': 'jin gang nu mu',
  '闪身': 'shan shen', '崩防撞': 'beng fang zhuang'
};

function splitPinyin(s) {
  let ini = '';
  let fin = s;
  const two = ['zh', 'ch', 'sh'];
  if (two.includes(s.slice(0, 2))) { ini = s.slice(0, 2); fin = s.slice(2); }
  else if ('bpmfdtnlgkhjqxrzcs'.includes(s[0])) { ini = s[0]; fin = s.slice(1); }
  else if (s[0] === 'y') {
    // yi/ying → i/ing，yao → iao
    fin = s.slice(1);
    if (fin[0] === 'u') { ini = ''; fin = 'v' + fin.slice(1); }
    else if (fin[0] !== 'i') fin = 'i' + fin;
    else fin = fin.slice(1) || 'i';
  } else if (s[0] === 'w') {
    fin = s.slice(1);
    if (fin[0] !== 'u') fin = 'u' + fin;
  }
  return { ini, fin };
}

export class AudioEngine {
  constructor(ctx) {
    this.ctx = ctx || null;
    this.enabled = true;
    this.built = false;
    this.reverbOn = true;
    // BGM 调度
    this.bgmTimer = null;
    this.nextStep = 0;
    this.stepIdx = 0;
    this.intensity = 0;
    this.crowdSrc = null;
    this.crowdGain = null;
    this.crowdLfo = null;
    this._lastShoutAt = 0;
    if (this.ctx) this._build();
  }

  init() {
    if (this.ctx) { if (!this.built) this._build(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    try { this.ctx = new AC({ latencyHint: 'interactive' }); }
    catch (e) { this.enabled = false; return; }
    this._build();
  }

  _build() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.built = true;

    // 总线：master -> 压缩 -> 补增益 -> 限幅 -> 输出。
    // 用户反馈"声音太弱"，根因是这套链只压不补：峰值被压下去，平均响度也跟着掉。
    // 街机音效都是重压缩 + 补增益，听着才"顶"。压缩比拉高、阈值压深，再用 makeup
    // 把整体提回来，最后加一级限幅兜底，绝不顶到 1.0 削波。
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -27;
    this.comp.knee.value = 8;
    this.comp.ratio.value = 10;
    this.comp.attack.value = 0.001;
    this.comp.release.value = 0.10;

    this.master = ctx.createGain();
    this.master.gain.value = 1.0;

    this.makeup = ctx.createGain();
    this.makeup.gain.value = 2.00;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -2.6;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.06;

    this.master.connect(this.comp);
    this.comp.connect(this.makeup);
    this.makeup.connect(this.limiter);
    this.limiter.connect(ctx.destination);

    // 卷积混响：程序生成脉冲响应，不需要外部音频文件
    this.reverb = ctx.createConvolver();
    try { this.reverb.buffer = this._impulse(1.7, 2.8); } catch (e) { this.reverbOn = false; }
    this.revSend = ctx.createGain(); this.revSend.gain.value = 1;
    this.revOut = ctx.createGain(); this.revOut.gain.value = 0.30;
    this.revSend.connect(this.reverb);
    this.reverb.connect(this.revOut);
    this.revOut.connect(this.master);

    this.sfx = ctx.createGain(); this.sfx.gain.value = 1.15; this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.gain.value = 0.175; this.music.connect(this.master);
    // 人声单独一条总线：要能压过打击音（人声是"主角"），混响比音效少，
    // 贴耳才像是自己吼出来的，而不是从远处飘过来。
    this.voice = ctx.createGain(); this.voice.gain.value = 1.0; this.voice.connect(this.master);
    const vRev = ctx.createGain(); vRev.gain.value = 0.12;
    this.voice.connect(vRev); vRev.connect(this.revSend);

    this.noiseBuf = this._noiseBuffer(2);
  }

  _noiseBuffer(sec) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _impulse(sec, decay) {
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(sr * sec);
    const buf = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        // 一阶低通让混响尾部偏暗，比纯白噪声自然
        lp += ((Math.random() * 2 - 1) - lp) * 0.55;
        d[i] = lp * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume();
  }

  setEnabled(v) {
    this.enabled = v;
    if (this.master) this.master.gain.value = v ? 1.0 : 0;
  }

  // ---------- 底层发声单元 ----------
  // 所有发声函数都显式接收起始时间 t，便于离线渲染测试与精确对齐节拍
  _dest(pan, rev, bus) {
    const ctx = this.ctx;
    let out = bus || this.sfx;
    const g = ctx.createGain();
    if (pan != null && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      p.connect(out);
      out = p;
    }
    g.connect(out);
    if (rev && this.reverbOn) {
      const s = ctx.createGain(); s.gain.value = rev;
      g.connect(s); s.connect(this.revSend);
    }
    return g;
  }

  _tone(t, o) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(1, o.f0), t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + (o.sweep || o.dur));
    if (o.detune) osc.detune.setValueAtTime(o.detune, t);
    const g = ctx.createGain();
    const atk = o.atk == null ? 0.004 : o.atk;
    const peak = o.gain == null ? 0.4 : o.gain;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0006, t + o.dur);
    let node = osc;
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = o.lpQ == null ? 0.9 : o.lpQ;
      f.frequency.setValueAtTime(o.lp, t);
      if (o.lp1) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.lp1), t + o.dur);
      osc.connect(f); node = f;
    }
    node.connect(g); g.connect(o.dest);
    osc.start(t); osc.stop(t + o.dur + 0.02);
  }

  _noise(t, dur, o) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = o.rate || (0.85 + Math.random() * 0.35);
    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.Q.value = o.q == null ? 1 : o.q;
    f.frequency.setValueAtTime(Math.max(20, o.f0), t);
    if (o.f1 && o.f1 !== o.f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + (o.sweep || dur));
    const g = ctx.createGain();
    const atk = o.atk == null ? 0.003 : o.atk;
    const peak = o.gain == null ? 0.4 : o.gain;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0006, t + dur);
    src.connect(f); f.connect(g); g.connect(o.dest);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.03);
  }

  // 金属/碎裂泛音：几个不协和方波叠在一起衰减
  _metal(t, freqs, dur, gain, dest) {
    for (let i = 0; i < freqs.length; i++) {
      this._tone(t + i * 0.002, { type: 'square', f0: freqs[i], dur: dur * (1 - i * 0.15), gain: gain / (1 + i * 0.8), dest });
    }
  }

  // ---------- 人声 ----------
  _voiceDest(pan) {
    const ctx = this.ctx;
    if (pan != null && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      p.connect(this.voice);
      return p;
    }
    return this.voice;
  }

  // 声母：爆破音是"砰"的瞬态，摩擦音是一小段高频噪声，响音是低沉的过渡
  _onset(t, ini, v, dest, mul) {
    const o = ONSETS[ini];
    if (!o) return 0;
    const g = (o.g || 0.3) * (mul == null ? 1 : mul);
    if (o.k === 'burst') {
      this._noise(t, o.d, { filter: 'bandpass', f0: o.f, q: 1.7, gain: g, dest, rate: 0.9 });
      this._tone(t, { type: 'sine', f0: o.f * 0.5, f1: o.f * 0.26, dur: o.d * 2.2, gain: g * 0.55, dest });
      return o.d;
    }
    if (o.k === 'fric') {
      this._noise(t, o.d, { filter: 'bandpass', f0: o.f0, f1: o.f1, q: 1.1, gain: g * 0.9, dest, atk: 0.004 });
      return o.d;
    }
    this._tone(t, { type: 'sawtooth', f0: o.f0, dur: o.d, gain: g * 0.35, atk: 0.004, lp: 1800, dest });
    return o.d;
  }

  // 一个音节 = 声门脉冲 + 三个共振峰 + 气声
  _syllable(t, syl, v, dest, durScale) {
    const ctx = this.ctx;
    const dur = Math.max(0.05, syl.dur * (durScale || 1));
    const f0a = v.f0 * (syl.tone || 1) * 1.08;
    const f0b = Math.max(45, f0a * (syl.fall == null ? 0.84 : syl.fall));
    const v1 = VOWEL_F[syl.v] || VOWEL_F.a;
    const v2 = VOWEL_F[syl.v2 || syl.v] || v1;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(1, t + 0.012);
    env.gain.setValueAtTime(1, t + dur * 0.5);
    env.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    env.connect(dest);

    const src = ctx.createGain();
    src.gain.value = 1;

    // 声带：锯齿基频 + 低八度方波，声音才不"电子"
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0a, t);
    osc.frequency.exponentialRampToValueAtTime(f0b, t + dur);
    osc.connect(src);
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.setValueAtTime(f0a * 0.5, t);
    osc2.frequency.exponentialRampToValueAtTime(f0b * 0.5, t + dur);
    const g2 = ctx.createGain(); g2.gain.value = v.growl == null ? 0.22 : v.growl;
    osc2.connect(g2); g2.connect(src);

    // 颤音：喊到最后嗓子会抖。抖得多快也是一个人的特征——石僧稳，醉仙晃。
    const vib = ctx.createOscillator();
    vib.frequency.value = (v.vib || 5.4) + Math.random() * 1.2;
    const vibG = ctx.createGain(); vibG.gain.value = f0a * 0.02;
    vib.connect(vibG); vibG.connect(osc.frequency);

    // 气声：没有这层，人声会像电子琴
    const br = ctx.createBufferSource();
    br.buffer = this.noiseBuf;
    const brf = ctx.createBiquadFilter();
    brf.type = 'bandpass'; brf.frequency.value = 1700; brf.Q.value = 0.6;
    const brg = ctx.createGain(); brg.gain.value = (0.05 + v.rough * 0.2) * (v.breath == null ? 1 : v.breath);
    br.connect(brf); brf.connect(brg); brg.connect(src);

    // 三个共振峰
    const mix = ctx.createGain();
    const fg = [1.0, 0.66, 0.34];
    const fq = [8, 10, 12];
    for (let i = 0; i < 3; i++) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = fq[i];
      f.frequency.setValueAtTime(Math.max(80, v1[i] * v.fm), t);
      if (v2[i] !== v1[i]) f.frequency.exponentialRampToValueAtTime(Math.max(80, v2[i] * v.fm), t + dur * 0.85);
      const g = ctx.createGain(); g.gain.value = fg[i];
      src.connect(f); f.connect(g); g.connect(mix);
    }
    // 高频一点点"亮"，喊声才扎得进混音；6k 以上砍掉，免得齿音刺耳
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 3400;
    const hg = ctx.createGain(); hg.gain.value = 0.12;
    src.connect(hp); hp.connect(hg); hg.connect(mix);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 5600 + v.rough * 2400;
    mix.connect(lp); lp.connect(env);

    osc.start(t); osc.stop(t + dur + 0.05);
    osc2.start(t); osc2.stop(t + dur + 0.05);
    vib.start(t); vib.stop(t + dur + 0.05);
    br.start(t, Math.random() * 1.2); br.stop(t + dur + 0.05);
  }

  // 一口气喊出几个字（招名 / FIGHT / 惨叫）
  _phrase(t, text, v, dest, opt) {
    const o = opt || {};
    const words = String(text).split(/\s+/).filter(Boolean);
    let at = t;
    for (let i = 0; i < words.length; i++) {
      const { ini, fin } = splitPinyin(words[i]);
      const vs = FINAL_V[fin] || FINAL_V.a;
      const last = i === words.length - 1;
      // 语速按角色走：石僧一个字一个字往外吐，白鹤一句赶着喊完
      const base = (last ? 0.19 : 0.125) * (o.slow || 1) / (v.rate || 1);
      this._onset(at, ini, v, dest, 0.8);
      this._syllable(at + 0.014, {
        v: vs[0], v2: vs[1] || vs[0], dur: base - 0.008,
        tone: last ? 0.90 : 1.08,
        // 句尾方向也是性格：白鹤往上挑，石僧/醉仙往下沉
        fall: last ? (v.tail == null ? 0.70 : v.tail) : 0.93
      }, v, dest, 1);
      at += base * 0.93;
    }
    return at - t;
  }

  // 人声总入口。kind: light/heavy/hurt/special/super/ko/fight/win/dodge
  shout(kind, opts) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx || !this.built) return;
    const o = opts || {};
    const v = CHAR_VOICE[o.charId] || CHAR_VOICE.longying;
    const now = this.ctx.currentTime;
    const t = (o.when != null ? o.when : now) + 0.004;
    const d = this._voiceDest(o.pan);
    const vol = o.vol == null ? 1 : o.vol;

    // 轻击的呼喝限流：连打时每一下都喊会糊成一片噪音
    if (kind === 'light' || kind === 'heavy') {
      if (this._lastShoutAt && now - this._lastShoutAt < 0.11) return;
      this._lastShoutAt = now;
    }

    if (kind === 'light') {
      const g = this.ctx.createGain(); g.gain.value = 0.40 * vol; g.connect(d);
      this._onset(t, 'h', v, g, 0.6);
      // 起手元音跟着口型走：铁砂/石僧是"喝"，白鹤/龙影是"嘿"
      this._syllable(t + 0.02, { v: v.vow || 'e', v2: v.vow === 'i' ? 'e' : 'i', dur: 0.13, tone: 1.20, fall: 0.86 }, v, g);
    } else if (kind === 'heavy') {
      const g = this.ctx.createGain(); g.gain.value = 0.62 * vol; g.connect(d);
      this._onset(t, 'h', v, g, 0.9);
      // 重击一定是张口的大元音，收在低处——只有频率低的人才压得住这一声
      this._syllable(t + 0.02, { v: v.vow === 'i' ? 'a' : (v.vow || 'a'), v2: 'a', dur: 0.24, tone: 1.22, fall: 0.66 }, v, g);
    } else if (kind === 'hurt') {
      const g = this.ctx.createGain(); g.gain.value = 0.58 * vol; g.connect(d);
      this._syllable(t, { v: 'e', v2: v.vow || 'a', dur: 0.22, tone: 1.05, fall: 0.55 }, v, g);
      this._noise(t, 0.16, { filter: 'bandpass', f0: 640, f1: 320, q: 1.4, gain: 0.12 * vol, dest: g });
    } else if (kind === 'special') {
      const py = MOVE_PY[o.name];
      const g = this.ctx.createGain(); g.gain.value = 0.9 * vol; g.connect(d);
      if (py) this._phrase(t, py, v, g, { slow: 0.95 });
      else this._syllable(t, { v: 'a', dur: 0.3, tone: 1.2, fall: 0.7 }, v, g);
    } else if (kind === 'super') {
      const py = MOVE_PY[o.name];
      const g = this.ctx.createGain(); g.gain.value = 1.0 * vol; g.connect(d);
      this._onset(t - 0.04 > 0 ? t - 0.04 : t, 'h', v, g, 1.2);
      if (py) this._phrase(t, py, v, g, { slow: 1.3 });
      else this._syllable(t, { v: 'a', dur: 0.5, tone: 1.25, fall: 0.6 }, v, g);
      this._noise(t, 0.5, { filter: 'bandpass', f0: 900, f1: 2600, q: 0.8, atk: 0.05, gain: 0.1 * vol, dest: g });
    } else if (kind === 'ko') {
      const g = this.ctx.createGain(); g.gain.value = 0.95 * vol; g.connect(d);
      this._syllable(t, { v: 'a', v2: 'a', dur: 0.42, tone: 1.15, fall: 0.5 }, v, g);
      this._syllable(t + 0.36, { v: 'o', v2: 'u', dur: 0.8, tone: 0.95, fall: 0.42 }, v, g);
    } else if (kind === 'win') {
      const g = this.ctx.createGain(); g.gain.value = 0.85 * vol; g.connect(d);
      this._onset(t, 'h', v, g, 1);
      this._syllable(t + 0.02, { v: v.vow === 'o' ? 'a' : (v.vow || 'a'), v2: 'i', dur: 0.36, tone: 1.12, fall: 1.25 }, v, g);
    } else if (kind === 'fight') {
      const g = this.ctx.createGain(); g.gain.value = 0.95 * vol; g.connect(d);
      this._onset(t, 'f', v, g, 1.1);
      this._syllable(t + 0.04, { v: v.vow === 'i' ? 'e' : (v.vow || 'a'), v2: 'i', dur: 0.34, tone: 1.06, fall: 0.74 }, v, g);
      this._noise(t + 0.33, 0.05, { filter: 'highpass', f0: 2800, gain: 0.24 * vol, dest: g });
    } else if (kind === 'dodge') {
      const g = this.ctx.createGain(); g.gain.value = 0.55 * vol; g.connect(d);
      this._noise(t, 0.18, { filter: 'bandpass', f0: 1600, f1: 480, q: 0.9, atk: 0.01, gain: 0.34 * vol, dest: g });
    }
  }

  // ---------- 音效 ----------
  play(name, opts) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx || !this.built) return;
    const o = opts || {};
    const t = (o.when != null ? o.when : this.ctx.currentTime) + 0.001;
    const pan = o.pan;
    const v = o.vol == null ? 1 : o.vol;
    const pt = o.pitch || 1;             // 音高倍率，用于区分轻重与随机制造微差
    const rnd = 0.94 + Math.random() * 0.12;

    if (name === 'hit' || name === 'hitHeavy') {
      const heavy = name === 'hitHeavy';
      const d = this._dest(pan, heavy ? 0.16 : 0.10);
      // ① 低频冲击
      this._tone(t, { type: 'sine', f0: (heavy ? 165 : 205) * pt * rnd, f1: heavy ? 36 : 52, dur: heavy ? 0.26 : 0.13, gain: (heavy ? 1.18 : 0.95) * v, atk: 0.002, dest: d });
      if (heavy) this._tone(t, { type: 'sine', f0: 64 * pt, f1: 28, dur: 0.34, gain: 0.55 * v, atk: 0.004, dest: d });
      // ② 中频碎裂
      this._noise(t, heavy ? 0.19 : 0.10, { filter: 'bandpass', f0: 1900 * pt, f1: heavy ? 520 : 900, q: 0.85, gain: (heavy ? 0.66 : 0.52) * v, dest: d });
      // ③ 高频脆点
      this._noise(t, 0.035, { filter: 'highpass', f0: 4800, q: 0.7, gain: (heavy ? 0.26 : 0.2) * v, dest: d });
      // 拳头破风的一点点"啪"，让瞬间更靠前
      this._tone(t, { type: 'triangle', f0: 430 * pt, f1: 150, dur: 0.05, gain: 0.2 * v, dest: d });

    } else if (name === 'superHit' || name === 'super') {
      const d = this._dest(pan, 0.34);
      this._tone(t, { type: 'sine', f0: 120, f1: 24, dur: 0.9, gain: 1.0 * v, atk: 0.002, dest: d });
      this._tone(t + 0.01, { type: 'sine', f0: 58, f1: 22, dur: 1.1, gain: 0.6 * v, dest: d });
      this._noise(t, 0.55, { filter: 'lowpass', f0: 1600, f1: 180, q: 0.8, gain: 0.5 * v, dest: d });
      this._noise(t, 0.2, { filter: 'bandpass', f0: 2600, f1: 1100, q: 1.1, gain: 0.34 * v, dest: d });
      this._metal(t, [330, 470, 690], 0.35, 0.07 * v, d);
      this.duckMusic(0.75);

    } else if (name === 'block') {
      const d = this._dest(pan, 0.14);
      this._metal(t, [720 * rnd, 1080 * rnd, 1560 * rnd], 0.09, 0.30 * v, d);
      this._noise(t, 0.08, { filter: 'bandpass', f0: 2800, q: 1.4, gain: 0.42 * v, dest: d });
      this._noise(t, 0.025, { filter: 'highpass', f0: 5200, gain: 0.24 * v, dest: d });
      this._tone(t, { type: 'sine', f0: 130 * pt, f1: 62, dur: 0.08, gain: 0.3 * v, dest: d });

    } else if (name === 'swing') {
      const heavy = !!(o && o.heavy);
      const d = this._dest(pan, 0.08);
      this._noise(t, heavy ? 0.20 : 0.14, { filter: 'bandpass', f0: (heavy ? 360 : 620) * pt, f1: (heavy ? 1500 : 2400) * pt, q: 1.7, atk: 0.012, gain: (heavy ? 0.62 : 0.54) * v, dest: d });
      this._noise(t + 0.03, 0.09, { filter: 'highpass', f0: 3400, gain: 0.22 * v, dest: d });

    } else if (name === 'special') {
      const d = this._dest(pan, 0.22);
      this._tone(t, { type: 'sawtooth', f0: 220 * pt, f1: 900 * pt, dur: 0.34, gain: 0.42 * v, atk: 0.01, lp: 1400, lp1: 5200, dest: d });
      this._noise(t, 0.3, { filter: 'bandpass', f0: 700, f1: 2600, q: 1.2, atk: 0.02, gain: 0.44 * v, dest: d });

    } else if (name === 'superFlash') {
      const d = this._dest(pan, 0.3);
      this._tone(t, { type: 'sawtooth', f0: 70, f1: 1700, dur: 0.62, gain: 0.5 * v, atk: 0.05, lp: 500, lp1: 7000, dest: d });
      this._noise(t, 0.6, { filter: 'bandpass', f0: 400, f1: 4200, q: 0.9, atk: 0.1, gain: 0.36 * v, dest: d });
      // 收尾一下钟，把"启动完成"钉住
      this._gong(t + 0.42, 0.9, 0.3 * v, d);
      this.duckMusic(0.9);

    } else if (name === 'ko') {
      const d = this._dest(pan, 0.4);
      this._tone(t, { type: 'sine', f0: 78, f1: 22, dur: 1.0, gain: 0.9 * v, atk: 0.002, dest: d });
      this._gong(t + 0.02, 1.9, 0.5 * v, d);
      this._noise(t, 0.7, { filter: 'lowpass', f0: 900, f1: 120, q: 0.7, gain: 0.34 * v, dest: d });
      this.crowdSwell(t + 0.1, 1.4, 0.16 * v);

    } else if (name === 'fight' || name === 'roundStart') {
      const d = this._dest(pan, 0.3);
      // 短促上冲 + 钟声，比单纯两个方波"滴"的要像开场
      this._tone(t, { type: 'sawtooth', f0: 180, f1: 1200, dur: 0.26, gain: 0.16 * v, atk: 0.02, lp: 900, lp1: 6000, dest: d });
      this._bell(t + (name === 'fight' ? 0.2 : 0.06), 1.1, 0.34 * v, d);
      if (name === 'fight') this.crowdSwell(t + 0.15, 1.6, 0.14 * v);

    } else if (name === 'roundEnd') {
      const d = this._dest(pan, 0.32);
      this._gong(t, 1.2, 0.34 * v, d);
      this._tone(t, { type: 'sine', f0: 90, f1: 30, dur: 0.6, gain: 0.4 * v, dest: d });

    } else if (name === 'jump') {
      const d = this._dest(pan, 0.06);
      this._noise(t, 0.13, { filter: 'bandpass', f0: 320 * pt, f1: 900, q: 1.3, atk: 0.01, gain: 0.5 * v, dest: d });
      this._tone(t, { type: 'sine', f0: 260, f1: 520, dur: 0.1, gain: 0.12 * v, atk: 0.008, dest: d });

    } else if (name === 'land') {
      const d = this._dest(pan, 0.08);
      this._tone(t, { type: 'sine', f0: 110, f1: 42, dur: 0.16, gain: 0.42 * v, dest: d });
      this._noise(t, 0.12, { filter: 'highpass', f0: 2200, gain: 0.3 * v, dest: d });

    } else if (name === 'dash' || name === 'blink') {
      const d = this._dest(pan, 0.2);
      this._tone(t, { type: 'sine', f0: 1300 * pt, f1: 300, dur: 0.22, gain: 0.26 * v, dest: d });
      this._noise(t, 0.18, { filter: 'bandpass', f0: 2200, f1: 700, q: 1.6, gain: 0.3 * v, dest: d });

    } else if (name === 'armor' || name === 'armorHit') {
      const d = this._dest(pan, 0.16);
      this._metal(t, [420, 630, 880], 0.22, 0.16 * v, d);
      this._tone(t, { type: 'sine', f0: 150, f1: 70, dur: 0.12, gain: 0.3 * v, dest: d });

    } else if (name === 'projectile') {
      const d = this._dest(pan, 0.24);
      this._tone(t, { type: 'sawtooth', f0: 180, f1: 60, dur: 0.45, gain: 0.42 * v, lp: 800, dest: d });
      this._noise(t, 0.4, { filter: 'bandpass', f0: 1400, f1: 400, q: 1.2, gain: 0.4 * v, dest: d });

    } else if (name === 'ui') {
      const d = this._dest(pan, 0.05);
      this._tone(t, { type: 'triangle', f0: 660, f1: 880, dur: 0.06, gain: 0.16 * v, dest: d });
      this._noise(t, 0.02, { filter: 'highpass', f0: 4000, gain: 0.1 * v, dest: d });

    } else if (name === 'count') {
      const d = this._dest(pan, 0.18);
      this._bell(t, 0.5, 0.2 * v, d);
    }
  }

  // 钟：几个泛音叠加 + 短混响，比单正弦像"寺庙铜钟"
  _bell(t, dur, gain, dest) {
    const parts = [[880, 1], [1320, 0.55], [1760, 0.34], [2640, 0.18]];
    for (const [f, g] of parts) {
      this._tone(t, { type: 'sine', f0: f, dur: dur * (0.6 + g * 0.5), gain: gain * g, atk: 0.002, dest });
    }
  }

  // 大锣：低频主体 + 略微失谐的第二层，尾巴长
  _gong(t, dur, gain, dest) {
    this._tone(t, { type: 'sine', f0: 138, f1: 128, dur, gain, atk: 0.006, dest });
    this._tone(t, { type: 'sine', f0: 207, f1: 196, dur: dur * 0.8, gain: gain * 0.5, atk: 0.008, dest });
    this._tone(t, { type: 'triangle', f0: 312, f1: 300, dur: dur * 0.55, gain: gain * 0.28, atk: 0.01, dest });
    this._noise(t, dur * 0.35, { filter: 'bandpass', f0: 1600, f1: 700, q: 0.7, gain: gain * 0.22, dest });
  }

  // 观众席的"喔——"，用带缓慢起振的带通噪声模拟，很便宜但很有效
  crowdSwell(t, dur, gain) {
    if (!this.ctx) return;
    const d = this._dest(0, 0.28);
    this._noise(t, dur, { filter: 'bandpass', f0: 900, f1: 600, q: 0.55, atk: dur * 0.45, gain, dest: d });
    this._noise(t + 0.05, dur * 0.8, { filter: 'bandpass', f0: 1500, f1: 1000, q: 0.7, atk: dur * 0.5, gain: gain * 0.5, dest: d });
  }

  // 超必杀时压低 BGM，让打击音独奏
  duckMusic(sec) {
    if (!this.music || !this.ctx) return;
    const g = this.music.gain, t = this.ctx.currentTime;
    try {
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0.045, t + 0.06);
      g.linearRampToValueAtTime(0.175, t + 0.06 + sec);
    } catch (e) { /* 离线上下文或旧浏览器忽略 */ }
  }

  // ---------- BGM ----------
  startBGM(stageIndex) {
    this.init();
    if (!this.ctx || !this.enabled || !this.built) return;
    this.stopBGM();
    this.musicDef = STAGE_MUSIC[(stageIndex | 0) % STAGE_MUSIC.length];
    this.stepDur = 60 / this.musicDef.bpm / 4;
    this.stepIdx = 0;
    this.nextIntensity = 0;
    this.nextStep = this.ctx.currentTime + 0.1;
    this._startCrowd();
    this.bgmTimer = setInterval(() => this._sched(), 25);
    this._sched();
  }

  // 血量告急时加花：更密的踩镲 + 低音升高八度，营造"最后关头"
  setIntensity(v) {
    this.intensity = v | 0;
  }

  _sched() {
    if (!this.ctx || !this.built || !this.musicDef) return;
    const horizon = this.ctx.currentTime + 0.2;
    // 标签页被节流后回来，别一次性补上百个音符
    if (this.nextStep < this.ctx.currentTime - 0.5) this.nextStep = this.ctx.currentTime + 0.02;
    let guard = 0;
    while (this.nextStep < horizon && guard++ < 64) {
      this._step(this.stepIdx, this.nextStep);
      this.nextStep += this.stepDur;
      this.stepIdx++;
    }
  }

  _step(s, t0) {
    const m = this.musicDef;
    const i = s % 16;
    const barIdx = Math.floor(s / 16);
    const bar = barIdx % 4;
    const inten = this.intensity;
    // swing：奇数十六分往后拖一点，同一段谱子就"摇"起来了（酒肆那首用）
    const t = t0 + (m.swing && (s % 2) ? this.stepDur * m.swing : 0);
    const bassRoot = m.root / 2;
    const D = m.drums || {};

    // 鼓组：每首自己一套型，不再共用同一个 pattern
    if ((D.kick || []).indexOf(i) >= 0) this._kick(t, 1);
    if ((D.snare || []).indexOf(i) >= 0) this._snare(t, 0.9);
    if (i === 15 && bar % 2 === 1 && (D.snare || []).length) this._snare(t + this.stepDur * 0.5, 0.45);
    if (D.hatOn && i % D.hatOn === 0) this._hat(t, (D.hatAccent || []).indexOf(i) >= 0 ? 0.16 : 0.085);
    if (inten >= 2 && D.hatOn) this._hat(t + this.stepDur * 0.5, 0.06);

    // 低音：走根音-五度-八度的律动
    const bd = m.bassPat[i];
    if (bd != null) {
      const semi = m.scale[bd % m.scale.length] + (bd >= m.scale.length ? 12 : 0);
      const f = bassRoot * Math.pow(2, semi / 12) * (inten >= 2 ? 2 : 1);
      this._bass(t, f, this.stepDur * 1.6, 0.5);
    }

    // 主奏：音色由 leadKind 决定（拨弦 / 笛 / 铜管 / 锯齿）
    const leadRow = m.leadPat[bar] || [];
    const ld = leadRow[i];
    if (ld != null) {
      const semi = m.scale[ld % m.scale.length] + (ld >= m.scale.length ? 12 : 0);
      const f = m.root * Math.pow(2, semi / 12) * 2;
      const kind = m.leadKind || 'pluck';
      if (kind === 'flute') this._flute(t, f, this.stepDur * 2.6, 0.115);
      else if (kind === 'brass') this._brass(t, f, 0.12);
      else if (kind === 'saw') this._sawLead(t, f, 0.1);
      else this._pluck(t, f, m.leadWave);
    }

    // 长音铺底：每两小节换一次，避免整段只有点状音符
    if (i === 0 && bar % 2 === 0) {
      const f = m.root * Math.pow(2, (m.scale[bar] || 0) / 12);
      this._pad(t, f, this.stepDur * 30, (m.padGain || 0.09));
      this._pad(t, f * 1.5, this.stepDur * 30, (m.padGain || 0.09) * 0.55);
    }

    // 特色乐器：钟 / 铁砧 / 酒盏 / 小铃 / 锣
    const ex = m.extra;
    if (ex && barIdx % (ex.barEvery || 1) === 0 && ex.steps.indexOf(i) >= 0) {
      if (ex.kind === 'bell') this._bell(t, m.root * 0.5, 0.15);
      else if (ex.kind === 'anvil') this._anvil(t, 0.3);
      else if (ex.kind === 'ice') this._bell(t, m.root * 3, 0.05);
      else if (ex.kind === 'clink') this._clink(t, 0.15);
      else if (ex.kind === 'tin') this._bell(t, m.root * 4, 0.038);
      else if (ex.kind === 'gong') this._gong(t, 0.14);
    }
  }

  // 钟 / 磬：非谐和泛音列（1、2.76、5.4 倍），这是金属被敲响的物理特征
  _bell(t, f, g) {
    const d = this._dest(0, 0.42, this.music);
    for (const [mul, amp] of [[1, 1], [2.76, 0.42], [5.4, 0.2], [8.93, 0.09]]) {
      this._tone(t, { type: 'sine', f0: f * mul, dur: Math.max(0.3, 1.3 - mul * 0.06), gain: g * amp, atk: 0.002, dest: d });
    }
  }
  // 铁砧：高频金属噪声 + 两个非整数泛音，短促、硬
  _anvil(t, g) {
    const d = this._dest(0, 0.2, this.music);
    this._noise(t, 0.05, { filter: 'bandpass', f0: 3400, f1: 2100, q: 2.2, gain: g * 1.6, dest: d });
    this._tone(t, { type: 'sine', f0: 1180, f1: 880, dur: 0.17, gain: g * 0.34, dest: d });
    this._tone(t, { type: 'sine', f0: 1740, f1: 1320, dur: 0.1, gain: g * 0.18, dest: d });
  }
  // 笛：气声打头 + 正弦长音 + 高八度轻微泛音
  _flute(t, f, dur, g) {
    const d = this._dest(0, 0.3, this.music);
    this._noise(t, dur * 0.45, { filter: 'bandpass', f0: f * 2, q: 1.5, gain: g * 0.45, atk: dur * 0.2, dest: d });
    this._tone(t, { type: 'sine', f0: f, dur, gain: g, atk: dur * 0.16, dest: d });
    this._tone(t, { type: 'triangle', f0: f * 2.01, dur: dur * 0.7, gain: g * 0.14, atk: dur * 0.22, dest: d });
  }
  // 铜管式的短音：方波 + 低八度，硬起音
  _brass(t, f, g) {
    const d = this._dest(0, 0.16, this.music);
    this._tone(t, { type: 'square', f0: f, dur: 0.22, gain: g * 0.5, atk: 0.008, lp: 1600, lp1: 900, dest: d });
    this._tone(t, { type: 'sawtooth', f0: f / 2, dur: 0.2, gain: g * 0.3, atk: 0.01, lp: 700, dest: d });
  }
  // 夜擂的锯齿主奏：亮、顶，但用低通压掉刺耳的边
  _sawLead(t, f, g) {
    const d = this._dest(0, 0.2, this.music);
    this._tone(t, { type: 'sawtooth', f0: f, dur: 0.3, gain: g * 0.6, atk: 0.006, lp: 2600, lp1: 1500, dest: d });
    this._tone(t, { type: 'square', f0: f * 1.005, dur: 0.22, gain: g * 0.18, atk: 0.006, lp: 2000, dest: d });
  }
  // 酒盏相碰：极短的高频"叮"
  _clink(t, g) {
    const d = this._dest(0, 0.22, this.music);
    this._tone(t, { type: 'sine', f0: 2650, dur: 0.18, gain: g * 0.5, dest: d });
    this._tone(t, { type: 'sine', f0: 3950, dur: 0.12, gain: g * 0.24, dest: d });
    this._noise(t, 0.018, { filter: 'highpass', f0: 6200, gain: g * 0.35, dest: d });
  }
  // 锣：低频噪声轰鸣 + 长衰减，用在决胜局的段落开头
  _gong(t, g) {
    const d = this._dest(0, 0.5, this.music);
    this._noise(t, 1.6, { filter: 'bandpass', f0: 230, f1: 120, q: 0.8, gain: g * 0.85, atk: 0.012, dest: d });
    this._tone(t, { type: 'sine', f0: 92, dur: 1.8, gain: g * 0.45, atk: 0.008, dest: d });
    this._tone(t, { type: 'sine', f0: 247, dur: 1.1, gain: g * 0.18, atk: 0.012, dest: d });
  }

  _kick(t, g) {
    const d = this._dest(0, 0.05, this.music);
    this._tone(t, { type: 'sine', f0: 125, f1: 42, dur: 0.14, gain: 0.55 * g, atk: 0.002, dest: d });
  }
  _snare(t, g) {
    const d = this._dest(0, 0.18, this.music);
    this._noise(t, 0.1, { filter: 'bandpass', f0: 1900, q: 1.1, gain: 0.26 * g, dest: d });
    this._tone(t, { type: 'triangle', f0: 210, f1: 150, dur: 0.07, gain: 0.18 * g, dest: d });
  }
  _hat(t, g) {
    const d = this._dest(0, 0.04, this.music);
    this._noise(t, 0.035, { filter: 'highpass', f0: 7600, gain: g, dest: d });
  }
  _bass(t, f, dur, g) {
    const d = this._dest(0, 0.05, this.music);
    this._tone(t, { type: 'sawtooth', f0: f, dur, gain: g * 0.5, atk: 0.008, lp: 380, lp1: 220, dest: d });
    this._tone(t, { type: 'sine', f0: f / 2, dur: dur * 0.9, gain: g * 0.5, atk: 0.006, dest: d });
  }
  _pluck(t, f, wave) {
    const d = this._dest(0, 0.26, this.music);
    this._tone(t, { type: wave || 'triangle', f0: f, dur: 0.34, gain: 0.13, atk: 0.002, lp: 4200, lp1: 1400, dest: d });
    this._tone(t, { type: 'sine', f0: f * 2, dur: 0.18, gain: 0.045, dest: d });
  }
  _pad(t, f, dur, g) {
    const d = this._dest(0, 0.3, this.music);
    this._tone(t, { type: 'sawtooth', f0: f, dur, gain: g, atk: dur * 0.3, lp: 900, dest: d });
    this._tone(t, { type: 'sine', f0: f * 1.005, dur, gain: g * 0.6, atk: dur * 0.35, dest: d });
  }

  _startCrowd() {
    if (!this.ctx || !this.built) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.7;
      const g = this.ctx.createGain();
      g.gain.value = 0.028;
      // 极慢的起伏，听起来像远处的人声，而不是一条白噪声
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine'; lfo.frequency.value = 0.13;
      const lg = this.ctx.createGain(); lg.gain.value = 0.014;
      lfo.connect(lg); lg.connect(g.gain);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(); lfo.start();
      this.crowdSrc = src; this.crowdGain = g; this.crowdLfo = lfo;
    } catch (e) { /* 忽略 */ }
  }

  _stopCrowd() {
    try { if (this.crowdSrc) this.crowdSrc.stop(); } catch (e) {}
    try { if (this.crowdLfo) this.crowdLfo.stop(); } catch (e) {}
    this.crowdSrc = null; this.crowdLfo = null; this.crowdGain = null;
  }

  stopBGM() {
    if (this.bgmTimer) { clearInterval(this.bgmTimer); this.bgmTimer = null; }
    this._stopCrowd();
    this.musicDef = null;
  }
}
