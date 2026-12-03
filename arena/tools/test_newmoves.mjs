// 新组合技 / 搓招的纯逻辑回归
// 用法：node tools/test_newmoves.mjs
import { FightEngine } from '../shared/engine.js';
import { BTN, MAX_METER } from '../shared/consts.js';

const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e !== undefined ? ' :: ' + e : '')); };

function fresh(which = 0, meter = MAX_METER) {
  const e = new FightEngine('longying', 'tiesha', 7);
  e.phase = 'fight'; e.phaseFrame = 0; e.time = 99 * 60;
  e.p[0].x = 380; e.p[1].x = 470;
  e.p[0].facing = 1; e.p[1].facing = -1;
  e.p[which].meter = meter;
  return e;
}
function collect(e, steps, tail = 40) {
  const evs = [];
  for (const s of steps) { e.step(whichInput(e, s), 0); evs.push(...e.drainEvents()); }
  for (let i = 0; i < tail; i++) { e.step(0, 0); evs.push(...e.drainEvents()); }
  return evs;
}
// 默认测 0 号玩家；steps 已含完整位掩码，原样返回
function whichInput(e, s) { return s; }
const types = evs => evs.map(x => x.type).join(',');
const { LP, HP, LK, HK, RIGHT: F, DOWN: D, LEFT: B } = BTN;

// 1. LP + HP → 光波刃，并生成 blade 飞行道具
{
  const e = fresh(0, 60);
  const evs = collect(e, [LP | HP]);
  ok('LP+HP 出光波刃', evs.some(x => x.type === 'beam'), types(evs));
  ok('光波刃生成 blade 飞行道具', evs.some(x => x.type === 'projectile' && x.kind === 'blade'), types(evs));
  ok('光波刃消耗气力', e.p[0].meter < 60, 'meter=' + e.p[0].meter);
}

// 2. LK + HK → 倒立风车，四段命中
{
  const e = fresh();
  e.p[1].x = 424;
  const evs = collect(e, [LK | HK]);
  ok('LK+HK 出倒立风车', evs.some(x => x.type === 'handspin'), types(evs));
  const hits = evs.filter(x => x.type === 'hit').length;
  ok('倒立风车打出多段', hits >= 2, 'hits=' + hits);
}

// 3. LP + HK → 旋身升龙，带无敌帧
{
  const e = fresh(0, 60);
  const evs = collect(e, [LP | HK]);
  ok('LP+HK 出旋身升龙', evs.some(x => x.type === 'rise'), types(evs));
  ok('升龙带无敌帧', !!(e.p[0].move && e.p[0].move.invuln), JSON.stringify(e.p[0].move && e.p[0].move.invuln));
}

// 4. HP + LK → 影袭，瞬移到对手身后并回身
{
  const e = fresh(0, 60);
  const x0 = e.p[0].x, face0 = e.p[0].facing;
  const evs = collect(e, [HP | LK], 1);
  ok('HP+LK 出影袭', evs.some(x => x.type === 'phantom'), types(evs));
  ok('影袭移动到对手身后', Math.abs(e.p[0].x - x0) > 20, `x ${x0}->${e.p[0].x}`);
  ok('影袭后朝向翻转', e.p[0].facing !== face0, `facing ${face0}->${e.p[0].facing}`);
}

// 5. →↓→ + K → 风火轮（不能被 623 升龙掌截走）
{
  const e = fresh(0, 80);
  const evs = collect(e, [F, D, F | LK]);
  ok('搓 626+K 出风火轮', evs.some(x => x.type === 'wheel'), types(evs));
  ok('风火轮不会被升龙掌截走', !evs.some(x => x.type === 'special'), types(evs));
}

// 6. 气不足时光波刃退化为普通拳，不会白放
{
  const e = fresh(0, 10);
  const evs = collect(e, [LP | HP], 3);
  ok('气不足不出光波刃', !evs.some(x => x.type === 'beam'), types(evs));
  ok('气不足仍能出普通拳', evs.some(x => x.type === 'swing'), types(evs));
}

// 7. 面朝左的角色（右侧玩家）组合键依然成立
{
  const e = fresh();
  e.p[1].meter = 60;
  const evs = [];
  evs.push(...(() => { e.step(0, LP | HP); return e.drainEvents(); })());
  for (let i = 0; i < 20; i++) { e.step(0, 0); evs.push(...e.drainEvents()); }
  ok('右侧角色也能用组合键', evs.some(x => x.type === 'beam' && x.side === 1), types(evs));
}

// 8. 倒立风车不耗气（攒气技）
{
  const e = fresh(0, 20);
  collect(e, [LK | HK], 20);
  ok('倒立风车不扣气', e.p[0].meter >= 20, 'meter=' + e.p[0].meter);
}

// 9. 真人手速：两键不可能同一帧按下，第二键在起手窗口补上必须能取消成组合技
{
  const e = fresh(0, 60);
  const evs = [];
  e.step(LP, 0); evs.push(...e.drainEvents());          // 先按轻拳，已出普通拳
  e.step(LP | HP, 0); evs.push(...e.drainEvents());     // 下一帧补上重拳
  for (let i = 0; i < 30; i++) { e.step(0, 0); evs.push(...e.drainEvents()); }
  ok('错帧按双拳仍能出光波刃', evs.some(x => x.type === 'beam'), types(evs));
}

console.log(`\n===== ${results.filter(r => r.pass).length}/${results.length} PASS =====`);
if (results.some(r => !r.pass)) process.exitCode = 1;
