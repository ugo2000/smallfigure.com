// 视差场景 / smallfigure.com 原创立绘角色 / 粒子特效 / HUD
//
// 画面语言参照街机格斗（KOF 系）：
//   · 命中「星爆」——白色锐角放射 + 彩色外环，冲击瞬间读得出来
//   · 冲击变焦——重击时镜头朝落点轻微推近再弹回，比单纯抖屏有力
//   · 血槽损伤拖影——真实血量瞬间掉，白色残影慢慢追，掉血量一目了然
//   · 角色头像框 + 分段气槽 + 八角计时器
//   · 超必杀斜切特写（cut-in）
import { STAGE_W, GROUND_Y, MAX_HP, MAX_METER, CHARACTERS, charById, BTN, STAGE_OWNERS, stageFor } from '../shared/consts.js';
import { SpriteRig, animFor, beginRenderFrame, ANIMS } from './rig.js';

const W = STAGE_W, H = 540;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 立绘烘焙高度。屏幕上的绘制高度是 272 逻辑像素，高 DPI 屏再乘 2，
// 所以 336 已经能把勾线画清；这套帧图会被放大到约 1.6 倍，
// 比原来的 2.5 倍清晰得多，而内存（88 张缓存）还在可控范围。
// 烘焙高度决定帧图清晰度：源立绘约 620px 高，337 只是源图的 54%，
// 在 2× DPR 屏上放大后发糊。提到 400 再绘制到 300，屏幕利用率接近九成。
const BAKE_H = 400;

// 位掩码 → 方向箭头（屏幕方向，不是相对朝向——显示给玩家看的，要最直观）
function inputArrow(m) {
  const l = m & BTN.LEFT, r = m & BTN.RIGHT, u = m & BTN.UP, d = m & BTN.DOWN;
  if (d && r) return '↘';
  if (d && l) return '↙';
  if (u && r) return '↗';
  if (u && l) return '↖';
  if (d) return '↓';
  if (u) return '↑';
  if (l) return '←';
  if (r) return '→';
  return '·';
}

// 六座主场，一座归一个角色。`owner` 决定"谁的对局会打到这座场"，
// `music` 是 audio.js 里 STAGE_MUSIC 的键（场景与配乐一一对应，不是随机搭配）。
// 排序同时是 STAGE_MUSIC 的索引，改动顺序必须两边一起改。
const STAGES = [
  { id:'temple', owner:'longying', music:'temple', name:'Morning Temple',
    cn:'晨钟古刹', sky:['#ffe6bb','#f2a96b','#8e4f4a'], far:'#7a4d58', mid:'#3d3048', near:'#211d30', ground:'#2a2333', deep:'#120b16', moon:'#fff2d0', accent:'#ffcf7a', tint:'rgba(255,170,90,.07)' },
  { id:'forge', owner:'tiesha', music:'forge', name:'Iron Forge',
    cn:'铁砂熔炉', sky:['#f7c48c','#b34a33','#4a1518'], far:'#5c2a2e', mid:'#3a1a20', near:'#241014', ground:'#2a1418', deep:'#0d0507', moon:'#ffd2a0', accent:'#ff8a4a', tint:'rgba(255,90,40,.10)' },
  { id:'snow', owner:'baihe', music:'snow', name:'Crane Snowfield',
    cn:'鹤汀雪原', sky:['#e2f1ff','#a7c8dd','#5c7f96'], far:'#7fa0b8', mid:'#4f7088', near:'#33506a', ground:'#3d5872', deep:'#0b1520', moon:'#ffffff', accent:'#cdeeff', tint:'rgba(180,225,255,.09)' },
  { id:'tavern', owner:'zuixian', music:'tavern', name:'Drunken Tavern',
    cn:'醉仙酒肆', sky:['#f6e2c8','#c79a86','#5e4260'], far:'#6b5570', mid:'#43324c', near:'#2a2033', ground:'#2f2436', deep:'#120c16', moon:'#ffe9c8', accent:'#e8b8ff', tint:'rgba(210,140,255,.07)' },
  { id:'desert', owner:'xiewei', music:'desert', name:'Scorpion Dunes',
    cn:'蝎尾沙丘', sky:['#ffe0a8','#e0975c','#7d4230'], far:'#8a5a3e', mid:'#5e3a28', near:'#3a2418', ground:'#42281a', deep:'#140a06', moon:'#fff0c0', accent:'#ffc061', tint:'rgba(255,180,80,.09)' },
  { id:'night', owner:'shiseng', music:'night', name:'Moonlit Shrine',
    cn:'古刹月擂', sky:['#0d1730','#243566','#4a3a6e'], far:'#2d2a55', mid:'#1c1c3c', near:'#111128', ground:'#191930', deep:'#05050e', moon:'#eef2ff', accent:'#8fb6ff', tint:'rgba(120,160,255,.08)' }
];

// 选场逻辑在 shared/consts.js（纯函数，两端共用，另有单测覆盖全部组合）。
// 这里只做一次顺序一致性检查：STAGES 数组必须按 STAGE_OWNERS 的次序排。
export { stageFor };
if (STAGE_OWNERS.some((o, i) => !STAGES[i] || STAGES[i].owner !== o)) {
  console.warn('[stage] STAGES 顺序与 STAGE_OWNERS 不一致，选场会错位');
}

