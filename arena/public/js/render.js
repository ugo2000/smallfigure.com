// 视差场景 / smallfigure.com 原创立绘角色 / 粒子特效 / HUD
//
// 画面语言参照街机格斗（KOF 系）：
//   · 命中「星爆」——白色锐角放射 + 彩色外环，冲击瞬间读得出来
//   · 冲击变焦——重击时镜头朝落点轻微推近再弹回，比单纯抖屏有力
//   · 血槽损伤拖影——真实血量瞬间掉，白色残影慢慢追，掉血量一目了然
//   · 角色头像框 + 分段气槽 + 八角计时器
//   · 超必杀斜切特写（cut-in）
import { STAGE_W, GROUND_Y, MAX_HP, MAX_METER, CHARACTERS, charById, BTN } from '../shared/consts.js';
import { SpriteRig, animFor, beginRenderFrame, ANIMS } from './rig.js';

const W = STAGE_W, H = 540;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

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

const STAGES = [
  { id:'temple', name:'Morning Temple', sky:['#ffe6bb','#f2a96b','#8e4f4a'], far:'#7a4d58', mid:'#3d3048', near:'#211d30', ground:'#2a2333', deep:'#120b16', moon:'#fff2d0', accent:'#ffcf7a', tint:'rgba(255,170,90,.07)' },
  { id:'bamboo', name:'Whispering Bamboo', sky:['#dcf3e6','#8fc4ae','#3f7d72'], far:'#3c6e68', mid:'#274f4d', near:'#173634', ground:'#1b3330', deep:'#07120f', moon:'#f2fff6', accent:'#9ff3c8', tint:'rgba(120,255,200,.055)' },
  { id:'arena',  name:'Moonlit Ring', sky:['#0d1730','#243566','#4a3a6e'], far:'#2d2a55', mid:'#1c1c3c', near:'#111128', ground:'#191930', deep:'#05050e', moon:'#eef2ff', accent:'#8fb6ff', tint:'rgba(120,160,255,.08)' }
];

export class Renderer {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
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
          // 烘焙高度 216，绘制时放大到 272。街机格斗里人物要占屏幕六成左右才够气势，
          // 放大倍率控制在 1.26 以内，柔笔触立绘看不出损失。
          this.rigs[c.id] = new SpriteRig(img, c.id, 216);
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
    }
  }

  setStage(i) { this.stageIndex = i % STAGES.length; }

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
    beginRenderFrame(6);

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

    // 月/日
    const mx = W * 0.72 - this.camX * 0.06, my = 110;
    const mg = ctx.createRadialGradient(mx, my, 8, mx, my, 150);
    mg.addColorStop(0, s.moon); mg.addColorStop(.28, s.accent + 'b0'); mg.addColorStop(1, 'transparent');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 150, 0, 7); ctx.fill();
    ctx.fillStyle = s.moon; ctx.beginPath(); ctx.arc(mx, my, 42, 0, 7); ctx.fill();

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
    else if (s.id === 'bamboo') this.drawBamboo(ctx, s);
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

    // 前景遮挡：只在竹林舞台保留两根近景竹子，视差拉出纵深。
    // 其它舞台不再放灰方块——那种生硬的矩形看起来像没画完，不如干净。
    if (s.id === 'bamboo') {
      ctx.save();
      ctx.fillStyle = s.near; ctx.globalAlpha = .62;
      for (const x of [52, W - 70]) {
        ctx.fillRect(x, 0, 18, H);
        for (let y = 50; y < 420; y += 96) ctx.fillRect(x - 22, y, 62, 6);
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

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
        // 竹节
        ctx.lineWidth = Math.max(1, L.w * 0.28);
        for (let y = topY + 34; y < 396; y += 56) {
          const t = (y - topY) / (402 - topY);
          const nx = x + sway * (1 - t);
          ctx.beginPath(); ctx.moveTo(nx - L.w * 0.9, y); ctx.lineTo(nx + L.w * 0.9, y); ctx.stroke();
        }
        // 叶簇
        for (let y = topY + 26; y < topY + 170; y += 44) {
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
    const DH = 272;                       // 立绘绘制高度（占屏近六成，街机比例）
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

    // 出招瞬间的速度线：贴着打击高度横扫，短暂出现，不遮挡人物
    if (st === 'attack' && anim !== 'spin' && (f.mf || 0) >= 2 && (f.mf || 0) <= 12) {
      const t = 1 - Math.abs(((f.mf || 0) - 7) / 5);
      const py = -DH * (kicking ? .30 : .58);
      // 挥击弧光
      const arcP = clamp(((f.mf || 0) - 2) / 8, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.5 * Math.max(0, t);
      ctx.strokeStyle = c.accent; ctx.lineCap = 'round';
      ctx.lineWidth = kicking ? 7 : 5;
      ctx.beginPath();
      ctx.arc(DH * 0.12, py, DH * 0.30, -0.9 + arcP * 0.5, 0.35 + arcP * 0.5);
      ctx.stroke();
      ctx.globalAlpha = 0.28 * Math.max(0, t);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(DH * 0.12, py, DH * 0.30, -0.9 + arcP * 0.5, 0.35 + arcP * 0.5);
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = .38 * Math.max(0, t);
      ctx.strokeStyle = c.accent; ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const yy = py + (k - 1) * 9;
        ctx.lineWidth = k === 1 ? 3 : 1.6;
        ctx.beginPath();
        ctx.moveTo(DH * .16, yy);
        ctx.lineTo(DH * (.16 + (k === 1 ? .26 : .17)), yy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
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
    // 舞台名
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.font = '10px "Microsoft YaHei",sans-serif';
    ctx.fillText((STAGES[this.stageIndex] || STAGES[0]).name.toUpperCase(), cx, cy + R + 30);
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
