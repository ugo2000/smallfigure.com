// Shared constants: input bits, stage, character data (used by both browser and Worker)

export const TICK = 1000 / 60;          // fixed step 16.666ms
export const STAGE_W = 1000;            // logical stage width
export const GROUND_Y = 470;            // foot baseline
export const ROUND_TIME = 99;           // seconds
export const MAX_HP = 1000;
export const MAX_METER = 100;
export const ROUNDS_TO_WIN = 2;

export const BTN = {
  LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8,
  LP: 16, HP: 32, LK: 64, HK: 128,
  SP: 256,   // special move
  DP: 512,   // dragon punch / reversal
  SUP: 1024  // super move
};

// Action names for the key-binding screen
export const ACTIONS = [
  { key: 'LEFT',  label: 'Move Left',   def: 'KeyA' },
  { key: 'RIGHT', label: 'Move Right',  def: 'KeyD' },
  { key: 'UP',    label: 'Jump',        def: 'KeyW' },
  { key: 'DOWN',  label: 'Crouch',      def: 'KeyS' },
  { key: 'LP',    label: 'Light Punch', def: 'KeyJ' },
  { key: 'HP',    label: 'Heavy Punch', def: 'KeyK' },
  { key: 'LK',    label: 'Light Kick',  def: 'KeyU' },
  { key: 'HK',    label: 'Heavy Kick',  def: 'KeyI' },
  { key: 'SP',    label: 'Special',     def: 'KeyL' },
  { key: 'DP',    label: 'Dragon Punch',def: 'KeyO' },
  { key: 'SUP',   label: 'Super Move',  def: 'KeyP' }
];

// key code -> bitmask
export function codeToBit(code, bindings) {
  for (const k in bindings) if (bindings[k] === code) return BTN[k] || 0;
  return 0;
}