export class Renderer {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    // 默认 low 的缩放过滤会把 400px 烘焙帧缩到屏幕上时吃掉细节，
    // 高画质过滤在这里几乎零成本（只影响 drawImage 的采样）。
    this.ctx.imageSmoothingQuality = 'high';
    this.dpr = 1;
    // 自适应画质：连续掉帧就把内部渲染分辨率降下来（CSS 尺寸不变，画面等比放大），
    // 低端机上流畅性比像素密度重要得多。只降不升，避免来回抖动。
    this.quality = 1;
    this.frameTimes = [];
    this.particles = [];
    this.sparks = [];
    this.shake = 0;
    this.flash = 0;
    this.flashColor = '#fff';
    this.stageIndex = 0;
    this.rivalId = null;
    this.t = 0;
    this.camX = 0;
    this.comboPop = [0, 0];
    this.dmgText = [];
    this.lastEvents = [];
    // 血槽损伤残影：真实血量瞬间掉，这层白色拖影慢慢追上去
    this.hpGhost = [1, 1];
    // 冲击变焦：重击时推进去再弹回
    this.zoom = 1; this.zoomX = W / 2; this.zoomY = H / 2;
    // 超必杀斜切特写
    this.cut = null;
    this.ko = 0;
    // 空气浮尘，纯装饰，但让场景"活"起来
    this.motes = [];
    for (let i = 0; i < 26; i++) {
      this.motes.push({
        x: Math.random() * W, y: Math.random() * H,
        s: 0.7 + Math.random() * 1.7, v: 0.1 + Math.random() * 0.4,
        ph: Math.random() * 7, a: 0.06 + Math.random() * 0.16
      });
    }
    // 部分浏览器（老 Safari / 关闭硬件加速的环境）不支持 ctx.filter，
    // 赋值不会报错但会静默失效，这里探测一次，不支持就走普通的叠色方案。
    try {
      const probe = this.ctx;
      probe.filter = 'brightness(1.2)';
      this.filterOk = probe.filter && probe.filter !== 'none';
      probe.filter = 'none';
    } catch (e) { this.filterOk = false; }
    // Portraits are the original transparent illustrations from smallfigure.com.
    this.sprites = {};
    this.rigs = {};
    // 帧表本身挂出来，自动化验收可以直接比对「这一招有没有独立帧表」，
    // 不用去猜烘焙缓存里拿到的是哪一帧。
    this.ANIMS = ANIMS;
    this.spriteState = {};
    this.ports = {};
    for (const c of CHARACTERS) {
      const img = new Image();
      img.decoding = 'async';
      img.crossOrigin = 'anonymous';
      this.spriteState[c.id] = 'loading';
      img.onload = () => {
        this.spriteState[c.id] = 'ok';
        this._buildPortrait(c, img);
        try {
          // 烘焙高度决定画质上限：人物在屏幕上画 272 逻辑像素，高 DPI 屏上是
          // 272×2 = 544 物理像素。以前烘焙只有 216，等于每帧都在做 2.5 倍放大，
          // 描边和淡彩全被糊成一片，这跟"提高画质分辨率"是同一件事。
          // 336 对 544 是 1.6 倍放大，勾线能保住；再往上内存吃不消。
          this.rigs[c.id] = new SpriteRig(img, c.id, BAKE_H);
          this.warmup(this.rigs[c.id]);
        } catch (e) { console.warn('rig failed', c.id, e); }
      };
      img.onerror = () => {
        // 图片拿不到就让角色回退成纯色剪影，绝不能让整个渲染链崩掉
        this.spriteState[c.id] = 'error';
        console.warn('sprite failed', c.id, c.sprite);
      };
      img.src = c.sprite;
      this.sprites[c.id] = img;
    }
    this.fit();
    this._buildVignette();
  }

  // 从整张立绘里裁出头像：先扫 alpha 包围盒，再取顶部 36% 高度做 HUD 头像。
  // 素材构图上头部一定在包围盒顶部，这比写死坐标靠谱。
  _buildPortrait(c, img) {
    try {
      const sw = img.naturalWidth, sh = img.naturalHeight;
      if (!sw || !sh) return;
      const tmp = document.createElement('canvas');
      tmp.width = sw; tmp.height = sh;
      const tg = tmp.getContext('2d');
      tg.drawImage(img, 0, 0);
      const data = tg.getImageData(0, 0, sw, sh).data;
      let x0 = sw, x1 = 0, y0 = sh, y1 = 0;
      for (let y = 0; y < sh; y += 2) {
        const row = y * sw;
        for (let x = 0; x < sw; x += 2) {
          if (data[(row + x) * 4 + 3] > 24) {
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
      }
      if (x1 <= x0 || y1 <= y0) return;
      const bw = x1 - x0, bh = y1 - y0;
      const hx = x0 + bw * 0.18, hy = y0 + bh * 0.015;
      const hw = bw * 0.64, hh = bh * 0.34;
      const S = 192;
      const out = document.createElement('canvas');
      out.width = S; out.height = S;
      const og = out.getContext('2d');
      const k = Math.max(S / hw, S / hh);
      og.drawImage(img, hx, hy, hw, hh, (S - hw * k) / 2, (S - hh * k) / 2, hw * k, hh * k);
      this.ports[c.id] = out;
    } catch (e) {
      // 跨域污染 / 解码异常就退回头像占位，别影响开打
    }
  }

  // 暗角贴图：每帧算一次径向渐变太贵，这里预渲染一张小图，按需放大
  _buildVignette() {
    try {
      const v = document.createElement('canvas');
      v.width = 256; v.height = 138;
      const g = v.getContext('2d');
      const rg = g.createRadialGradient(128, 66, 30, 128, 66, 150);
      rg.addColorStop(0, 'rgba(0,0,0,0)');
      rg.addColorStop(0.62, 'rgba(0,0,0,0)');
      rg.addColorStop(1, 'rgba(0,0,0,0.55)');
      g.fillStyle = rg; g.fillRect(0, 0, 256, 138);
      this.vignette = v;
    } catch (e) { this.vignette = null; }
  }

  // 后台空闲时预热帧图，避免开打第一秒因为首次烘焙而卡一下。
  // 每轮只烘焙一档，做完再排队，绝不会和战斗渲染抢时间。
  // full=true 时把每套招式的前几个关键姿势都烘一遍：这样第一次出拳时，
  // 预算不够也能退回到同一招式的相近姿势，而不是上一套动作的画面。
  warmup(rig, full) {
    if (!rig) return;
    const jobs = [];
    if (full) {
      for (const name of Object.keys(ANIMS)) {
        const def = ANIMS[name];
        if (!def || !def.keys) continue;
        const seen = new Set();
        for (const k of def.keys) {
          const f = k[0];
          if (seen.has(f)) continue;
          seen.add(f);
          jobs.push([name, f]);
          if (seen.size >= 3) break;
        }
      }
    } else {
      jobs.push(['idle', 0], ['walk', 0], ['block', 0], ['jump', 0]);
    }
    const idleCb = (fn) => (
      typeof window.requestIdleCallback === 'function'
        ? window.requestIdleCallback(fn, { timeout: 500 })
        : setTimeout(fn, 16)
    );
    const step = () => {
      const job = jobs.shift();
      if (!job) return;
      // 空闲时段预算给足，但仍然一次只烘一张，不阻塞主线程
      beginRenderFrame(50);
      try { rig.frame(job[0], job[1]); } catch (e) { return; }
      idleCb(step);
    };
    idleCb(step);
  }

  // 进入战斗时只预热参战双方，别把六个角色全烘一遍拖慢弱机
  prewarm(ids) {
    for (const id of ids || []) {
      const rig = this.rigs && this.rigs[id];
      if (rig) this.warmup(rig, true);
    }
  }

  // 记录帧间隔，持续掉帧就降渲染分辨率。
  // 判断窗口按「时间」而不是帧数：慢机器本来就攒不到多少帧，
  // 按帧数等 90 帧的话它可能永远等不到，越卡越不降档。
  adapt(dt) {
    if (!(dt > 0) || dt > 200) return;   // 切后台回来那种超长间隔不算数
    this.frameTimes.push(dt);
    this.adaptAcc = (this.adaptAcc || 0) + dt;
    if (this.adaptAcc < 1500) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    this.adaptAcc = 0;
    // 一步降到位，不要一档一档试，卡成这样已经没时间慢慢调了
    const target = avg > 60 ? 0.55 : avg > 40 ? 0.7 : avg > 26 ? 0.85 : 1;
    if (target < this.quality) {
      this.quality = target;
      this.fit();
    }
  }

  // 画面等比适配容器 + 高 DPI 适配。
  // 以前 canvas 写死 1000x540 却被 CSS 拉成 100% 宽高，宽高比不一致时人物会被拉扁；
  // 这里由 JS 算出等比尺寸，内部分辨率再乘 devicePixelRatio，任何屏幕比例都不变形。
  fit() {
    const wrap = this.c.parentElement;
    if (!wrap) return;
    const boxW = wrap.clientWidth || W;
    const boxH = wrap.clientHeight || H;
    if (boxW < 2 || boxH < 2) return;
    const s = Math.min(boxW / W, boxH / H);
    const cssW = Math.max(1, Math.floor(W * s));
    const cssH = Math.max(1, Math.floor(H * s));
    this.c.style.width = cssW + 'px';
    this.c.style.height = cssH + 'px';
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    this.dpr = dpr;
    const scale = dpr * this.quality;
    this.renderScale = scale;
    const pw = Math.round(W * scale), ph = Math.round(H * scale);
    if (this.c.width !== pw || this.c.height !== ph) {
      this.c.width = pw;
      this.c.height = ph;
      // 改 canvas.width/height 会重置 2D 上下文的全部状态，平滑质量要重设。
      this.ctx.imageSmoothingQuality = 'high';
    }
  }

  setStage(i) { this.stageIndex = ((i % STAGES.length) + STAGES.length) % STAGES.length; }

  // 对手是谁：决定场景里叠加的"对手印记"（纹样 + 图腾色）。
  // 同一座场遇到不同对手，画面是不一样的——这才是"不同人物对打背景不同"。
  setRival(charId) { this.rivalId = charId || null; }

  // 消费引擎事件 -> 视觉特效
  handleEvents(evs) {
    for (const e of evs) {
      if (e.type === 'hit') {
        const side = e.by;
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[side];
        const victim = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        // 落点取受击者身上，比攻击者位置更准（远程招式也成立）
        const bx = victim ? victim.x + (p ? Math.sign(victim.x - p.x) * 10 : 0) : (p ? p.x + (p.facing || 1) * 40 : W / 2);
        const x = isFinite(bx) ? bx : W / 2;
        const y = victim ? victim.y - 102 : H / 2;
        const power = e.super ? 3 : (e.heavy ? 2 : 1);
        this.hitSpark(x, y, power, e.super ? '#ffd980' : (e.heavy ? '#ffd8a0' : '#fff4d0'));
        this.burst(x, y, e.super ? 62 : (e.heavy ? 34 : 16), e.super ? '#ffd980' : '#fff4d0', e.super ? 9 : 5);
        // 冲击环：星爆负责"炸开"，环负责"扩散出去"，两个一起才有冲击半径
        this.ring(x, y, e.super ? '#ffd980' : '#fff2d6', e.super ? 120 : (e.heavy ? 78 : 46));
        // 重击落地：地面被砸出一圈扬尘，画面有了"分量"
        if (e.heavy || e.super) this.dust(x, GROUND_Y + 2, e.super ? 16 : 9);
        // 碎屑：沿受击方向甩出去的小三角，比圆点更"硬"
        this.burst(x, y, e.super ? 14 : (e.heavy ? 9 : 5), '#ffffff', e.super ? 12 : 7);
        this.shake = Math.max(this.shake, e.super ? 30 : (e.heavy ? 15 : 5));
        // 压屏闪白要克制：闪太狠会把星爆和人物一起吃掉，反而没冲击力
        this.flash = Math.max(this.flash, e.super ? 0.42 : (e.heavy ? 0.16 : 0.07));
        this.flashColor = e.super ? '#ffd980' : '#fff';
        // 冲击变焦：朝落点推近，然后自己弹回来
        this.zoom = e.super ? 1.075 : (e.heavy ? 1.042 : 1.018);
        this.zoomX = x; this.zoomY = y + 40;
        if (e.dmg) this.dmgText.push({ x, y: y - 34, v: e.dmg, life: 62, color: e.super ? '#ffd980' : '#fff' });
        this.comboPop[e.side] = 26;
      } else if (e.type === 'block') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) {
          this.hitSpark(p.x + (p.facing || 1) * 26, p.y - 78, 1, '#9fd8ff', true);
          this.burst(p.x + (p.facing || 1) * 26, p.y - 78, 12, '#bfe8ff', 3);
          this.shake = Math.max(this.shake, 3);
        }
      } else if (e.type === 'super') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        this.flash = 0.5; this.flashColor = '#ffcf7a'; this.shake = 22;
        this.zoom = 1.05; this.zoomX = p ? p.x : W / 2; this.zoomY = H * 0.55;
        this.cut = { side: e.side, t: 30, max: 30, name: e.name || '', char: p ? p.charId : null };
      } else if (e.type === 'special') {
        this.shake = Math.max(this.shake, 4);
      } else if (e.type === 'land') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) this.dust(p.x, GROUND_Y, 10);
      } else if (e.type === 'dive') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) this.burst(p.x, p.y - 60, 18, '#e6fff2', 5);
      } else if (e.type === 'blink') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) {
          this.dust(p.x, GROUND_Y, 8);
          for (let i = 0; i < 26; i++) {
            this.particles.push({ x: p.x + (Math.random() - .5) * 60, y: p.y - 20 - Math.random() * 140, vx: (Math.random() - .5) * 4, vy: -Math.random() * 2, life: 32, max: 32, color: '#d8a6ff', size: 3 + Math.random() * 3, g: 0 });
          }
        }
      } else if (e.type === 'armorHit') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) { this.ring(p.x, p.y - 60, '#ffe08a', 76); this.hitSpark(p.x, p.y - 66, 1, '#ffe08a', true); }
      } else if (e.type === 'spin') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) {
          this.ring(p.x, p.y - 110, '#ffffff', 96);
          this.shake = Math.max(this.shake, 7);
          this.burst(p.x, p.y - 100, 16, '#ffffff', 6);
        }
      } else if (e.type === 'beam' || e.type === 'wheel') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) {
          const x = p.x + (p.facing || 1) * 52, y = p.y - 88;
          this.ring(x, y, '#ffe6a0', 92); this.burst(x, y, 20, '#fff', 6);
          this.shake = Math.max(this.shake, 6);
        }
      } else if (e.type === 'handspin') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) {
          this.dust(p.x, GROUND_Y + 2, 14);
          this.ring(p.x, p.y - 92, '#ffffff', 100);
          this.shake = Math.max(this.shake, 8);
        }
      } else if (e.type === 'rise') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) {
          this.burst(p.x, p.y - 74, 26, '#ffe6a0', 7);
          this.ring(p.x, p.y - 92, '#ffffff', 80);
        }
      } else if (e.type === 'dodge') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) {
          // 残影向后拖，读得出"人往后退了一截"
          for (let i = 0; i < 3; i++) {
            this.particles.push({ x: p.x - (p.facing || 1) * i * 18, y: p.y - 40 - i * 26, vx: -(p.facing || 1) * 1.6, vy: -0.3, life: 22, max: 22, color: p.facing ? '#bfe8ff' : '#bfe8ff', size: 16 - i * 3, g: 0, soft: true });
          }
        }
      } else if (e.type === 'guardBreak') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) {
          this.ring(p.x, p.y - 84, '#9fd8ff', 88);
          this.hitSpark(p.x, p.y - 84, 2, '#9fd8ff', false);
          this.shake = Math.max(this.shake, 13);
          this.flash = Math.max(this.flash, 0.26); this.flashColor = '#bfe8ff';
        }
      } else if (e.type === 'dodgeWin') {
        const p = this.lastSnap && this.lastSnap.p && this.lastSnap.p[e.side];
        if (p) this.ring(p.x, p.y - 96, '#e8f4ff', 64);
      } else if (e.type === 'roundEnd') {
        if (e.reason === 'ko') { this.ko = 1; this.zoom = 1.06; this.zoomX = W / 2; this.zoomY = H * 0.55; }
      }
    }
  }

  // 命中星爆：拳皇那种白色锐角放射 + 外环
  hitSpark(x, y, power, color, small) {
    const n = power === 3 ? 10 : power === 2 ? 8 : 6;
    const r = small ? 24 : power === 3 ? 104 : power === 2 ? 76 : 48;
    this.sparks.push({ x, y, r, n, life: 0, dur: small ? 7 : power === 3 ? 14 : 10, color, power, seed: Math.random() * 6.283, cross: power >= 2 });
  }

  burst(x, y, n, color, spd) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = Math.random() * spd + 1;
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 24 + Math.random() * 22, max: 46, color, size: 1.5 + Math.random() * 3.5, g: 0.28 });
    }
  }
  ring(x, y, color, r) { this.particles.push({ x, y, ring: true, r: 6, maxR: r, life: 20, max: 20, color }); }
  dust(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x: x + (Math.random() - .5) * 30, y: y - Math.random() * 6,
        vx: (Math.random() - .5) * 2.6, vy: -Math.random() * 1.2,
        life: 22 + Math.random() * 14, max: 36,
        color: 'rgba(220,205,180,.55)', size: 2 + Math.random() * 4, g: 0.02
      });
    }
  }

  render(snap, alpha, dt) {
    this.t += dt;
    this.lastSnap = snap;
    const ctx = this.ctx;

    // 本帧的帧图烘焙预算（6ms / 最多 6 张），保证单帧耗时不会被首次播放的招式拉爆
    beginRenderFrame(10);

    // 每帧重置变换：fit() 里会把内部分辨率乘上 DPR 和画质档位，这里是唯一的基准点，
    // 后面的绘制代码全部继续使用 1000x540 的逻辑坐标。
    const sc = this.renderScale || this.dpr || 1;
    ctx.setTransform(sc, 0, 0, sc, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);

    // 镜头跟随双人中点
    if (snap && snap.p && snap.p.length >= 2 && snap.p[0] && snap.p[1]) {
      const mid = (snap.p[0].x + snap.p[1].x) / 2;
      // 允许镜头越过舞台边界一点点：贴着墙角的一方原本会被屏幕边缘切掉半个身子，
      // 背景是整屏铺的，越界只会多露一点地面，但人一定是完整的。
      const target = Math.max(-70, Math.min(W - 800 + 70, mid - 400));
      this.camX += (target - this.camX) * 0.08;
    }

    ctx.save();
    // 冲击变焦：推近后指数弹回
    if (this.zoom > 1.0008) {
      ctx.translate(this.zoomX, this.zoomY);
      ctx.scale(this.zoom, this.zoom);
      ctx.translate(-this.zoomX, -this.zoomY);
    }
    this.zoom = 1 + (this.zoom - 1) * 0.80;
    if (this.zoom < 1.001) this.zoom = 1;

    if (this.shake > 0.3) {
      ctx.translate((Math.random() - .5) * this.shake, (Math.random() - .5) * this.shake);
      this.shake *= 0.82;
    } else this.shake = 0;

    this.drawBackground(ctx);
    if (snap && snap.p) {
      const alive = snap.p.filter(Boolean);
      this.drawGroundShadow(ctx, alive);
      // 按 y 排序（后绘制靠近镜头的）
      const order = alive.slice().sort((a, b) => a.y - b.y);
      for (const f of order) this.drawFighter(ctx, f, alpha);
      for (const p of snap.proj || []) { if (p) this.drawProjectile(ctx, p); }
      this.drawSparks(ctx);
      this.drawParticles(ctx);
    } else {
      this.drawParticles(ctx);
    }
    ctx.restore();

    // 暗角：把视线压到画面中间
    if (this.vignette) {
      ctx.globalAlpha = 1;
      ctx.drawImage(this.vignette, 0, 0, W, H);
    }

    // 闪光与 KO 压屏只作用于战斗画面，HUD/播报/特写画在上面，
    // 否则一次重击会把血条和 K.O. 字样一起糊掉。
    if (this.flash > 0.01) {
      ctx.fillStyle = this.flashColor;
      ctx.globalAlpha = Math.min(1, this.flash) * 0.55;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      this.flash *= 0.82;
    }
    if (this.ko > 0) {
      // K.O. 瞬间的白色压屏，慢慢退掉
      ctx.fillStyle = 'rgba(255,248,230,' + (this.ko * 0.5).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      this.ko *= 0.86;
      if (this.ko < 0.01) this.ko = 0;
    }

    if (snap) this.drawHUD(ctx, snap);
    this.drawInput(ctx);
    this.drawAnnouncer(ctx, snap);
    this.drawDamage(ctx);
    this.drawCutIn(ctx);
  }

  // ---------- 背景 ----------
  drawBackground(ctx) {
    const s = STAGES[this.stageIndex] || STAGES[0];
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, s.sky[0]); g.addColorStop(.5, s.sky[1]); g.addColorStop(1, s.sky[2]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // 月/日：熔炉和雪原不适合挂一轮大太阳，按场景缩一档
    const sunSc = s.id === 'forge' ? 0.56 : (s.id === 'snow' ? 0.82 : 1);
    const mx = W * 0.72 - this.camX * 0.06, my = 110;
    const mg = ctx.createRadialGradient(mx, my, 8, mx, my, 150 * sunSc);
    mg.addColorStop(0, s.moon); mg.addColorStop(.28, s.accent + 'b0'); mg.addColorStop(1, 'transparent');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 150 * sunSc, 0, 7); ctx.fill();
    ctx.fillStyle = s.moon; ctx.beginPath(); ctx.arc(mx, my, 42 * sunSc, 0, 7); ctx.fill();

    // 光晕放射条：很淡，但让天空不是一块平渐变
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(this.t * 0.00006);
    ctx.globalAlpha = 0.055;
    ctx.fillStyle = s.accent;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const w = 0.035 + (i % 3) * 0.012;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 520, a - w, a + w);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // 远山（视差 0.12）
    ctx.save(); ctx.translate(-this.camX * 0.12, 0);
    ctx.fillStyle = s.far; ctx.globalAlpha = .85;
    ctx.beginPath(); ctx.moveTo(-200, 380);
    for (let x = -200; x <= W + 400; x += 160) {
      const h = 190 + Math.sin(x * 0.006 + 1) * 60 + Math.sin(x * 0.013) * 30;
      ctx.lineTo(x, 380 - h);
    }
    ctx.lineTo(W + 400, 420); ctx.lineTo(-200, 420); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;

    // 中景建筑/竹林（视差 0.3）
    ctx.save(); ctx.translate(-this.camX * 0.3, 0);
    if (s.id === 'temple') this.drawTemple(ctx, s);
    else if (s.id === 'forge') this.drawForge(ctx, s);
    else if (s.id === 'snow') this.drawSnow(ctx, s);
    else if (s.id === 'tavern') this.drawTavern(ctx, s);
    else if (s.id === 'desert') this.drawDesert(ctx, s);
    else this.drawArena(ctx, s);
    ctx.restore();

    // 地平线雾：让远景和地面之间有一层空气
    const hz = ctx.createLinearGradient(0, GROUND_Y - 120, 0, GROUND_Y + 10);
    hz.addColorStop(0, 'transparent');
    hz.addColorStop(1, s.accent + '22');
    ctx.fillStyle = hz; ctx.fillRect(0, GROUND_Y - 120, W, 130);

    // 雾气
    ctx.fillStyle = s.accent; ctx.globalAlpha = .06;
    for (let i = 0; i < 4; i++) {
      const y = 300 + i * 40 + Math.sin(this.t * 0.0005 + i) * 12;
      ctx.fillRect(0, y, W, 26);
    }
    ctx.globalAlpha = 1;

    // 地面
    const gg = ctx.createLinearGradient(0, GROUND_Y, 0, H);
    gg.addColorStop(0, s.near); gg.addColorStop(0.55, s.ground); gg.addColorStop(1, s.deep || '#05070c');
    ctx.fillStyle = gg; ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
    // 地面受光：从地平线往下压一层亮，读得出"地面是水平面"
    const gl = ctx.createLinearGradient(0, GROUND_Y, 0, GROUND_Y + 46);
    gl.addColorStop(0, s.accent + '3a'); gl.addColorStop(1, 'transparent');
    ctx.fillStyle = gl; ctx.fillRect(0, GROUND_Y, W, 46);
    ctx.strokeStyle = s.accent; ctx.globalAlpha = .34; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, GROUND_Y); ctx.lineTo(W, GROUND_Y); ctx.stroke();
    // 地表材质：室内铺砖，沙地刮风纹，雪地起雪堆，铁厂铺钢板。
    // 全都共用一套透视砖缝会很假——沙漠里长出地砖，一眼就出戏。
    if (s.id === 'desert') {
      ctx.strokeStyle = s.accent; ctx.lineWidth = 1.6;
      for (let i = 0; i < 7; i++) {
        ctx.globalAlpha = 0.05 + (i % 3) * 0.018;
        const y = GROUND_Y + 8 + i * 13;
        ctx.beginPath();
        for (let x = -this.camX * 0.4; x <= W; x += 26) {
          const yy = y + Math.sin(x * 0.014 + i * 1.7) * 3.2;
          x <= -this.camX * 0.4 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (s.id === 'snow') {
      // 雪堆：几道横向的软拱，读得出地面有起伏而不是一块布
      for (let i = 0; i < 3; i++) {
        ctx.globalAlpha = 0.13 + i * 0.05;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        const y = GROUND_Y + 18 + i * 26;
        ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += 40) {
          ctx.lineTo(x, y + Math.sin(x * 0.007 + i * 2.2) * 7);
        }
        ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (s.id === 'forge') {
      // 钢板：横向长缝 + 铆钉，不做纵向透视缝
      ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.13; ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const y = GROUND_Y + 12 + i * 30;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      ctx.fillStyle = s.accent; ctx.globalAlpha = 0.16;
      for (let x = -this.camX * 0.5; x < W + 40; x += 58) {
        for (let i = 0; i < 4; i++) {
          ctx.beginPath(); ctx.arc(x, GROUND_Y + 12 + i * 30, 1.6, 0, 7); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    } else {
      // 透视地砖：纵向缝 + 横向缝，越靠下越稀（近大远小）
      ctx.globalAlpha = .16;
      for (let x = -this.camX % 80; x < W; x += 80) {
        ctx.beginPath(); ctx.moveTo(x, GROUND_Y); ctx.lineTo(x - 26, H); ctx.stroke();
      }
      ctx.globalAlpha = .10;
      for (const [yy, d] of [[GROUND_Y + 16, 26], [GROUND_Y + 38, 34], [GROUND_Y + 66, 44]]) {
        ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // 底部压暗，给画面一个"前景"，视线自然收回中间
    const bv = ctx.createLinearGradient(0, H - 54, 0, H);
    bv.addColorStop(0, 'transparent'); bv.addColorStop(1, 'rgba(2,4,8,.72)');
    ctx.fillStyle = bv; ctx.fillRect(0, H - 54, W, 54);

    // 浮尘
    ctx.fillStyle = s.moon;
    for (const m of this.motes) {
      m.y -= m.v * 0.35;
      m.x += Math.sin(this.t * 0.0006 + m.ph) * 0.25;
      if (m.y < -4) { m.y = H + 4; m.x = Math.random() * W; }
      ctx.globalAlpha = m.a * (0.6 + 0.4 * Math.sin(this.t * 0.002 + m.ph));
      ctx.beginPath(); ctx.arc(m.x, m.y, m.s, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 前景遮挡：只在酒肆舞台保留两根近景竹，视差拉出纵深。
    // 必须贴到画面最外侧——放进来一点就会压住酒旗和棚子。
    if (s.id === 'tavern') {
      ctx.save();
      ctx.fillStyle = s.near; ctx.globalAlpha = .58;
      for (const x of [12, W - 28]) {
        ctx.fillRect(x, 0, 12, H);
        for (let y = 50; y < 420; y += 96) ctx.fillRect(x - 15, y, 42, 5);
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    // 对手印记：同一座场，换上不同的对手，云纹/图腾就跟着换。压在染色层下面，
    // 所以只会变成"空气里的暗纹"，不会抢人物。
    this.drawRivalSigil(ctx);

    // 舞台色调整体染色，统一画面调性
    if (s.tint) { ctx.fillStyle = s.tint; ctx.fillRect(0, 0, W, H); }
  }

  // 塔：一层层叠起来的飞檐剪影。剪影比"画个方盒子"好看得多，
  // 因为观众会自动把飞檐补成完整的建筑。
  drawPagoda(ctx, x, baseY, w, tiers, color) {
    ctx.fillStyle = color;
    for (let i = 0; i < tiers; i++) {
      const tw = w - i * (w * 0.15);
      const y = baseY - i * (w * 0.26);
      // 塔身
      ctx.fillRect(x - tw * 0.28, y - w * 0.24, tw * 0.56, w * 0.24);
      // 飞檐
      ctx.beginPath();
      ctx.moveTo(x - tw / 2, y + 4);
      ctx.quadraticCurveTo(x - tw * 0.34, y - w * 0.06, x, y - w * 0.13);
      ctx.quadraticCurveTo(x + tw * 0.34, y - w * 0.06, x + tw / 2, y + 4);
      ctx.quadraticCurveTo(x, y - w * 0.03, x - tw / 2, y + 4);
      ctx.fill();
    }
    // 塔刹
    const topY = baseY - (tiers - 1) * (w * 0.26) - w * 0.26;
    ctx.fillRect(x - 2, topY - w * 0.2, 4, w * 0.2);
    ctx.beginPath(); ctx.arc(x, topY - w * 0.22, 5, 0, 7); ctx.fill();
  }

  // 牌坊：两根柱子 + 两道横梁，屋檐带一点上翘
  drawGate(ctx, x, baseY, w, h, color) {
    ctx.fillStyle = color;
    const pw = Math.max(7, w * 0.07);
    ctx.fillRect(x - w / 2, baseY - h, pw, h);
    ctx.fillRect(x + w / 2 - pw, baseY - h, pw, h);
    // 下横梁
    ctx.fillRect(x - w / 2 - 6, baseY - h * 0.72, w + 12, h * 0.06);
    // 上横梁
    ctx.fillRect(x - w / 2 - 14, baseY - h * 0.88, w + 28, h * 0.07);
    // 檐
    ctx.beginPath();
    ctx.moveTo(x - w / 2 - 22, baseY - h * 0.9);
    ctx.quadraticCurveTo(x, baseY - h * 1.02, x + w / 2 + 22, baseY - h * 0.9);
    ctx.quadraticCurveTo(x, baseY - h * 0.94, x - w / 2 - 22, baseY - h * 0.9);
    ctx.fill();
  }

  // ---------- 对手印记 ----------
  // 一座场地归一个角色，但站上来的对手会留下自己的纹样：
  // 天上是三枚淡纹，地上是一枚大图腾。同场景换对手，画面就换了一套语言。
  drawRivalSigil(ctx) {
    const id = this.rivalId;
    if (!id) return;
    const ch = charById(id);
    const col = (ch && ch.accent) || '#ffffff';
    ctx.save();
    // 五枚小纹沿一条斜线散开，像墙上的旧刻痕。尺寸必须小——一大就读成 UI 图标了。
    const marks = [[W * 0.10, 152, 20], [W * 0.23, 106, 16], [W * 0.47, 74, 18], [W * 0.68, 122, 15], [W * 0.90, 166, 19]];
    for (let i = 0; i < marks.length; i++) {
      ctx.globalAlpha = 0.075 + Math.sin(this.t * 0.0009 + i * 2) * 0.018;
      this.sigilShape(ctx, id, marks[i][0] - this.camX * 0.05, marks[i][1], marks[i][2], col);
    }
    // 地面图腾：横向拉扁贴在沙地上，像花纹印进地里。正圆会像盖了个图章。
    ctx.save();
    ctx.globalAlpha = 0.10;
    ctx.translate(W * 0.865 - this.camX * 0.3, GROUND_Y + 56);
    ctx.scale(2.4, 0.95);
    this.sigilShape(ctx, id, 0, 0, 44, col);
    ctx.restore();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 每个角色一套几何纹样。全部用弧线/多边形画，比贴图省内存，也不会有缩放毛边。
  sigilShape(ctx, kind, x, y, r, col) {
    ctx.save();
    ctx.strokeStyle = col; ctx.fillStyle = col;
    ctx.lineWidth = Math.max(1.3, r * 0.07);
    ctx.lineCap = 'round';
    if (kind === 'longying') {
      // 龙鳞：三层错开的半圆
      for (let row = -1; row <= 1; row++) {
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.arc(x + k * r * 0.74 + (row % 2 ? r * 0.37 : 0), y + row * r * 0.5, r * 0.4, Math.PI, 0);
          ctx.stroke();
        }
      }
    } else if (kind === 'tiesha') {
      // 铁匠的爆裂：实心锤心 + 八向火星
      ctx.beginPath(); ctx.arc(x, y, r * 0.26, 0, 7); ctx.fill();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r * 0.44, y + Math.sin(a) * r * 0.44);
        ctx.lineTo(x + Math.cos(a) * r * (i % 2 ? 0.72 : 1.0), y + Math.sin(a) * r * (i % 2 ? 0.72 : 1.0));
        ctx.stroke();
      }
    } else if (kind === 'baihe') {
      // 鹤羽：中脊 + 两侧羽枝
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke();
      for (let i = -3; i <= 3; i++) {
        if (!i) continue;
        const yy = y + i * r * 0.26;
        const len = r * (0.62 - Math.abs(i) * 0.085);
        for (const sgn of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(x, yy);
          ctx.quadraticCurveTo(x + sgn * len * 0.7, yy - r * 0.1, x + sgn * len, yy + r * 0.2);
          ctx.stroke();
        }
      }
    } else if (kind === 'zuixian') {
      // 酒葫芦 + 萦绕的酒气螺旋
      ctx.beginPath(); ctx.arc(x, y + r * 0.34, r * 0.42, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y - r * 0.42, r * 0.26, 0, 7); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - r * 0.12, y - r * 0.68); ctx.lineTo(x + r * 0.12, y - r * 0.68);
      ctx.stroke();
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        for (let a = 0; a < Math.PI * 1.7; a += 0.16) {
          const rr = r * (0.5 + a * 0.1);
          const px = x + Math.cos(a + i * 3.1) * rr * 0.9;
          const py = y - r * 0.9 - a * r * 0.16 + Math.sin(a + i * 3.1) * rr * 0.3;
          a === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else if (kind === 'xiewei') {
      // 蝎钩：一道弯钩 + 尾刺三角 + 两道节纹
      ctx.beginPath();
      ctx.moveTo(x - r * 0.7, y + r * 0.5);
      ctx.quadraticCurveTo(x - r * 0.2, y - r * 0.2, x + r * 0.45, y - r * 0.1);
      ctx.quadraticCurveTo(x + r * 1.0, y - r * 0.02, x + r * 0.72, y - r * 0.66);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + r * 0.72, y - r * 0.66);
      ctx.lineTo(x + r * 0.54, y - r * 0.34);
      ctx.lineTo(x + r * 0.92, y - r * 0.36);
      ctx.closePath(); ctx.fill();
      for (let i = 1; i <= 2; i++) {
        const px = x - r * 0.7 + i * r * 0.3;
        ctx.beginPath(); ctx.moveTo(px, y + r * 0.34 - i * r * 0.06); ctx.lineTo(px + r * 0.1, y + r * 0.52 - i * r * 0.06); ctx.stroke();
      }
    } else {
      // 石僧：念珠环 + 中心方孔（不画宗教符号，只留几何）
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * r * 0.86, y + Math.sin(a) * r * 0.86, r * 0.11, 0, 7);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(x - r * 0.3, y - r * 0.3); ctx.lineTo(x + r * 0.3, y - r * 0.3);
      ctx.lineTo(x + r * 0.3, y + r * 0.3); ctx.lineTo(x - r * 0.3, y + r * 0.3);
      ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, r * 0.14, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  // 熔炉：砖拱厂房 + 两座高炉的炉口火光 + 铁砧 + 飘火星。
  // 火的脉动用 sin(t) 直接算，不加额外状态，掉帧也不会错乱。
  drawForge(ctx, s) {
    const flick = 0.74 + 0.26 * Math.sin(this.t * 0.0055) * Math.sin(this.t * 0.0012 + 1.3);
    // 后墙只占下半，上半留给火光映出来的天色。第一版画成大拱，剪影没有轮廓线，
    // 整片糊成"山丘"，竖砖缝又像一排栏杆——目检一眼就废，全部推掉重画。
    ctx.fillStyle = s.mid;
    ctx.fillRect(-60, 300, W + 120, 110);
    // 砖缝：短横线交替错位，不做贯穿全高的长竖线
    ctx.strokeStyle = s.deep; ctx.globalAlpha = 0.32; ctx.lineWidth = 1.4;
    for (let y = 308, row = 0; y < 404; y += 15, row++) {
      const off = row % 2 ? 24 : 0;
      for (let x = -60 + off; x < W + 60; x += 48) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 27, y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // 木架先画：梁和斜撑是厂房结构，必须在炉子后面。
    // 顺序反过来，横梁就会把两座炉拦腰切断。
    ctx.strokeStyle = s.near; ctx.lineCap = 'round'; ctx.globalAlpha = 0.9;
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(-16, 296); ctx.lineTo(196, 404); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W + 16, 296); ctx.lineTo(W - 196, 404); ctx.stroke();
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-10, 298); ctx.lineTo(W + 10, 298); ctx.stroke();
    ctx.globalAlpha = 1;
    // 两座高炉。深色炉体必须描一圈亮边，否则和同色系的墙粘成一片，
    // 只剩两个发光洞（第一版就是这样，像两只眼睛）。
    for (const fx of [W * 0.26, W * 0.72]) {
      const w = 88, top = 202;
      const body = () => {
        ctx.beginPath();
        ctx.moveTo(fx - w / 2, 406);
        ctx.lineTo(fx - w / 2 + 6, top + 30);
        ctx.quadraticCurveTo(fx, top - 26, fx + w / 2 - 6, top + 30);
        ctx.lineTo(fx + w / 2, 406);
        ctx.closePath();
      };
      ctx.fillStyle = s.near; body(); ctx.fill();
      // 暗侧：圆柱的体积全靠这一条
      ctx.fillStyle = s.deep; ctx.globalAlpha = 0.34;
      ctx.fillRect(fx - w / 2 + 4, top + 26, w * 0.24, 380 - top);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.52; ctx.lineWidth = 2.4;
      body(); ctx.stroke();
      ctx.globalAlpha = 1;
      // 炉口
      const fy = top + 84;
      const fg = ctx.createRadialGradient(fx, fy, 2, fx, fy, 56 * flick + 26);
      fg.addColorStop(0, 'rgba(255,238,196,.98)');
      fg.addColorStop(0.32, 'rgba(255,146,58,.72)');
      fg.addColorStop(1, 'transparent');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.ellipse(fx, fy, 52, 35, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffe7b4';
      ctx.beginPath(); ctx.ellipse(fx, fy, 17, 9, 0, 0, 7); ctx.fill();
      // 炉口铁栅：几根竖条，火光才有"从栏杆后面烧出来"的层次
      ctx.strokeStyle = 'rgba(40,16,12,.72)'; ctx.lineWidth = 3;
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath(); ctx.moveTo(fx + k * 15, fy - 13); ctx.lineTo(fx + k * 15, fy + 13); ctx.stroke();
      }
      // 炉顶烟道
      ctx.fillStyle = s.near;
      ctx.fillRect(fx - 10, top - 14, 20, 28);
      ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.42; ctx.lineWidth = 1.8;
      ctx.strokeRect(fx - 10, top - 14, 20, 28);
      ctx.globalAlpha = 1;
    }
    // 吊链 + 吊钩
    ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.34; ctx.lineWidth = 1.6;
    for (const cx of [W * 0.44, W * 0.58]) {
      const sway = Math.sin(this.t * 0.0011 + cx) * 5;
      ctx.beginPath(); ctx.moveTo(cx, 298); ctx.lineTo(cx + sway, 338); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx + sway, 344, 6, 0, 7); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 铁砧：落地、带描边，给前景一个"这事正在这儿发生"的锚点
    ctx.fillStyle = s.near;
    ctx.beginPath();
    ctx.moveTo(168, 404); ctx.lineTo(120, 404); ctx.lineTo(126, 380);
    ctx.lineTo(196, 372); ctx.lineTo(232, 388); ctx.lineTo(186, 404);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.5; ctx.lineWidth = 2; ctx.stroke();
    ctx.globalAlpha = 1;
    // 火星：向上飘，按索引取模，不存数组
    ctx.fillStyle = '#ffd08a';
    for (let i = 0; i < 26; i++) {
      const seed = i * 97.3;
      const x = (seed * 1.7) % W;
      const y = 400 - ((this.t * (0.045 + (i % 5) * 0.012) + seed) % 330);
      ctx.globalAlpha = 0.18 + 0.5 * Math.max(0, 1 - Math.abs(y - 320) / 260) * flick;
      ctx.beginPath(); ctx.arc(x + Math.sin(this.t * 0.002 + i) * 6, y, 1.2 + (i % 3) * 0.7, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 雪原：三层雪山 + 冰湖反光 + 松林 + 远处鹤影。整体压得比天空暗，
  // 人物（墨线淡彩）站在上面才有对比。
  drawSnow(ctx, s) {
    const ridges = [
      { y: 396, amp: 128, step: 230, col: s.far, a: 0.7, ph: 0.6 },
      { y: 400, amp: 86, step: 150, col: s.mid, a: 0.92, ph: 2.1 }
    ];
    for (const L of ridges) {
      ctx.globalAlpha = L.a; ctx.fillStyle = L.col;
      ctx.beginPath(); ctx.moveTo(-120, L.y);
      for (let x = -120; x <= W + 200; x += L.step) {
        const h = L.amp * (0.6 + 0.4 * Math.sin(x * 0.004 + L.ph));
        ctx.lineTo(x, L.y - h);
        ctx.lineTo(x + L.step * 0.5, L.y - h * 0.42);
      }
      ctx.lineTo(W + 200, L.y + 30); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 雪原亮带 + 冰面反光（横向高光，读得出"平")
    const sg = ctx.createLinearGradient(0, 300, 0, 404);
    sg.addColorStop(0, 'rgba(255,255,255,0)');
    sg.addColorStop(1, 'rgba(226,245,255,.34)');
    ctx.fillStyle = sg; ctx.fillRect(0, 300, W, 104);
    ctx.strokeStyle = s.accent; ctx.lineWidth = 1.6;
    for (let i = 0; i < 5; i++) {
      ctx.globalAlpha = 0.12 + i * 0.03;
      const y = 322 + i * 17;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y + Math.sin(i + this.t * 0.0004) * 3);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 松林：远层小、淡、贴近地平线；近层大、实。单排等距的树一定像贴纸，
    // 前后两层一叠，纵深立刻出来。枝条各带一点下垂的弧，别用纯三角。
    const pine = (x, h, wd, alpha) => {
      ctx.fillStyle = s.near; ctx.globalAlpha = alpha;
      ctx.fillRect(x - 2.5, 402 - h * 0.24, 5, h * 0.24);
      for (let k = 0; k < 3; k++) {
        const ky = 402 - h + k * h * 0.27;
        const kw = wd * (1 - k * 0.17);
        const kb = ky + h * 0.26;
        ctx.beginPath();
        ctx.moveTo(x, ky);
        ctx.quadraticCurveTo(x - kw * 0.55, ky + (kb - ky) * 0.5, x - kw, kb);
        ctx.quadraticCurveTo(x, kb + 5, x + kw, kb);
        ctx.quadraticCurveTo(x + kw * 0.55, ky + (kb - ky) * 0.5, x, ky);
        ctx.closePath(); ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    for (let i = 0; i < 8; i++) {
      pine(24 + i * 128 + Math.sin(i * 3.1) * 26, 46 + Math.sin(i * 1.3) * 10, 18 + Math.cos(i * 2.2) * 4, 0.42);
    }
    for (let i = 0; i < 6; i++) {
      pine(76 + i * 174 + Math.sin(i * 2.3) * 22, 88 + Math.sin(i * 1.7) * 16, 32 + Math.cos(i * 1.1) * 7, 0.9);
    }
    ctx.globalAlpha = 1;
    // 远处鹤影：几个"V"，慢速横移
    ctx.strokeStyle = s.accent; ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const bx = ((this.t * 0.012 + i * 173) % (W + 160)) - 80;
      const by = 120 + Math.sin(i * 2.1) * 34 + Math.sin(this.t * 0.001 + i) * 5;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.moveTo(bx - 9, by + 4); ctx.quadraticCurveTo(bx - 4, by - 5, bx, by);
      ctx.quadraticCurveTo(bx + 4, by - 5, bx + 9, by + 4);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 飞雪
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 46; i++) {
      const seed = i * 61.7;
      const x = ((seed * 3.1 + this.t * (0.02 + (i % 4) * 0.006)) % (W + 40)) - 20;
      const y = ((seed * 7.3 + this.t * (0.05 + (i % 3) * 0.014)) % 430);
      ctx.globalAlpha = 0.32 + (i % 5) * 0.08;
      ctx.beginPath(); ctx.arc(x, y, 1 + (i % 3) * 0.6, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 酒肆：竹林打底（复用竹子）+ 飞檐酒棚 + 酒旗 + 灯笼 + 酒坛。
  // 复用而不是重画竹竿，省一层绘制开销，画面语言也统一。
  // 酒肆：竹林打底（复用竹子）+ 两侧酒棚 + 酒旗 + 灯笼 + 酒坛。
  // 酒棚只放两侧——第一版横贯全屏，一条灰带正好横穿人物腰部，画面直接散架。
  drawTavern(ctx, s) {
    this.drawBamboo(ctx, s);
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? -20 : W - 260;
      // 棚顶：起脊的弧，两端下垂
      ctx.fillStyle = s.near;
      ctx.beginPath();
      ctx.moveTo(x0, 232);
      ctx.quadraticCurveTo(x0 + 132, 186, x0 + 280, 236);
      ctx.lineTo(x0 + 280, 252); ctx.lineTo(x0, 252);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.38; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, 232);
      ctx.quadraticCurveTo(x0 + 132, 186, x0 + 280, 236);
      ctx.stroke();
      ctx.globalAlpha = 1;
      // 立柱：压在靠画面中心那一侧，两边对称；棚下再压一条暗部，
      // 否则棚顶就是一张悬空的纸片
      const pillar = x0 + (side < 0 ? 244 : 16);
      ctx.fillStyle = s.near;
      ctx.fillRect(pillar, 252, 12, 150);
      ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.34; ctx.lineWidth = 1.8;
      ctx.strokeRect(pillar, 252, 12, 150);
      ctx.globalAlpha = 1;
      ctx.fillStyle = s.deep; ctx.globalAlpha = 0.3;
      ctx.fillRect(x0, 246, 280, 10);
      ctx.globalAlpha = 1;
      // 酒旗：斜杆挂一面长旗，旗上画酒葫芦（不写字，避免像 UI 文本）
      const fx = x0 + 74;
      const sway = Math.sin(this.t * 0.0016 + side) * 6;
      ctx.strokeStyle = s.mid; ctx.lineWidth = 4; ctx.globalAlpha = 0.95;
      ctx.beginPath(); ctx.moveTo(fx, 240); ctx.lineTo(fx + 5, 152); ctx.stroke();
      ctx.globalAlpha = 0.84;
      ctx.fillStyle = '#b34a5e';
      ctx.beginPath();
      ctx.moveTo(fx + 5, 158);
      ctx.quadraticCurveTo(fx + 36 + sway, 168, fx + 32 + sway, 202);
      ctx.quadraticCurveTo(fx + 28 + sway, 228, fx + 5, 222);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.92;
      this.sigilShape(ctx, 'zuixian', fx + 19 + sway * 0.6, 192, 12, '#ffe9c8');
      ctx.globalAlpha = 1;
    }
    // 灯笼：挂在两侧棚沿下方，不压人物
    for (const [lx, i] of [[84, 0], [176, 1], [W - 216, 2], [W - 124, 3]]) {
      const sway = Math.sin(this.t * 0.0018 + i * 1.4) * 5;
      const y = 268 + Math.sin(i * 1.1) * 6;
      ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.3; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(lx, 252); ctx.lineTo(lx + sway, y - 12); ctx.stroke();
      const lg = ctx.createRadialGradient(lx + sway, y, 2, lx + sway, y, 36);
      lg.addColorStop(0, 'rgba(255,188,120,.9)'); lg.addColorStop(1, 'transparent');
      ctx.fillStyle = lg; ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(lx + sway, y, 36, 0, 7); ctx.fill();
      ctx.fillStyle = '#d8544a';
      ctx.beginPath(); ctx.ellipse(lx + sway, y, 9, 12, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffdf9a';
      ctx.fillRect(lx + sway - 1.5, y - 14, 3, 3);
      ctx.globalAlpha = 1;
    }
    // 酒坛：贴地放几个，暗示这儿刚有人喝过
    for (const [bx, br] of [[196, 16], [236, 12], [W - 214, 17]]) {
      ctx.fillStyle = s.near; ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.moveTo(bx - br * 0.62, 402);
      ctx.quadraticCurveTo(bx - br, 402 - br * 1.4, bx - br * 0.3, 402 - br * 2.0);
      ctx.lineTo(bx + br * 0.3, 402 - br * 2.0);
      ctx.quadraticCurveTo(bx + br, 402 - br * 1.4, bx + br * 0.62, 402);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = s.accent; ctx.globalAlpha = 0.32; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(bx - br * 0.7, 402 - br * 1.05); ctx.lineTo(bx + br * 0.7, 402 - br * 1.05); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // 沙丘：连续的沙脊曲线 + 枯树 + 残碑 + 热浪。天光偏橙，地面压暗。
  drawDesert(ctx, s) {
    // 沙丘：两三条不等距的大弧叠出前后脊线。第一版是等宽波浪循环，
    // 看着像地毯上的花边，完全不像沙丘。
    const dunes = [
      { base: 356, pts: [[-100, 46], [180, 126], [520, 58], [820, 130], [1150, 48]], col: s.far, a: 0.62 },
      { base: 388, pts: [[-100, 12], [240, 94], [610, 32], [900, 102], [1180, 18]], col: s.mid, a: 0.88 }
    ];
    for (const L of dunes) {
      ctx.globalAlpha = L.a; ctx.fillStyle = L.col;
      ctx.beginPath(); ctx.moveTo(-120, 410);
      ctx.lineTo(L.pts[0][0], L.base - L.pts[0][1]);
      for (let i = 1; i < L.pts.length; i++) {
        const px = L.pts[i - 1][0], ph = L.pts[i - 1][1];
        const cx2 = L.pts[i][0], ch = L.pts[i][1];
        ctx.quadraticCurveTo((px + cx2) / 2, L.base - Math.max(ph, ch) - 30, cx2, L.base - ch);
      }
      ctx.lineTo(W + 200, 410); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 迎光面：脊线上方压一层亮，沙丘的体积才立得住
    ctx.globalAlpha = 0.16; ctx.strokeStyle = s.accent; ctx.lineWidth = 3;
    for (const L of [dunes[1]]) {
      ctx.beginPath();
      ctx.moveTo(L.pts[0][0], L.base - L.pts[0][1] - 3);
      for (let i = 1; i < L.pts.length; i++) {
        const px = L.pts[i - 1][0], ph = L.pts[i - 1][1];
        const cx2 = L.pts[i][0], ch = L.pts[i][1];
        ctx.quadraticCurveTo((px + cx2) / 2, L.base - Math.max(ph, ch) - 33, cx2, L.base - ch - 3);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 枯树：主干带弯，三级分枝，末端再分小叉。三根直线的版本像插在地上的棍子。
    for (const [tx, sc] of [[152, 1], [W - 182, 0.8]]) {
      ctx.strokeStyle = s.near; ctx.lineCap = 'round';
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 7 * sc;
      ctx.beginPath(); ctx.moveTo(tx, 402); ctx.quadraticCurveTo(tx - 8 * sc, 340, tx + 6 * sc, 292); ctx.stroke();
      const tips = [[-34, -30, 0.9], [30, -38, 1.0], [-12, -60, 0.75], [18, -70, 0.6]];
      for (const [dx, dy, k] of tips) {
        const bx = tx + 4 * sc, by = 296 + dy * 0.55;
        const ex = bx + dx * sc * k, ey = by + dy * sc * k;
        ctx.lineWidth = 3.6 * sc * k;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + dx * 0.55 * sc, by + dy * 0.35 * sc, ex, ey);
        ctx.stroke();
        // 末端小叉：枯枝的"碎"感全靠这两笔
        ctx.lineWidth = 1.9 * sc * k;
        for (const sgn of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex + sgn * 9 * sc, ey - 7 * sc);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }
    // 残碑
    ctx.fillStyle = s.mid; ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(W * 0.5 - 26, 402); ctx.lineTo(W * 0.5 - 22, 330);
    ctx.quadraticCurveTo(W * 0.5, 318, W * 0.5 + 22, 330);
    ctx.lineTo(W * 0.5 + 26, 402); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    // 热浪：地面附近横向波纹，很淡
    ctx.strokeStyle = s.accent; ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) {
      ctx.globalAlpha = 0.07;
      const y = 356 + i * 11;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 24) {
        const yy = y + Math.sin(x * 0.02 + this.t * 0.003 + i) * 2.4;
        x === 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 风沙
    ctx.fillStyle = s.accent;
    for (let i = 0; i < 30; i++) {
      const seed = i * 43.1;
      const x = ((seed * 5.3 + this.t * (0.09 + (i % 4) * 0.02)) % (W + 80)) - 40;
      const y = 250 + ((seed * 3.7 + this.t * 0.01) % 160);
      ctx.globalAlpha = 0.10 + (i % 4) * 0.03;
      ctx.fillRect(x, y, 10 + (i % 3) * 5, 1.2);
    }
    ctx.globalAlpha = 1;
  }

  drawTemple(ctx, s) {
    // 远一层的塔（更淡，压出空气感）
    ctx.save();
    ctx.globalAlpha = 0.55;
    this.drawPagoda(ctx, W * 0.86, 372, 120, 4, s.far);
    ctx.restore();
    // 主塔与牌坊
    this.drawPagoda(ctx, W * 0.62, 400, 148, 5, s.mid);
    this.drawGate(ctx, W * 0.22, 400, 150, 150, s.mid);
    // 殿基暗带：建筑落在地上，不要悬空
    ctx.fillStyle = s.near; ctx.globalAlpha = .85;
    ctx.fillRect(0, 396, W, 16);
    ctx.globalAlpha = 1;
    // 檐口高光：一条亮边就能让剪影立起来
    ctx.strokeStyle = s.accent; ctx.globalAlpha = .35; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W * 0.62 - 74, 400 - 4 * 38 - 24); ctx.lineTo(W * 0.62 + 74, 400 - 4 * 38 - 24); ctx.stroke();
    ctx.globalAlpha = 1;
    // 灯笼
    for (let x of [120, 300, 700, 860]) {
      const sway = Math.sin(this.t * 0.0015 + x) * 4;
      ctx.strokeStyle = s.accent; ctx.globalAlpha = .4; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, 250); ctx.lineTo(x + sway, 288); ctx.stroke();
      const lg = ctx.createRadialGradient(x + sway, 306, 2, x + sway, 306, 30);
      lg.addColorStop(0, 'rgba(255,155,107,.95)'); lg.addColorStop(1, 'transparent');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(x + sway, 306, 30, 0, 7); ctx.fill();
      ctx.fillStyle = '#e8604f'; ctx.beginPath(); ctx.ellipse(x + sway, 306, 8, 12, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffd980'; ctx.fillRect(x + sway - 2, 293, 4, 4);
      ctx.globalAlpha = 1;
    }
  }
  // 一片竹叶：两条二次曲线合成的尖头叶片
  leaf(ctx, x, y, len, ang, w) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.45, -w, len, 0);
    ctx.quadraticCurveTo(len * 0.45, w, 0, 0);
    ctx.fill();
    ctx.restore();
  }

  drawBamboo(ctx, s) {
    // 三层竹子：远淡近浓，视差靠 alpha 和粗细拉开，比单层一排竹竿有纵深
    const layers = [
      { a: 0.34, w: 5, step: 70, col: s.far, top: 236 },
      { a: 0.58, w: 8, step: 104, col: s.mid, top: 190 },
      { a: 0.92, w: 12, step: 158, col: s.near, top: 148 }
    ];
    for (const L of layers) {
      ctx.globalAlpha = L.a;
      ctx.fillStyle = L.col;
      ctx.strokeStyle = L.col;
      for (let x = 12; x < W + 90; x += L.step) {
        const sway = Math.sin(this.t * 0.0006 + x * 0.02) * 3;
        const topY = L.top + Math.sin(x * 0.05) * 26;
        ctx.lineWidth = L.w; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, 402);
        ctx.quadraticCurveTo(x + sway * 0.5, (402 + topY) / 2, x + sway, topY);
        ctx.stroke();
        // 竹节：细、短。画太粗太长会像一排梯子横档
        ctx.lineWidth = Math.max(1, L.w * 0.18);
        for (let y = topY + 34; y < 396; y += 56) {
          const t = (y - topY) / (402 - topY);
          const nx = x + sway * (1 - t);
          ctx.beginPath(); ctx.moveTo(nx - L.w * 0.55, y); ctx.lineTo(nx + L.w * 0.55, y); ctx.stroke();
        }
        // 叶簇：一直铺到接近地面，否则中下段是光杆，看着像插了根木棍
        for (let y = topY + 24; y < topY + 250; y += 38) {
          const nx = x + sway * 0.6;
          const base = Math.sin(x * 0.3 + y * 0.1) * 0.6;
          this.leaf(ctx, nx, y, 26 + L.w * 1.6, -0.9 + base, 5);
          this.leaf(ctx, nx, y + 6, 22 + L.w * 1.3, -0.3 + base, 4);
          this.leaf(ctx, nx, y + 2, 18 + L.w * 1.1, -1.4 + base, 4);
        }
      }
    }
    ctx.globalAlpha = 1;
    // 飘叶
    ctx.fillStyle = s.accent;
    for (let i = 0; i < 14; i++) {
      const lx = (i * 137 + this.t * 0.02) % (W + 100) - 50;
      const ly = (i * 83 + this.t * 0.03) % 400 + 60;
      ctx.globalAlpha = 0.42;
      this.leaf(ctx, lx, ly, 9, this.t * 0.001 + i, 2.2);
    }
    ctx.globalAlpha = 1;
  }
  drawArena(ctx, s) {
    // 看台：三排起伏的人头剪影，比一条色带更像"有观众"
    const cg0 = ctx.createLinearGradient(0, 240, 0, 300);
    cg0.addColorStop(0, 'transparent'); cg0.addColorStop(1, s.mid);
    ctx.fillStyle = cg0; ctx.fillRect(0, 240, W, 60);
    ctx.fillStyle = s.mid;
    ctx.fillRect(0, 296, W, 124);
    for (let row = 0; row < 3; row++) {
      const y = 300 + row * 30;
      ctx.fillStyle = row === 2 ? s.near : s.mid;
      ctx.globalAlpha = 0.5 + row * 0.16;
      ctx.beginPath();
      ctx.moveTo(-10, y + 48);
      for (let x = -10; x <= W + 10; x += 16) {
        const h = 13 + Math.sin(x * 0.21 + row * 1.7) * 4 + Math.sin(x * 0.07 + row) * 3;
        ctx.lineTo(x, y - h + Math.sin(this.t * 0.0008 + x) * 1.1);
      }
      ctx.lineTo(W + 10, y + 48);
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 擂台台面
    const ringTop = 400;
    const rg = ctx.createLinearGradient(0, ringTop, 0, ringTop + 22);
    rg.addColorStop(0, s.near); rg.addColorStop(1, '#05070c');
    ctx.fillStyle = rg;
    ctx.fillRect(0, ringTop, W, 22);
    ctx.strokeStyle = s.accent; ctx.globalAlpha = .4; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, ringTop + 1); ctx.lineTo(W, ringTop + 1); ctx.stroke();

    // 立柱 + 三道围绳（带下垂）
    for (const x of [56, W - 56]) {
      ctx.fillStyle = '#04060c'; ctx.globalAlpha = .92;
      ctx.fillRect(x - 6, 268, 12, ringTop - 268);
      ctx.strokeStyle = s.accent; ctx.globalAlpha = .45; ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 6, 268, 12, ringTop - 268);
      ctx.fillStyle = s.accent; ctx.globalAlpha = .75;
      ctx.beginPath(); ctx.arc(x, 266, 7, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = s.accent;
    for (let k = 0; k < 3; k++) {
      const y0 = 300 + k * 32;
      ctx.globalAlpha = .22 + k * 0.06; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(56, y0);
      ctx.quadraticCurveTo(W / 2, y0 + 16, W - 56, y0);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 灯笼串：一根下垂的绳子，灯笼挂在下面
    const ly0 = 96;
    ctx.strokeStyle = s.accent; ctx.globalAlpha = .28; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, ly0);
    ctx.quadraticCurveTo(W / 2, ly0 + 30, W, ly0);
    ctx.stroke();
    ctx.globalAlpha = 1;
    for (let x = 40; x < W; x += 110) {
      const t = x / W;
      const y = ly0 + 30 * 4 * t * (1 - t);
      const sway = Math.sin(this.t * 0.0012 + x) * 5;
      ctx.strokeStyle = s.accent; ctx.globalAlpha = .3; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + sway, y + 16); ctx.stroke();
      const cx = x + sway, cy = y + 30;
      const lg = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
      lg.addColorStop(0, 'rgba(255,190,110,.85)'); lg.addColorStop(1, 'transparent');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(cx, cy, 34, 0, 7); ctx.fill();
      ctx.fillStyle = '#e8604f'; ctx.beginPath(); ctx.ellipse(cx, cy, 10, 14, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffd980'; ctx.fillRect(cx - 2, cy - 17, 4, 4);
      ctx.globalAlpha = 1;
    }
  }

  drawGroundShadow(ctx, list) {
    // 立绘自带脚下光晕，这里只补一层很淡的接触阴影，避免双重重影
    ctx.save();
    for (const f of list || []) {
      if (!f) continue;
      const scale = 1 - Math.min(.5, Math.max(0, GROUND_Y - f.y) / 260);
      ctx.fillStyle = `rgba(6,10,18,${(0.22 * scale).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(f.x, GROUND_Y + 4, 36 * scale, 8 * scale, 0, 0, 7);
      ctx.fill();
    }
    ctx.restore();
  }

  // 组合技专属光效。坐标是角色本地系：+x 正前方，原点在脚下，y 向上为负。
  // 每招只说一件事：光波刃是"推出去"，倒立风车是"地面卷起来"，旋身升龙是
  // "螺旋上升"，影袭是"一道斜斩"，风火轮是"轮子越转越靠前"。
  drawComboFx(ctx, anim, mf, def, tip, DH, c) {
    const total = def.total || 40;
    const a = c.accent;
    const fade = 1 - clamp((mf - total * 0.72) / (total * 0.28), 0, 1);
    if (fade <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    if (anim === 'beam') {
      // 聚气：双拳之间的光球；出手：楔形光刃 + 三条速度线
      const charge = clamp(mf / 12, 0, 1);
      const fire = clamp((mf - 12) / 10, 0, 1);
      if (mf < 18) {
        const x = tip ? tip[0] * 0.55 : DH * 0.18;
        const y = tip ? tip[1] : -DH * 0.55;
        const r = DH * (0.04 + charge * 0.11);
        const g = ctx.createRadialGradient(x, y, 1, x, y, r);
        g.addColorStop(0, '#fff'); g.addColorStop(0.35, a); g.addColorStop(1, 'transparent');
        ctx.globalAlpha = 0.85 * fade; ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      }
      if (fire > 0) {
        const x0 = DH * 0.22, y = -DH * 0.56, len = DH * 0.52 * fire, hh = DH * 0.055;
        ctx.globalAlpha = fade * 0.9; ctx.fillStyle = a;
        ctx.beginPath(); ctx.moveTo(x0, y - hh); ctx.lineTo(x0 + len, y); ctx.lineTo(x0, y + hh); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(x0 + DH * 0.06, y - hh * 0.32); ctx.lineTo(x0 + len, y); ctx.lineTo(x0 + DH * 0.06, y + hh * 0.32); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.globalAlpha = fade * 0.55;
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath(); ctx.moveTo(x0 + 8, y + k * DH * 0.085);
          ctx.lineTo(x0 + len * 0.82, y + k * DH * 0.04); ctx.stroke();
        }
      }
    } else if (anim === 'handspin') {
      // 人倒过来了，扫的是上半圈；地面那道椭圆风压告诉观众"脚从地上卷起来"
      const q = clamp((mf - 5) / 24, 0, 1);
      if (q > 0) {
        const y = -DH * 0.58;
        ctx.globalAlpha = fade * 0.42; ctx.strokeStyle = a; ctx.lineWidth = DH * 0.016;
        ctx.beginPath(); ctx.ellipse(0, -DH * 0.025, DH * 0.34, DH * 0.055, 0, 0, 7); ctx.stroke();
        for (let k = 0; k < 3; k++) {
          ctx.globalAlpha = fade * (0.72 - k * 0.14);
          ctx.strokeStyle = k === 1 ? '#fff' : a; ctx.lineWidth = DH * (0.016 - k * 0.003);
          const ang = q * Math.PI * 3.4 + k * 2.1;
          ctx.beginPath(); ctx.arc(0, y, DH * (0.19 + k * 0.055), ang, ang + 0.95); ctx.stroke();
        }
      }
    } else if (anim === 'rise') {
      // 底部收束、顶部散开的光柱，两条正弦轨迹绕着它爬升
      const q = clamp((mf - 6) / 24, 0, 1);
      if (q > 0) {
        const g = ctx.createLinearGradient(0, 0, 0, -DH * 1.08);
        g.addColorStop(0, 'transparent'); g.addColorStop(0.55, a); g.addColorStop(1, 'transparent');
        ctx.globalAlpha = fade * 0.32; ctx.fillStyle = g;
        ctx.fillRect(-DH * 0.085, -DH * 1.08, DH * 0.17, DH * 1.08);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = DH * 0.009; ctx.globalAlpha = fade * 0.8;
        for (let k = 0; k < 2; k++) {
          ctx.beginPath();
          for (let i = 0; i <= 22; i++) {
            const t = i / 22, yy = -DH * 1.02 * t;
            const xx = Math.sin(t * Math.PI * 3.2 + q * 6 + k * 3) * DH * 0.16;
            i === 0 ? ctx.moveTo(xx, yy) : ctx.lineTo(xx, yy);
          }
          ctx.stroke();
        }
      }
    } else if (anim === 'phantom') {
      // 反手斜斩：一粗一细两条白线，粗的定位、细的给锋利感
      const q = clamp((mf - 4) / 12, 0, 1);
      if (q > 0) {
        ctx.globalAlpha = fade * 0.9; ctx.lineCap = 'round';
        ctx.strokeStyle = '#fff'; ctx.lineWidth = DH * 0.038;
        ctx.beginPath(); ctx.moveTo(-DH * 0.12, -DH * 0.26); ctx.lineTo(DH * 0.46, -DH * 0.82); ctx.stroke();
        ctx.strokeStyle = a; ctx.lineWidth = DH * 0.012;
        ctx.beginPath(); ctx.moveTo(-DH * 0.10, -DH * 0.28); ctx.lineTo(DH * 0.48, -DH * 0.84); ctx.stroke();
      }
    } else if (anim === 'wheel') {
      // 光轮越转越靠前，八根辐条让"转"读得出来（只有圆环看不出旋转）
      const q = clamp((mf - 10) / 18, 0, 1);
      if (q > 0) {
        const cx = DH * (0.22 + q * 0.28), cy = -DH * 0.52, r = DH * (0.17 + q * 0.07);
        const rot = q * Math.PI * 4;
        ctx.globalAlpha = fade * 0.9; ctx.strokeStyle = a; ctx.lineWidth = DH * 0.026;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = DH * 0.007; ctx.globalAlpha = fade * 0.75;
        for (let k = 0; k < 8; k++) {
          const ang = rot + k * Math.PI / 4;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * r * 0.32, cy + Math.sin(ang) * r * 0.32);
          ctx.lineTo(cx + Math.cos(ang) * r * 0.96, cy + Math.sin(ang) * r * 0.96);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  // ---------- 攻击特效基元 ----------
  // 挥击弧的几何：不同招式打的高度、半径、扫过方向都不一样。
  // 弧心放在身体【前方】而不是肩上——弧心在肩部时，画出来是头顶一圈光环，
  // 完全读不出"打出去"。放在身前，弧面就贴着拳锋/脚尖走，像一道月牙。
  swingParams(anim, kicking, big, huge, DH, tip) {
    const r = DH * (kicking ? 0.26 : 0.22) * (huge ? 1.30 : big ? 1.12 : 1);
    const a0 = kicking ? -0.75 : -1.05;
    const span = kicking ? 1.85 : 2.05;
    const w = DH * (kicking ? 0.034 : 0.030) * (huge ? 1.6 : big ? 1.25 : 1);
    // 圆心由肢体末端反推：弧扫到中段（aMid）时正好穿过拳锋/脚尖。
    // 没有 tip 时退回旧固定坐标，老浏览器拿不到分件元数据也不至于空白。
    const aMid = a0 + span * 0.72;
    const cx = tip ? tip[0] - Math.cos(aMid) * r : DH * (kicking ? 0.20 : 0.24);
    const cy = tip ? tip[1] - Math.sin(aMid) * r : -DH * (kicking ? 0.28 : 0.54);
    return { cx, cy, r, a0, span, w, tip };
  }

  // 帧画布上的肢体末端坐标 → 角色本地坐标（+x 正前方，原点在脚下中点）。
  // 与 rig.draw() 的对齐方式完全一致：水平按脚底中点，垂直按胯高。
  limbTip(rig, cv, which, DH) {
    const t = cv && cv.__tips && cv.__tips[which];
    if (!t) return null;
    const k = DH / rig.outH;
    const px = cv.__px == null ? rig.padX : cv.__px;
    const pt = cv.__pt == null ? 0 : cv.__pt;
    const footX = (px + rig.outW / 2) * k;
    const baseY = (pt + rig.outH + rig.padY) * k;
    return [t[0] * k - footX, t[1] * k - baseY];
  }

  // 扇形刀光：分成七段画，每段比上一段细一点，末端自然收成尖。
  // 每段三层——深色描边（浅色舞台上才有边界）、主题色、纯白芯。
  drawSwingArc(ctx, cx, cy, r, a0, a1, w, color, alpha) {
    if (alpha < 0.01 || w < 0.6 || a1 - a0 < 0.02) return;
    const N = 7;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N;
      const aa = a0 + (a1 - a0) * t0, ab = a0 + (a1 - a0) * t1;
      const ww = w * (0.25 + 0.75 * t0);
      const layers = [
        [ww + 3.2, 'rgba(14,10,22,0.45)', alpha * 0.9],
        [ww, color, alpha * 0.66],
        [Math.max(1, ww * 0.32), '#ffffff', alpha * 0.92]
      ];
      for (const [lw, lc, la] of layers) {
        ctx.globalAlpha = la;
        ctx.strokeStyle = lc;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.arc(cx, cy, r, aa, ab + 0.03);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  swingTip(sw, a) {
    return [sw.cx + Math.cos(a) * sw.r, sw.cy + Math.sin(a) * sw.r];
  }

  // 拳锋/脚尖的能量点：命中前一刻在肢体末端亮起来，给打击一个"落点"
  drawImpactDot(ctx, x, y, r, color, alpha) {
    if (alpha < 0.02) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,' + (0.92 * alpha).toFixed(3) + ')');
    g.addColorStop(0.42, color + 'aa');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = alpha * 0.9;
    ctx.lineWidth = Math.max(1, r * 0.13);
    ctx.beginPath();
    ctx.moveTo(x - r * 0.95, y); ctx.lineTo(x + r * 0.95, y);
    ctx.moveTo(x, y - r * 0.95); ctx.lineTo(x, y + r * 0.95);
    ctx.stroke();
    ctx.restore();
  }

  // 冲击锥：从挥击末端再往前推出去的一段。
  // 立绘是静姿，手臂靠蒙皮伸不出这一截（硬伸会把腰腹撕开），
  // 那就用光把"够到哪儿"画出来——街机格斗里这一层本来也承担了大半打击感。
  drawPunchCone(ctx, x, y, len, width, color, alpha) {
    if (alpha < 0.02 || len < 2) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(x, 0, x + len, 0);
    g.addColorStop(0, color + 'cc');
    g.addColorStop(0.45, 'rgba(255,255,255,' + (0.88 * alpha).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(x, y - width);
    ctx.quadraticCurveTo(x + len * 0.55, y - width * 0.72, x + len, y);
    ctx.quadraticCurveTo(x + len * 0.55, y + width * 0.72, x, y + width);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ---------- 武者：smallfigure.com 原创立绘 + 招式帧动画 ----------
  // 本地坐标统一约定：+x 是角色正前方。帧图在 rig.js 里按骨骼变形烘焙，
  // 这里只负责按状态取帧、镜像、残像和打击特效。
  drawFighter(ctx, f, alpha) {
    if (!f) return;
    const c = charById(f.charId);
    if (!c) return;
    const rig = this.rigs && this.rigs[c.id];
    const x = f.prev ? f.prev.x + (f.x - f.prev.x) * alpha : f.x;
    const y = f.prev ? f.prev.y + (f.y - f.prev.y) * alpha : f.y;
    const face = f.facing || 1;
    const DH = 300;                       // 立绘绘制高度（占屏近六成，街机比例）
    // 素材本身有默认朝向（诗人朝左，其余朝右）：先对齐素材，再按战况镜像
    const flip = face === (c.faceRight ? 1 : -1) ? 1 : -1;

    // 帧动画还没准备就绪（图片仍在解码 / 解码失败）：直接画静态立绘。
    // 以前的写法是 `if (!rig) return;`，加载慢一点的机器上人物会整场消失，
    // 看起来就像"画面不动"。
    if (!rig) {
      const img = this.sprites && this.sprites[c.id];
      if (!img || !img.complete || !img.naturalWidth) return;
      const w = DH * (img.naturalWidth / img.naturalHeight);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(flip, 1);
      ctx.drawImage(img, -w / 2, -DH, w, DH);
      ctx.restore();
      return;
    }

    const st = f.state;
    const moveName = (f.move && (f.move.name || f.move)) || '';
    const kicking = /脚|腿|踢|扫|旋|蝎|鹤/.test(moveName);
    const { anim, frame } = animFor(f, c);

    // 脚下环境光：角色站在哪，地面就亮一小块，人物不会像贴上去的
    const cg = ctx.createRadialGradient(x, GROUND_Y, 2, x, GROUND_Y, 74);
    cg.addColorStop(0, c.color + '1c'); cg.addColorStop(1, 'transparent');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(x, GROUND_Y + 2, 74, 20, 0, 0, 7); ctx.fill();

    ctx.save();
    ctx.translate(x, y);

    // 超必杀光环
    if (f.sflash > 0) {
      const r = 62 + (40 - f.sflash) * 2.2;
      const aura = ctx.createRadialGradient(0, -DH * .52, 5, 0, -DH * .52, r);
      aura.addColorStop(0, c.accent + 'cc'); aura.addColorStop(.42, c.color + '55'); aura.addColorStop(1, 'transparent');
      ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(0, -DH * .52, r, 0, 7); ctx.fill();
      ctx.save(); ctx.translate(0, -DH * .52); ctx.rotate(this.t * .004);
      ctx.strokeStyle = c.accent; ctx.lineWidth = 2; ctx.globalAlpha = .7;
      for (let k = 0; k < 8; k++) {
        const ang = k / 8 * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(Math.cos(ang) * (r - 20), Math.sin(ang) * (r - 20));
        ctx.lineTo(Math.cos(ang) * (r - 6), Math.sin(ang) * (r - 6)); ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.scale(flip, 1);

    // 冲刺残影：取前几帧，落在身后，形成格斗游戏的速度感。
    // 最后参数 peek=true —— 残影只复用已经烘好的帧，绝不为了残影去烘焙，
    // 否则一次出拳的烘焙量会翻三倍，慢机器当场卡住。
    if (st === 'attack' && (f.mf || 0) < 14) {
      ctx.globalAlpha = .13;
      rig.draw(ctx, anim, Math.max(0, frame - 3), -14, 0, 1, DH, null, true);
      ctx.globalAlpha = .22;
      rig.draw(ctx, anim, Math.max(0, frame - 1), -7, 0, 1, DH, null, true);
      ctx.globalAlpha = 1;
    }

    // 旋风腿的「旋转」靠这个读出来：五个残影沿椭圆轨迹绕着身体排开，
    // 主体永远正面朝人，但观众看到的是一团在转的影子。2D 立绘没法真转身，
    // 运动轨迹比形变可信得多。
    if (anim === 'spin' && (f.mf || 0) > 3) {
      const prog = clamp(((f.mf || 0) - 3) / 30, 0, 1);
      const base = prog * Math.PI * 2.0;
      for (let k = 4; k >= 1; k--) {
        const a = base - k * 0.78;
        const rx = Math.cos(a) * DH * 0.145;
        const ry = Math.sin(a) * DH * 0.075;
        ctx.globalAlpha = 0.20 - k * 0.032;
        rig.draw(ctx, anim, frame, rx, ry, 1, DH, null, true);
      }
      ctx.globalAlpha = 1;
    }

    if (f.flash > 0) {
      rig.draw(ctx, anim, frame, 0, 0, 1, DH);
      // ctx.filter 在老 Safari / 关掉硬件加速的环境里是静默失效的，
      // 那时改用 lighter 叠一层白，受击泛白的效果一样读得出来。
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.filterOk ? 0.9 : 0.55;
      if (this.filterOk) ctx.filter = 'brightness(1.85) saturate(.35)';
      rig.draw(ctx, anim, frame, 0, 0, 1, DH);
      ctx.restore();
    } else if (st === 'hitstun' || st === 'blockstun') {
      // 受击瞬间轻微泛白，读得出「被打到了」
      rig.draw(ctx, anim, frame, 0, 0, 1, DH);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = .18;
      if (this.filterOk) ctx.filter = 'brightness(1.6)';
      rig.draw(ctx, anim, frame, 0, 0, 1, DH);
      ctx.restore();
    } else {
      rig.draw(ctx, anim, frame, 0, 0, 1, DH);
    }

    // 旋风腿：人在转，但立绘永远是正面的。2D 格斗表现这招的标准解法是
    // 「龙卷风锥体」——从脚到胸口叠六层旋转椭圆弧，越往下越宽，
    // 再配两道跨越整段的大弧。观众看到的是一团在转的气，自然就相信人在转。
    if (anim === 'spin') {
      const prog = clamp((f.mf || 0) / 40, 0, 1);
      const fade = Math.sin(Math.min(1, prog) * Math.PI);
      const y0 = -DH * 0.66, y1 = -DH * 0.02;
      ctx.save();
      ctx.lineCap = 'round';
      // 先铺一层旋涡白雾，把「有一团气在转」这件事坐实
      const mist = ctx.createLinearGradient(0, y0, 0, y1);
      mist.addColorStop(0, 'rgba(255,255,255,0)');
      mist.addColorStop(0.45, 'rgba(255,255,255,' + (0.20 * fade).toFixed(3) + ')');
      mist.addColorStop(1, 'rgba(255,252,235,' + (0.10 * fade).toFixed(3) + ')');
      ctx.fillStyle = mist;
      ctx.beginPath();
      ctx.moveTo(-DH * 0.10, y1);
      ctx.quadraticCurveTo(-DH * 0.32, -DH * 0.34, -DH * 0.08, y0);
      ctx.lineTo(DH * 0.09, y0);
      ctx.quadraticCurveTo(DH * 0.33, -DH * 0.34, DH * 0.10, y1);
      ctx.closePath();
      ctx.fill();
      for (let k = 0; k < 6; k++) {
        const p = k / 5;
        const yy = y0 + (y1 - y0) * p;
        const rw = DH * (0.10 + p * 0.32);
        const rh = DH * (0.022 + p * 0.048);
        const a = prog * Math.PI * 3.4 + k * 0.85;
        ctx.globalAlpha = (0.78 - p * 0.36) * fade;
        ctx.beginPath();
        ctx.ellipse(0, yy, rw, rh, 0, a, a + 2.5);
        // 先描一层深色轮廓，浅背景上白线才有边界
        ctx.strokeStyle = 'rgba(18,14,26,.55)';
        ctx.lineWidth = (4.6 - p * 1.9) + 3.5;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4.6 - p * 1.9;
        ctx.stroke();
        // 反方向补一道，锥体才有厚度
        ctx.globalAlpha = (0.55 - p * 0.28) * fade;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(0, yy, rw * 0.94, rh * 0.9, 0, a + Math.PI, a + Math.PI + 1.9);
        ctx.stroke();
      }
      // 两道大弧：扫过整个身体，是"转"的主要线索
      for (let k = 0; k < 2; k++) {
        const a0 = -0.6 + prog * Math.PI * 2.2 + k * 1.7;
        ctx.globalAlpha = (0.72 - k * 0.22) * fade;
        ctx.beginPath();
        ctx.arc(0, -DH * 0.40, DH * (0.34 + k * 0.06), a0, a0 + 1.35);
        ctx.strokeStyle = 'rgba(18,14,26,.5)';
        ctx.lineWidth = (10 - k * 3) + 4;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 10 - k * 3;
        ctx.stroke();
      }
      // 脚下风压尘环
      ctx.globalAlpha = 0.42 * fade;
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, 0, DH * 0.44, DH * 0.075, 0, 0, 7); ctx.stroke();
      ctx.restore();
    }

    // ---------- 攻击效果 ----------
    // 招式本体的形变幅度有限（立绘是静姿，硬转会把肉撕开），所以"打出去"的
    // 读感主要由这一层承担：扇形弧光 + 拳锋能量 + 末端碎屑 + 频率线。
    // 全部画在镜像坐标系里，跟随角色朝向。
    if (st === 'attack' && anim !== 'spin') {
      const def = ANIMS[anim] || ANIMS.lp;
      const total = def.total || 20;
      const mf = f.mf || 0;
      // 判定窗口的估算：起手约占前 1/4，命中段在中段，收招在后 1/3
      const act0 = Math.max(1, Math.round(total * 0.22));
      const act1 = Math.round(total * 0.62);
      const big = anim === 'sup' || anim === 'sp' || anim === 'dp' || anim === 'chp' || anim === 'hk';
      const huge = anim === 'sup';
      // 五个新组合技各有专属光效，不再叠通用挥击弧（两种语言同时出现会互相打架）
      const custom = anim === 'beam' || anim === 'handspin' || anim === 'rise' || anim === 'phantom' || anim === 'wheel';
      // 取当前帧的真实拳锋/脚尖。peek 不触发烘焙，不会拖慢出帧。
      const tipCv = rig.peekFrame(anim, frame);
      let tip = this.limbTip(rig, tipCv, kicking ? 'footF' : 'handF', DH);
      if (kicking) {
        // 腿法不总由前腿执行：轻脚/扫腿会把后腿甩出去。取踢得更高、更靠前的
        // 那条腿，否则光效贴在支撑脚上，看起来像"腿在踢空气"。
        const tb = this.limbTip(rig, tipCv, 'footB', DH);
        if (tb && (!tip || tb[0] > tip[0] + 6 || tb[1] < tip[1] - 18)) tip = tb;
      }
      const swing = this.swingParams(anim, kicking, big, huge, DH, tip);
      if (custom) this.drawComboFx(ctx, anim, mf, def, tip, DH, c);

      // 弧光：整段 active + 一点收尾，随时间扫过去并淡出
      const raw = (mf - act0) / Math.max(1, act1 - act0);
      if (!custom && raw >= -0.35 && raw <= 1.5) {
        const p = clamp(raw, 0, 1.35);
        const head = clamp(p, 0, 1);
        // 弧从 a0 扫到 a0 + span*head，尾巴比头长一点，读起来像"刚扫过"
        const tail = Math.max(0, head - 0.75);
        const a0 = swing.a0 + swing.span * tail;
        const a1 = swing.a0 + swing.span * head;
        const fade = 1 - clamp((p - 0.85) / 0.5, 0, 1);
        this.drawSwingArc(ctx, swing.cx, swing.cy, swing.r, a0, a1,
          swing.w * fade, c.accent, fade * (huge ? 0.95 : 0.8));
        // 拳锋/脚尖能量点 + 向前推的冲击锥
        if (head > 0.2) {
          // 能量点直接落在肢体末端，再沿挥击方向偏一点，视觉重心在拳锋上。
          const hit = swing.tip
            ? [swing.tip[0] + Math.cos(a1) * swing.w, swing.tip[1] + Math.sin(a1) * swing.w]
            : this.swingTip(swing, a1);
          this.drawImpactDot(ctx, hit[0], hit[1], swing.w * (huge ? 2.2 : 1.6), c.accent, fade);
          const push = clamp((head - 0.2) / 0.55, 0, 1);
          const len = DH * (huge ? 0.32 : big ? 0.22 : 0.15) * push;
          this.drawPunchCone(ctx, hit[0], hit[1],
            len, swing.w * 1.15, c.accent, fade * 0.9);
        }
      }

      // 频率线：沿挥击方向拉三条细线，速度感来自这里
      const lineP = clamp((mf - act0 + 2) / 8, 0, 1);
      if (!custom && mf >= act0 - 1 && mf <= act1 + 2) {
        const la = (1 - lineP) * 0.5;
        ctx.save();
        ctx.globalAlpha = la;
        ctx.strokeStyle = '#fff';
        ctx.lineCap = 'round';
        const ly = swing.cy;
        for (let k = 0; k < 3; k++) {
          const yy = ly + (k - 1) * DH * 0.028;
          const len = DH * (0.20 + k * 0.05) * (0.5 + lineP * 0.7);
          ctx.lineWidth = k === 1 ? 2.6 : 1.4;
          ctx.beginPath();
          ctx.moveTo(swing.cx + swing.r * 0.44, yy);
          ctx.lineTo(swing.cx + swing.r * 0.44 + len, yy);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    ctx.restore();

    // 防御罩不随镜像变形，直接按世界朝向摆放
    if (f.guard) {
      ctx.save(); ctx.translate(face * 18, -DH * .46);
      ctx.strokeStyle = c.accent; ctx.globalAlpha = .48 + Math.sin(this.t * .02) * .14; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 42, -1.15, 1.15); ctx.stroke();
      ctx.globalAlpha = .2;
      ctx.beginPath(); ctx.arc(0, 0, 48, -1.05, 1.05); ctx.stroke();
      ctx.globalAlpha = 1; ctx.restore();
    }
    ctx.restore();
  }

  drawProjectile(ctx, p) {
    ctx.save(); ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
    if (p.kind === 'dragon') {
      ctx.strokeStyle = p.color; ctx.lineWidth = 4; ctx.globalAlpha = .85;
      for (let i = 0; i < 3; i++) {
        const y = (i - 1) * 10;
        ctx.beginPath();
        for (let x = -35; x <= 35; x += 5) {
          const yy = y + Math.sin(x * .2 + this.t * .02 + i) * 8;
          x === -35 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (p.kind === 'blade') {
      // 横斩光刃：楔形主体 + 白芯 + 三条尾迹，和圆球波一眼分得开
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = p.color; ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(-p.w / 2, 0); ctx.lineTo(p.w / 2, -p.h / 2);
      ctx.lineTo(p.w / 2, p.h / 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.95;
      ctx.beginPath(); ctx.moveTo(-p.w / 2 + 6, 0); ctx.lineTo(p.w / 2 - 4, -p.h / 5);
      ctx.lineTo(p.w / 2 - 4, p.h / 5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.globalAlpha = 0.5;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath(); ctx.moveTo(-p.w / 2, k * p.h * 0.45);
        ctx.lineTo(-p.w / 2 - 24, k * p.h * 0.18); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else {
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, p.w);
      g.addColorStop(0, '#fff'); g.addColorStop(.3, p.color); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.w, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.globalAlpha = .6; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(-10 + i * 10, 0, 6 + i * 3, 0, 7); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ---------- 命中星爆 ----------
  drawSparks(ctx) {
    if (!this.sparks.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.sparks) {
      const p = s.life / s.dur;            // 0 = 刚命中
      const grow = Math.min(1, p * 3.2);   // 迅速张开
      const fade = 1 - p;
      // 外扩彩色环，星爆的"圈"是街机感的一半
      if (p < 0.55) {
        ctx.globalAlpha = fade * 0.55;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = Math.max(1, (s.power >= 3 ? 6 : 4) * fade);
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, s.r * 0.72 * grow + 4, s.r * 0.58 * grow + 4, 0, 0, 7);
        ctx.stroke();
      }
      // 白核
      const core = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 0.55 * grow + 1);
      core.addColorStop(0, 'rgba(255,255,255,' + (0.95 * fade).toFixed(3) + ')');
      core.addColorStop(0.5, 'rgba(255,240,200,' + (0.5 * fade).toFixed(3) + ')');
      core.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.55 * grow + 1, 0, 7); ctx.fill();
      // 放射锐角
      ctx.strokeStyle = s.color;
      ctx.lineCap = 'round';
      for (let i = 0; i < s.n; i++) {
        const a = s.seed + (i / s.n) * Math.PI * 2;
        const len = s.r * grow * (0.45 + 0.55 * Math.abs(Math.sin(i * 2.399 + s.seed)));
        const w = (s.power >= 3 ? 5 : s.power === 2 ? 4 : 3) * fade;
        ctx.globalAlpha = fade * 0.9;
        ctx.lineWidth = Math.max(0.6, w);
        ctx.beginPath();
        ctx.moveTo(s.x + Math.cos(a) * len * 0.28, s.y + Math.sin(a) * len * 0.28);
        ctx.lineTo(s.x + Math.cos(a) * len, s.y + Math.sin(a) * len);
        ctx.stroke();
      }
      // 重击加一个十字强闪
      if (s.cross) {
        ctx.globalAlpha = fade * 0.55;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3 * fade + 1;
        ctx.beginPath();
        ctx.moveTo(s.x - s.r * grow, s.y); ctx.lineTo(s.x + s.r * grow, s.y);
        ctx.moveTo(s.x, s.y - s.r * grow * 0.7); ctx.lineTo(s.x, s.y + s.r * grow * 0.7);
        ctx.stroke();
      }
      s.life++;
    }
    ctx.restore();
    this.sparks = this.sparks.filter(s => s.life < s.dur);
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      const a = p.life / p.max;
      ctx.globalAlpha = a;
      if (p.ring) {
        ctx.strokeStyle = p.color; ctx.lineWidth = 3 * a;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.stroke();
        p.r += (p.maxR - p.r) * .3;
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * a, 0, 7); ctx.fill();
        p.x += p.vx; p.y += p.vy; p.vy += p.g || 0;
      }
      p.life--;
    }
    ctx.globalAlpha = 1;
    this.particles = this.particles.filter(p => p.life > 0);
  }

  // ---------- HUD ----------
  // 平行四边形血槽：街机味来自这个斜切，直条怎么看都像网页进度条
  _barPath(ctx, x, y, w, h, lean) {
    ctx.beginPath();
    ctx.moveTo(x + lean, y);
    ctx.lineTo(x + w + lean, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  }

  drawPortrait(ctx, c, x, y, size, left) {
    const port = this.ports && this.ports[c.id];
    const lean = left ? 9 : -9;
    ctx.save();
    this._barPath(ctx, x, y, size, size, lean);
    ctx.clip();
    ctx.fillStyle = c.dark || '#222';
    ctx.fillRect(x - 12, y, size + 24, size);
    if (port) {
      ctx.drawImage(port, x, y, size, size);
    } else {
      ctx.fillStyle = c.color;
      ctx.font = 'bold 34px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((c.en || '?')[0], x + size / 2, y + size / 2);
      ctx.textBaseline = 'alphabetic';
    }
    // 底部渐变压暗，名字压在上面也读得清
    const g = ctx.createLinearGradient(0, y + size * 0.55, 0, y + size);
    g.addColorStop(0, 'transparent'); g.addColorStop(1, 'rgba(0,0,0,.6)');
    ctx.fillStyle = g; ctx.fillRect(x, y + size * 0.55, size, size * 0.45);
    ctx.restore();
    // 金边
    this._barPath(ctx, x, y, size, size, lean);
    ctx.strokeStyle = '#e8b64c'; ctx.lineWidth = 2; ctx.stroke();
    this._barPath(ctx, x + 2.5, y + 2.5, size - 5, size - 5, lean);
    ctx.strokeStyle = 'rgba(255,240,200,.28)'; ctx.lineWidth = 1; ctx.stroke();
  }

  // ---- 输入记录显示 ----
  // 街机格斗左下角都有一排小箭头，告诉玩家"系统到底收到了什么"。搓招失败时
  // 能自己看出是手快了、手慢了还是方向错了；没有它，玩家只会觉得"必杀很难出"。
  pushInput(mask) {
    if (!this.inputHist) this.inputHist = [];
    this.inputHist.push(mask | 0);
    if (this.inputHist.length > 40) this.inputHist.shift();
  }

  drawInput(ctx) {
    const h = this.inputHist;
    if (!h || h.length < 2) return;
    const seq = [];
    for (let i = 0; i < h.length; i++) {
      const m = h[i];
      const d = inputArrow(m);
      const atk = (m & (BTN.LP | BTN.HP | BTN.LK | BTN.HK)) ? ((m & (BTN.HP | BTN.HK)) ? 2 : 1) : 0;
      const last = seq[seq.length - 1];
      if (!last || last.d !== d || (atk && atk !== last.atk)) seq.push({ d, atk });
    }
    const tail = seq.slice(-9);
    if (tail.length < 2) return;
    const x0 = 30, y0 = H - 33, step = 21;
    ctx.save();
    ctx.font = 'bold 15px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bw = tail.length * step + 12;
    ctx.fillStyle = 'rgba(6,10,18,.40)';
    ctx.beginPath();
    const r = 9;
    ctx.moveTo(x0 - 10 + r, y0 - 14);
    ctx.lineTo(x0 - 10 + bw - r, y0 - 14);
    ctx.quadraticCurveTo(x0 - 10 + bw, y0 - 14, x0 - 10 + bw, y0 - 14 + r);
    ctx.lineTo(x0 - 10 + bw, y0 + 14 - r);
    ctx.quadraticCurveTo(x0 - 10 + bw, y0 + 14, x0 - 10 + bw - r, y0 + 14);
    ctx.lineTo(x0 - 10 + r, y0 + 14);
    ctx.quadraticCurveTo(x0 - 10, y0 + 14, x0 - 10, y0 + 14 - r);
    ctx.lineTo(x0 - 10, y0 - 14 + r);
    ctx.quadraticCurveTo(x0 - 10, y0 - 14, x0 - 10 + r, y0 - 14);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < tail.length; i++) {
      const it = tail[i];
      const fresh = i === tail.length - 1;
      ctx.globalAlpha = fresh ? 1 : 0.28 + 0.6 * (i / tail.length);
      ctx.fillStyle = it.atk ? '#ffcf7a' : (fresh ? '#ffffff' : '#cfe4ff');
      ctx.fillText(it.d, x0 + i * step, y0 - (it.atk ? 3 : 0));
      if (it.atk) {
        ctx.font = 'bold 9px "Microsoft YaHei",sans-serif';
        ctx.fillText(it.atk === 2 ? 'H' : 'L', x0 + i * step, y0 + 9);
        ctx.font = 'bold 15px "Microsoft YaHei",sans-serif';
      }
    }
    ctx.restore();
  }

  drawHUD(ctx, s) {
    // 顶部渐变
    const g = ctx.createLinearGradient(0, 0, 0, 146);
    g.addColorStop(0, 'rgba(4,7,14,.78)'); g.addColorStop(.72, 'rgba(4,7,14,.30)'); g.addColorStop(1, 'transparent');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 146);

    const BW = 372, BH = 21;
    for (let i = 0; i < 2; i++) {
      const f = s.p[i];
      if (!f) continue;
      const c = charById(f.charId) || { accent: '#fff', color: '#fff', en: '', artEn: '', dark: '#222' };
      const left = i === 0;
      const lean = left ? 10 : -10;
      const px = left ? 24 : W - 24 - 68;
      const bx = left ? 104 : W - 104 - BW;
      const by = 26;

      this.drawPortrait(ctx, c, px, 16, 68, left);

      // 名字 + 流派：右侧要往左让出名字宽度，否则两者会压在一起
      ctx.textAlign = left ? 'left' : 'right';
      ctx.fillStyle = c.accent;
      ctx.font = 'bold 15px "Microsoft YaHei",sans-serif';
      const nameX = left ? bx + 4 : bx + BW - 4;
      const nameW = ctx.measureText(c.en || c.id).width;
      ctx.fillText(c.en || c.id, nameX, by - 6);
      ctx.fillStyle = 'rgba(255,255,255,.45)';
      ctx.font = '11px "Microsoft YaHei",sans-serif';
      ctx.fillText(c.artEn || '', left ? nameX + nameW + 10 : nameX - nameW - 10, by - 6);

      // 血量比例
      const ratio = clamp((Number(f.hp) || 0) / MAX_HP, 0, 1);
      // 损伤残影：只降不升，比真实血量慢半拍
      if (this.hpGhost[i] > ratio) this.hpGhost[i] = Math.max(ratio, this.hpGhost[i] - Math.max(0.008, (this.hpGhost[i] - ratio) * 0.06));
      else this.hpGhost[i] = ratio;
      const ghost = this.hpGhost[i];

      // 外框
      this._barPath(ctx, bx - 4, by - 2, BW + 8, BH + 8, lean);
      ctx.fillStyle = 'rgba(6,9,16,.82)'; ctx.fill();
      ctx.strokeStyle = 'rgba(232,182,76,.85)'; ctx.lineWidth = 2; ctx.stroke();

      // 损伤残影（掉血后立刻出现的暖色拖尾，慢慢退回）
      ctx.save();
      this._barPath(ctx, bx, by + 2, BW, BH, lean);
      ctx.clip();
      const gw = BW * ghost;
      const gx = left ? bx - 10 : bx + BW - gw;
      ctx.fillStyle = 'rgba(255,138,96,.62)';
      ctx.fillRect(gx, by + 2, gw + 10, BH);
      ctx.restore();

      // 实际血量
      ctx.save();
      this._barPath(ctx, bx, by + 2, BW, BH, lean);
      ctx.clip();
      const hw = BW * ratio;
      const hx = left ? bx - 10 : bx + BW - hw;
      const low = ratio <= 0.25;
      const hg = ctx.createLinearGradient(0, by, 0, by + BH);
      if (left) {
        hg.addColorStop(0, '#ff8a5c'); hg.addColorStop(0.45, '#e8483d'); hg.addColorStop(1, '#a3211c');
      } else {
        hg.addColorStop(0, '#7fd8ff'); hg.addColorStop(0.45, '#3fa9f5'); hg.addColorStop(1, '#1a5b9c');
      }
      ctx.fillStyle = hg;
      if (low) {
        // 残血闪烁，一眼看出危险
        const blink = 0.55 + 0.45 * Math.sin(this.t * 0.018);
        ctx.globalAlpha = blink;
      }
      ctx.fillRect(hx, by + 2, hw + 10, BH);
      ctx.globalAlpha = 1;
      // 顶部高光
      const gloss = ctx.createLinearGradient(0, by + 2, 0, by + BH * 0.55);
      gloss.addColorStop(0, 'rgba(255,255,255,.34)'); gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(hx, by + 2, hw + 10, BH * 0.55);
      ctx.restore();

      // 气槽：分段刻度更像街机
      const MW = 252, MH = 9;
      const mx0 = left ? bx : bx + BW - MW;
      const my0 = by + BH + 12;
      this._barPath(ctx, mx0, my0, MW, MH, lean);
      ctx.fillStyle = 'rgba(6,9,16,.8)'; ctx.fill();
      ctx.strokeStyle = 'rgba(232,182,76,.45)'; ctx.lineWidth = 1; ctx.stroke();
      const mRatio = clamp((Number(f.meter) || 0) / MAX_METER, 0, 1);
      ctx.save();
      this._barPath(ctx, mx0, my0, MW, MH, lean);
      ctx.clip();
      const mw = MW * mRatio;
      if (mRatio >= 1) {
        const pulse = 0.75 + 0.25 * Math.sin(this.t * 0.012);
        ctx.shadowColor = 'rgba(255,220,140,' + pulse.toFixed(2) + ')';
        ctx.shadowBlur = 12;
      }
      const mGrad = ctx.createLinearGradient(mx0, 0, mx0 + MW, 0);
      mGrad.addColorStop(0, '#ffb347'); mGrad.addColorStop(0.6, '#ffd980'); mGrad.addColorStop(1, '#fff6d8');
      ctx.fillStyle = mGrad;
      ctx.fillRect(left ? mx0 - 8 : mx0 + MW - mw, my0, mw + 8, MH);
      ctx.restore();
      // 分段线
      ctx.strokeStyle = 'rgba(6,9,16,.75)'; ctx.lineWidth = 1.5;
      for (let k = 1; k < 5; k++) {
        const xx = mx0 + (MW / 5) * k;
        ctx.beginPath(); ctx.moveTo(xx, my0); ctx.lineTo(xx - lean * 0.4, my0 + MH); ctx.stroke();
      }
      if (mRatio >= 1) {
        const pulse = 0.7 + 0.3 * Math.sin(this.t * 0.012);
        ctx.fillStyle = 'rgba(255,242,200,' + pulse.toFixed(2) + ')';
        ctx.font = 'bold 10px "Microsoft YaHei",sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('MAX', mx0 + MW / 2, my0 + 8);
      }

      // 回合胜点（菱形）
      for (let k = 0; k < 2; k++) {
        const dx = left ? bx + 6 + k * 20 : bx + BW - 6 - k * 20;
        const dy = my0 + 20;
        ctx.save(); ctx.translate(dx, dy); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = k < f.wins ? c.color : 'rgba(255,255,255,.14)';
        ctx.fillRect(-5, -5, 10, 10);
        ctx.strokeStyle = 'rgba(232,182,76,.8)'; ctx.lineWidth = 1; ctx.strokeRect(-5, -5, 10, 10);
        ctx.restore();
      }

      // 连击：斜体大数字 + 弹一下
      if (f.combo > 1) {
        const pop = clamp(this.comboPop[i] / 26, 0, 1);
        const k = 1 + pop * 0.42;
        const cx = left ? 258 : W - 258;
        const cy = 186;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(k, k);
        ctx.rotate(left ? -0.06 : 0.06);
        ctx.textAlign = 'center';
        ctx.font = 'italic 900 46px "Microsoft YaHei",sans-serif';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(10,14,22,.9)';
        ctx.strokeText(String(f.combo), 0, 0);
        const cg2 = ctx.createLinearGradient(0, -34, 0, 8);
        cg2.addColorStop(0, '#fffbe8'); cg2.addColorStop(1, '#ffb347');
        ctx.fillStyle = cg2;
        ctx.fillText(String(f.combo), 0, 0);
        ctx.font = 'italic bold 16px "Microsoft YaHei",sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeText('HITS', 0, 20);
        ctx.fillStyle = '#ffd980';
        ctx.fillText('HITS', 0, 20);
        ctx.restore();
      }
      if (this.comboPop[i] > 0) this.comboPop[i] -= 1;
    }

    // 计时器：八角框
    const cx = W / 2, cy = 52, R = 40;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + k * Math.PI / 4;
      const px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R * 0.96;
      k === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(6,9,16,.85)'; ctx.fill();
    ctx.strokeStyle = 'rgba(232,182,76,.9)'; ctx.lineWidth = 2; ctx.stroke();

    const secs = Math.max(0, Math.ceil((Number(s.t) || 0) / 60));
    const urgent = secs <= 10;
    ctx.fillStyle = urgent ? '#ff6b5b' : '#ffd980';
    if (urgent) {
      // 读秒阶段多一层外发光，紧张感全靠它
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(this.t * 0.02);
      const eg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 62);
      eg.addColorStop(0, '#ff6b5b'); eg.addColorStop(1, 'transparent');
      ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(cx, cy, 62, 0, 7); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ff8a7a';
    }
    ctx.font = 'bold 32px "Impact","Arial Black",monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(secs).padStart(2, '0'), cx, cy + 1);
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = 'rgba(232,182,76,.9)';
    ctx.font = 'bold 11px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ROUND ' + (Number(s.r) || 1), cx, cy + R + 16);
    // 舞台名：中文在前，玩家一眼知道这局在哪打。
    // 浅色场景必须用深字，白字在雪原/酒肆上等于隐身（实测 alpha .28 的白色完全看不见）
    const st = STAGES[this.stageIndex] || STAGES[0];
    const dark = st.id !== 'night' && st.id !== 'forge';
    ctx.fillStyle = dark ? 'rgba(38,20,32,.62)' : 'rgba(255,255,255,.42)';
    ctx.font = '10px "Microsoft YaHei",sans-serif';
    ctx.fillText((st.cn ? st.cn + ' · ' : '') + st.name.toUpperCase(), cx, cy + R + 30);
  }

  // ---------- 超必杀斜切特写 ----------
  drawCutIn(ctx) {
    const cut = this.cut;
    if (!cut) return;
    const p = 1 - cut.t / cut.max;          // 0 -> 1
    // 进场 0~0.18，停留到 0.75，退场
    const inK = clamp(p / 0.16, 0, 1);
    const outK = clamp((p - 0.78) / 0.22, 0, 1);
    const vis = inK * (1 - outK);
    if (vis <= 0.01) { cut.t--; if (cut.t <= 0) this.cut = null; return; }
    const c = charById(cut.char) || { color: '#ffcf7a', accent: '#fff', en: '', name: '' };
    const left = cut.side === 0;
    const bandH = 168;
    const y0 = H * 0.5 - bandH * 0.5 + (left ? -22 : 22);
    const slide = (1 - inK) * (left ? -W : W) - outK * (left ? W : W) * 0.6;

    ctx.save();
    ctx.translate(slide, 0);
    // 斜切带
    ctx.beginPath();
    if (left) {
      ctx.moveTo(-40, y0 - 26); ctx.lineTo(W + 60, y0 + 26);
      ctx.lineTo(W + 60, y0 + bandH + 26); ctx.lineTo(-40, y0 + bandH - 26);
    } else {
      ctx.moveTo(-40, y0 + 26); ctx.lineTo(W + 60, y0 - 26);
      ctx.lineTo(W + 60, y0 + bandH - 26); ctx.lineTo(-40, y0 + bandH + 26);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(4,6,12,.95)';
    ctx.fill();
    ctx.save(); ctx.clip();
    // 带内速度线
    ctx.strokeStyle = c.color; ctx.globalAlpha = .35; ctx.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const yy = y0 - 30 + i * 9;
      const off = (this.t * 0.6 + i * 37) % (W + 200) - 100;
      ctx.beginPath(); ctx.moveTo(off, yy); ctx.lineTo(off + 90 + (i % 5) * 30, yy - 20); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 带内染色
    const cg = ctx.createLinearGradient(left ? 0 : W, 0, left ? W : 0, 0);
    cg.addColorStop(0, c.color + '00'); cg.addColorStop(0.5, c.color + '55'); cg.addColorStop(1, c.color + '00');
    ctx.fillStyle = cg; ctx.fillRect(0, y0 - 40, W, bandH + 80);
    ctx.restore();
    // 金线
    ctx.strokeStyle = '#e8b64c'; ctx.lineWidth = 2;
    ctx.beginPath();
    if (left) {
      ctx.moveTo(-40, y0 - 26); ctx.lineTo(W + 60, y0 + 26);
      ctx.moveTo(-40, y0 + bandH - 26); ctx.lineTo(W + 60, y0 + bandH + 26);
    } else {
      ctx.moveTo(-40, y0 + 26); ctx.lineTo(W + 60, y0 - 26);
      ctx.moveTo(-40, y0 + bandH + 26); ctx.lineTo(W + 60, y0 + bandH - 26);
    }
    ctx.stroke();

    // 头像特写
    const port = this.ports && this.ports[c.id];
    const P = 150;
    const pxc = left ? 210 : W - 210;
    if (port) {
      ctx.save();
      ctx.translate(pxc, y0 + bandH / 2);
      ctx.rotate(left ? -0.05 : 0.05);
      const glow = ctx.createRadialGradient(0, 0, 16, 0, 0, P * 0.62);
      glow.addColorStop(0, c.accent + '66'); glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, P * 0.62, 0, 7); ctx.fill();
      ctx.drawImage(port, -P / 2, -P / 2, P, P);
      ctx.restore();
    }
    // 招式名
    ctx.textAlign = left ? 'left' : 'right';
    const tx = left ? 320 : W - 320;
    ctx.font = '900 40px "Microsoft YaHei",sans-serif';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(6,9,16,.9)';
    const title = (c.name || '') + ' · ' + (cut.name || 'SUPER');
    ctx.strokeText(title, tx, y0 + bandH / 2 + 6);
    const tg = ctx.createLinearGradient(0, y0 + 40, 0, y0 + bandH);
    tg.addColorStop(0, '#fffbe8'); tg.addColorStop(1, '#e8b64c');
    ctx.fillStyle = tg;
    ctx.fillText(title, tx, y0 + bandH / 2 + 6);
    ctx.font = 'bold 14px "Microsoft YaHei",sans-serif';
    ctx.fillStyle = c.accent;
    ctx.fillText('S U P E R   A R T S', tx, y0 + bandH / 2 + 32);
    ctx.restore();

    cut.t--;
    if (cut.t <= 0) this.cut = null;
  }

  drawAnnouncer(ctx, s) {
    if (!s) return;
    let text = '', sub = '', hot = false;
    if (s.phase === 'intro') {
      const p = s.pf;
      if (p < 45) { text = 'ROUND ' + s.r; sub = 'GET READY'; }
      else { text = 'FIGHT!'; sub = 'BEGIN!'; hot = true; }
    } else if (s.phase === 'roundEnd') {
      if (s.rw === -1) { text = 'DRAW'; sub = 'NO CONTEST'; }
      else { text = 'K.O.'; sub = 'PLAYER ' + (s.rw + 1) + ' WINS'; hot = true; }
    } else if (s.phase === 'matchEnd') {
      text = s.winner < 0 ? 'DRAW' : 'WIN';
      sub = s.winner < 0 ? 'NO CONTEST' : 'PLAYER ' + (s.winner + 1) + ' WINS THE MATCH';
      hot = true;
    }
    if (!text) return;
    const age = Number(s.pf) || 0;
    const scale = 1 + Math.max(0, 1 - age / 12) * .5;
    const shake = hot && age < 10 ? (10 - age) * 0.9 : 0;

    if (hot) {
      // 放射速度线，把"宣布"这件事砸进画面
      ctx.save();
      ctx.translate(W / 2, H / 2 - 40);
      ctx.globalAlpha = Math.max(0, 0.24 - age * 0.004);
      ctx.fillStyle = '#ffd980';
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2 + this.t * 0.0004;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 90, Math.sin(a) * 90);
        ctx.arc(0, 0, 620, a - 0.02, a + 0.02);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.translate(W / 2 + (Math.random() - .5) * shake, H / 2 - 40 + (Math.random() - .5) * shake);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.font = '900 88px "Impact","Arial Black","Microsoft YaHei",sans-serif';
    ctx.lineWidth = 9; ctx.strokeStyle = '#0a0e16'; ctx.strokeText(text, 0, 0);
    const g = ctx.createLinearGradient(0, -56, 0, 22);
    g.addColorStop(0, '#fffbe8'); g.addColorStop(0.55, '#ffd980'); g.addColorStop(1, '#d18b1f');
    ctx.fillStyle = g; ctx.fillText(text, 0, 0);
    ctx.font = 'bold 20px "Microsoft YaHei",sans-serif';
    ctx.lineWidth = 5; ctx.strokeStyle = '#0a0e16'; ctx.strokeText(sub, 0, 38);
    ctx.fillStyle = '#fff'; ctx.fillText(sub, 0, 38);
    ctx.restore();
  }

  drawDamage(ctx) {
    for (const d of this.dmgText) {
      const a = clamp(d.life / 62, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = d.color; ctx.font = 'bold 24px "Arial Black",monospace'; ctx.textAlign = 'center';
      ctx.strokeStyle = '#000'; ctx.lineWidth = 4;
      ctx.strokeText('-' + d.v, d.x, d.y);
      ctx.fillText('-' + d.v, d.x, d.y);
      d.y -= 1.1; d.life--;
    }
    ctx.globalAlpha = 1;
    this.dmgText = this.dmgText.filter(d => d.life > 0);
  }
}