// Characters: colors + stats + move names.
// `name`/`desc`/`specials` are internal keys; `en`/`artEn`/`descEn`/`specialsEn` are for display.
export const CHARACTERS = [
  {
    id: 'longying', name: '龙影', en: 'DRAGON SHADOW', art: '咏春 · 长拳',
    artEn: 'Wing Chun · Long Fist',
    portrait: '侠客', portraitEn: 'The Swordsman', sprite: '/assets/chars/longying.png', thumb: '/assets/chars/longying-thumb.png', faceRight: true,
    color: '#3fa9f5', accent: '#8fe3ff', dark: '#123a63', skin: '#f2c9a0',
    desc: '均衡型，以快打慢。龙吟波牵制，升龙掌反击。',
    descEn: 'A balanced fighter who beats slow with speed. Dragon Wave keeps foes at bay, Rising Palm punishes.',
    stats: { speed: 5, jump: 5, power: 5, reach: 5 },
    specials: { sp: '龙吟波', dp: '升龙掌', sup: '双龙戏珠' },
    specialsEn: { sp: 'Dragon Wave', dp: 'Rising Palm', sup: 'Twin Dragons' }
  },
  {
    id: 'tiesha', name: '铁砂', en: 'IRON PALM', art: '少林 · 铁砂掌',
    artEn: 'Shaolin · Iron Sand Palm',
    portrait: '武生', portraitEn: 'The Warrior', sprite: '/assets/chars/tiesha.png', thumb: '/assets/chars/tiesha-thumb.png', faceRight: true,
    color: '#e0483d', accent: '#ff9a6b', dark: '#6e1d1a', skin: '#e8b58d',
    desc: '重击型，一拳定胜负。崩山拳带护甲，硬吃轻攻击。',
    descEn: 'A heavy hitter who ends fights with one blow. Mountain Breaker grants armor and shrugs off light attacks.',
    stats: { speed: 3, jump: 4, power: 9, reach: 5 },
    specials: { sp: '崩山拳', dp: '罗汉震', sup: '万佛朝宗' },
    specialsEn: { sp: 'Mountain Breaker', dp: 'Arbor Shock', sup: 'Ten Thousand Buddhas' }
  },
  {
    id: 'baihe', name: '白鹤', en: 'WHITE CRANE', art: '白鹤拳 · 轻功',
    artEn: 'White Crane · Lightfoot',
    portrait: '诗人', portraitEn: 'The Poet', sprite: '/assets/chars/baihe.png', thumb: '/assets/chars/baihe-thumb.png', faceRight: false,
    color: '#7fe0c0', accent: '#e6fff2', dark: '#1c5c50', skin: '#f6d2ad',
    desc: '敏捷型，空中压制。鹤羽飞俯冲，亮翅卸力。',
    descEn: 'An agile aerial predator. Crane Feather dives in, Spread Wings turns momentum against the enemy.',
    stats: { speed: 8, jump: 8, power: 4, reach: 6 },
    specials: { sp: '鹤羽飞', dp: '白鹤亮翅', sup: '千鹤归巢' },
    specialsEn: { sp: 'Crane Feather', dp: 'Spread Wings', sup: 'Thousand Cranes' }
  },
  {
    id: 'zuixian', name: '醉仙', en: 'DRUNKEN IMMORTAL', art: '醉拳 · 迷踪步',
    artEn: 'Drunken Fist · Maze Step',
    portrait: '酒仙', portraitEn: 'The Drunkard', sprite: '/assets/chars/zuixian.png', thumb: '/assets/chars/zuixian-thumb.png', faceRight: true,
    color: '#b483e8', accent: '#e8cfff', dark: '#4a2a6e', skin: '#f0c5a0',
    desc: '诡异型，迷踪步闪身难测。醉步闪近身，醉仙倒奇袭。',
    descEn: 'Unpredictable and slippery. Drunk Step teleports close, Falling Immortal strikes from nowhere.',
    stats: { speed: 6, jump: 6, power: 6, reach: 4 },
    specials: { sp: '醉步闪', dp: '醉仙倒', sup: '八仙过海' },
    specialsEn: { sp: 'Drunk Step', dp: 'Falling Immortal', sup: 'Eight Immortals' }
  },
  {
    id: 'xiewei', name: '蝎尾', en: 'SCORPION TAIL', art: '蝎子功 · 腿法',
    artEn: 'Scorpion Art · Legwork',
    portrait: '猎人', portraitEn: 'The Hunter', sprite: '/assets/chars/xiewei.png', thumb: '/assets/chars/xiewei-thumb.png', faceRight: true,
    color: '#f0a030', accent: '#ffe08a', dark: '#7a4a08', skin: '#e9b98c',
    desc: '腿法专精，范围压制。蝎尾刺扫堂腿，旋风腿破防。',
    descEn: 'A legwork specialist with deadly reach. Scorpion Sting sweeps low, Whirlwind Kick breaks guards.',
    stats: { speed: 7, jump: 5, power: 6, reach: 8 },
    specials: { sp: '蝎尾刺', dp: '旋风腿', sup: '百足天罡' },
    specialsEn: { sp: 'Scorpion Sting', dp: 'Whirlwind Kick', sup: 'Centipede Ascendant' }
  },
  {
    id: 'shiseng', name: '石僧', en: 'STONE MONK', art: '少林 · 硬气功',
    artEn: 'Shaolin · Iron Body',
    portrait: '僧侣', portraitEn: 'The Monk', sprite: '/assets/chars/shiseng.png', thumb: '/assets/chars/shiseng-thumb.png', faceRight: true,
    color: '#d9c48a', accent: '#fff3c4', dark: '#6b5628', skin: '#dcae83',
    desc: '坦克型，金钟罩免疫飞行道具。近身大洪拳震飞一切。',
    descEn: 'A living tank. Golden Bell deflects projectiles, Grand Cannon Fist sends everything flying.',
    stats: { speed: 4, jump: 4, power: 8, reach: 5 },
    specials: { sp: '金钟罩', dp: '大洪拳', sup: '金刚怒目' },
    specialsEn: { sp: 'Golden Bell', dp: 'Grand Cannon Fist', sup: 'Vajra Wrath' }
  }
];

// 六座主场：顺序必须与 render.js 的 STAGES 数组完全一致（一座场一个主人）。
// 放在 shared 里是为了让选场是纯函数——两端算出来必须一样，也才好写单测。
export const STAGE_OWNERS = ['longying', 'tiesha', 'baihe', 'zuixian', 'xiewei', 'shiseng'];

// 这一局打哪座场：由双方角色决定，再按回合轮换。
// `round` 是 0 基回合号（第 1 回合传 0）——引擎自己那个 round 是从 1 开始的，调用方要先减一。
// 只吃 chars + round（快照里都有），所以 Host/Client 各算各的也不会不一致。
export function stageFor(charA, charB, round) {
  const idx = (id) => {
    const i = STAGE_OWNERS.indexOf(id);
    return i < 0 ? 0 : i;
  };
  const a = idx(charA), b = idx(charB);
  const n = STAGE_OWNERS.length;
  // 镜像对局两边同一座场就没得换，退到对角那座（晨钟↔酒肆 之类）
  const pool = a === b ? [a, (a + 3) % n] : [a, b];
  const r = Math.max(0, round | 0);
  if (r === 0) return pool[0];
  if (r === 1) return pool[1];
  // 决胜局：由两人组合决定，避免每对角色永远是同一个顺序
  return pool[(a * 7 + b * 3 + r) % 2];
}

export function charById(id) {
  return CHARACTERS.find(c => c.id === id) || CHARACTERS[0];
}

// Base moves (scaled by character stats). Internal names stay canonical for engine logic.
export function buildMoves(stats, sp) {
  const p = stats.power, r = stats.reach;
  const dmg = (base) => Math.round(base * (0.8 + p * 0.08));
  const reach = (base) => Math.round(base + (r - 5) * 4);
  return {
    lp:      { name: '轻拳', startup: 4, active: 3, recovery: 8,  dmg: dmg(34),  stun: 12, bstun: 6,  push: 5,  box: [reach(30), 82, 34, 16], meter: 6 },
    hp:      { name: '重拳', startup: 8, active: 4, recovery: 16, dmg: dmg(78),  stun: 20, bstun: 10, push: 12, box: [reach(34), 84, 44, 20], meter: 10 },
    lk:      { name: '轻脚', startup: 5, active: 3, recovery: 10, dmg: dmg(40),  stun: 13, bstun: 6,  push: 6,  box: [reach(32), 96, 38, 14], meter: 7 },
    hk:      { name: '重脚', startup: 9, active: 5, recovery: 18, dmg: dmg(90),  stun: 22, bstun: 12, push: 16, box: [reach(38), 98, 48, 18], meter: 12 },
    clp:     { name: '蹲轻拳', startup: 4, active: 3, recovery: 8,  dmg: dmg(30), stun: 11, bstun: 6,  push: 4,  box: [reach(28), 102, 32, 14], meter: 6 },
    chp:     { name: '蹲重拳', startup: 7, active: 4, recovery: 15, dmg: dmg(70), stun: 18, bstun: 10, push: 10, box: [reach(32), 104, 42, 18], meter: 10, launch: true },
    clk:     { name: '蹲轻脚', startup: 4, active: 3, recovery: 9,  dmg: dmg(26), stun: 10, bstun: 5,  push: 4,  box: [reach(30), 112, 36, 12], meter: 6 },
    chk:     { name: '扫堂腿', startup: 8, active: 5, recovery: 17, dmg: dmg(66), stun: 20, bstun: 10, push: 9,  box: [reach(40), 116, 52, 14], meter: 11, knockdown: true },
    jlp:     { name: '跳轻拳', startup: 3, active: 4, recovery: 6,  dmg: dmg(38), stun: 12, bstun: 6,  push: 5,  box: [reach(28), 60, 34, 20], meter: 6 },
    jhp:     { name: '跳重拳', startup: 5, active: 5, recovery: 10, dmg: dmg(74), stun: 18, bstun: 9,  push: 11, box: [reach(32), 58, 44, 26], meter: 10 },
    jlk:     { name: '跳轻脚', startup: 3, active: 4, recovery: 7,  dmg: dmg(36), stun: 12, bstun: 6,  push: 5,  box: [reach(28), 76, 34, 20], meter: 6 },
    jhk:     { name: '跳重脚', startup: 5, active: 5, recovery: 11, dmg: dmg(72), stun: 18, bstun: 9,  push: 11, box: [reach(32), 74, 46, 26], meter: 10 },
    // Special (SP)
    sp:      { name: sp.sp, startup: 12, active: 6, recovery: 24, dmg: dmg(130), stun: 26, bstun: 14, push: 22, box: [reach(48), 84, 58, 26], meter: -30, special: true, knockdown: true },
    // Dragon punch (DP): invincible frames, anti-air
    dp:      { name: sp.dp, startup: 6, active: 10, recovery: 26, dmg: dmg(150), stun: 30, bstun: 16, push: 26, box: [reach(30), 20, 46, 90], meter: -30, special: true, invuln: [0, 12], knockdown: true },
    // Super
    sup:     { name: sp.sup, startup: 10, active: 14, recovery: 36, dmg: dmg(320), stun: 40, bstun: 24, push: 40, box: [reach(56), 60, 80, 70], meter: -100, special: true, super: true, invuln: [0, 14], knockdown: true },
    // 旋风腿（通用）：↓↙← + 脚。多段命中，整个人绕胯转一圈，靠旋转连踢压制。
    // hits/hitGap 让同一招在 active 期间按间隔重复命中，打起来才有「连环踢」的密度。
    spin:    { name: '旋风腿', startup: 6, active: 14, recovery: 20, dmg: dmg(36), stun: 14, bstun: 7,  push: 5,  box: [reach(34), 76, 52, 46], meter: 8,  hits: 3, hitGap: 5, lastKnockdown: true, spin: true },
    // 闪身：轻拳 + 轻脚 同按。短无敌 + 后撤，用来躲必杀和穿波
    dodge:   { name: '闪身', startup: 1, active: 1, recovery: 12, dmg: 0, stun: 0, bstun: 0, push: 0, box: [0, 0, 0, 0], meter: 0, dodge: true, invuln: [0, 14] },
    // 崩防撞：重拳 + 重脚 同按。伤害不高，但打在防御上直接破防
    gb:      { name: '崩防撞', startup: 11, active: 4, recovery: 20, dmg: dmg(48), stun: 14, bstun: 22, push: 14, box: [reach(32), 86, 46, 42], meter: 12, guardBreak: true },

    // ---------- 组合键技 / 新搓招 ----------
    // 光波刃：轻拳 + 重拳。双拳合气推出一道横斩光刃，近身本体也有判定，
    // 远程靠 projectile 延伸。负数 meter 表示消耗气（成本在命中时结算）。
    beam:    { name: '光波刃', startup: 12, active: 8, recovery: 26, dmg: dmg(110), stun: 28, bstun: 14, push: 20, box: [reach(46), 80, 62, 30], meter: -30, special: true, beam: true, knockdown: true },
    // 倒立风车：轻脚 + 重脚。双手撑地倒立，双腿像风车一样连扫四下。
    handspin:{ name: '倒立风车', startup: 8, active: 20, recovery: 22, dmg: dmg(40), stun: 14, bstun: 7, push: 5, box: [reach(36), 40, 60, 70], meter: 14, hits: 4, hitGap: 5, lastKnockdown: true, handspin: true },
    // 旋身升龙：轻拳 + 重脚。螺旋上升的对空技，起手 14 帧无敌。
    rise:    { name: '旋身升龙', startup: 8, active: 10, recovery: 28, dmg: dmg(150), stun: 30, bstun: 16, push: 26, box: [reach(30), 10, 50, 110], meter: -30, special: true, invuln: [0, 14], knockdown: true, rise: true },
    // 影袭：重拳 + 轻脚。瞬移到对手身后反手一斩，绕背破防。
    phantom: { name: '影袭', startup: 10, active: 6, recovery: 22, dmg: dmg(100), stun: 24, bstun: 12, push: 10, box: [reach(34), 80, 50, 36], meter: -20, special: true, phantom: true },
    // 风火轮：→↓→ + 脚。把气凝成一面竖转光轮推出去，多段切割。
    wheel:   { name: '风火轮', startup: 12, active: 18, recovery: 24, dmg: dmg(60), stun: 16, bstun: 8, push: 8, box: [reach(46), 70, 66, 50], meter: -50, special: true, hits: 3, hitGap: 6, lastKnockdown: true, wheel: true }
  };
}

// 指令表（与引擎 matchMotion 的实际判定保持一致，UI 直接读这里）
export const COMMANDS = [
  { key: 'sp',   motion: '↓↘→ + P',  en: 'QCF + Punch',  label: '必杀' },
  { key: 'dp',   motion: '→↓↘ + P',  en: 'DP + Punch',   label: '对空' },
  { key: 'sup',  motion: '←↙↓↘→ + P', en: 'QCB, HCF + P', label: '超必杀' },
  { key: 'spin', motion: '↓↙← + K',  en: 'QCB + Kick',   label: '旋风腿' },
  { key: 'dodge',motion: 'LP + LK',   en: 'LP + LK',      label: '闪身' },
  { key: 'gb',   motion: 'HP + HK',   en: 'HP + HK',      label: '崩防' },
  { key: 'beam',   motion: 'LP + HP', en: 'LP + HP',      label: '光波刃' },
  { key: 'handspin',motion:'LK + HK', en: 'LK + HK',      label: '倒立风车' },
  { key: 'rise',   motion: 'LP + HK', en: 'LP + HK',      label: '旋身升龙' },
  { key: 'phantom',motion: 'HP + LK', en: 'HP + LK',      label: '影袭' },
  { key: 'wheel',  motion: '→↓→ + K', en: 'HCF + Kick',   label: '风火轮' }
];
