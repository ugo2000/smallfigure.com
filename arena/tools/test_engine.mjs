// 格斗引擎纯逻辑回归：朝向、击退方向、防御方向、飞行道具
// 用法：node tools/test_engine.mjs
import { FightEngine } from '../shared/engine.js';
import { BTN, GROUND_Y } from '../shared/consts.js';

const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e !== undefined ? ' :: ' + e : '')); };

function fresh() {
  const e = new FightEngine('longying', 'tiesha', 7);
  e.phase = 'fight'; e.phaseFrame = 0; e.time = 99 * 60;
  e.p[0].x = 400; e.p[1].x = 430;   // 左侧攻击者，右侧防御者，距离在轻拳判定内
  e.p[0].facing = 1; e.p[1].facing = -1;
  return e;
}
function run(e, a, b, frames) {
  for (let i = 0; i < frames; i++) e.step(i === 0 ? a : 0, i === 0 ? b : 0);
}

// 1. 基础朝向
{
  const e = fresh();
  run(e, 0, 0, 3);
  ok('左侧朝右 / 右侧朝左', e.p[0].facing === 1 && e.p[1].facing === -1,
    `${e.p[0].facing},${e.p[1].facing}`);
}

// 2. 受击击退：右侧角色必须被推向右（远离左侧攻击者）
{
  const e = fresh();
  e.step(BTN.LP, 0);
  for (let i = 0; i < 40 && e.p[1].state !== 'hitstun'; i++) e.step(0, 0);
  const hit = e.p[1].hp < 1000;
  ok('轻拳命中右侧角色', hit, `hp=${e.p[1].hp}`);
  ok('受击者被推离攻击者（vx>0）', hit && e.p[1].vx > 0, `vx=${e.p[1].vx.toFixed(2)}`);
}

// 3. 防御：按住后退键（右侧角色按右）应挡住正面攻击
{
  const e = fresh();
  e.step(BTN.LP, BTN.RIGHT);
  for (let i = 0; i < 40 && e.p[1].state !== 'blockstun' && e.p[1].state !== 'hitstun'; i++) e.step(0, BTN.RIGHT);
  ok('正面后退可防御（未进入受击硬直）', e.p[1].state === 'blockstun', `state=${e.p[1].state} hp=${e.p[1].hp}`);
  ok('防御伤害被大幅削减', e.p[1].hp > 980, `hp=${e.p[1].hp}`);
  ok('防御击退同样远离攻击者（vx>0）', e.p[1].vx > 0, `vx=${e.p[1].vx.toFixed(2)}`);
}

// 4. 背后攻击不该被防御
{
  const e = fresh();
  e.p[0].x = 470; e.p[1].x = 440;  // 攻击者跑到右侧角色背后
  e.p[0].facing = -1; e.p[1].facing = 1;
  e.step(BTN.LP, BTN.RIGHT);
  for (let i = 0; i < 40 && e.p[1].state !== 'blockstun' && e.p[1].state !== 'hitstun'; i++) e.step(0, BTN.RIGHT);
  ok('背后攻击不被防御', e.p[1].state !== 'blockstun', `state=${e.p[1].state}`);
}

// 5. 对手越过身后时，攻击中的角色也要转身
{
  const e = fresh();
  e.p[0].state = 'attack'; e.p[0].move = e.p[0].moves.lp; e.p[0].moveFrame = 2;
  e.p[1].x = 180;  // 对手跳到左侧
  e.step(0, 0);
  ok('攻击中对手越身后自动转身', e.p[0].facing === -1, `facing=${e.p[0].facing}`);
}

// 6. 飞行道具朝 facing 方向飞
{
  const e = fresh();
  e.p[0].meter = 100;
  e.step(BTN.SP, 0);
  const proj = e.projectiles[0];
  ok('龙吟波朝右发射', !!proj && proj.vx > 0 && proj.x > e.p[0].x, proj ? `vx=${proj.vx} x=${proj.x}` : 'no projectile');
  const e2 = fresh();
  e2.p[0].meter = 100;
  e2.p[1].x = 200;                 // 对手在左，引擎应自动把 facing 设为 -1
  e2.step(0, 0);
  e2.step(BTN.SP, 0);
  const proj2 = e2.projectiles[0];
  ok('朝左时龙吟波朝左发射', !!proj2 && proj2.vx < 0,
    proj2 ? `vx=${proj2.vx} facing=${e2.p[0].facing}` : 'no projectile');
}

// 7. 后退必须真的位移（以前防御逻辑把 vx 写死 0，人物退不动）
{
  const e = fresh();
  e.p[0].x = 300; e.p[1].x = 640;
  const x0 = e.p[0].x;
  for (let i = 0; i < 20; i++) e.step(BTN.LEFT, 0);
  ok('按住后方向角色真的后退', e.p[0].x < x0 - 10, `x ${x0} -> ${e.p[0].x.toFixed(1)}`);
  ok('后退时仍在防御状态', e.p[0].guard === true, `guard=${e.p[0].guard} state=${e.p[0].state}`);
}

// 8. 贴墙后退不能抖成无限走路
{
  const e = fresh();
  e.p[0].x = 30; e.p[1].x = 700;
  for (let i = 0; i < 12; i++) e.step(BTN.LEFT, 0);
  ok('贴墙后退保持站立不抖动', e.p[0].state === 'idle', `state=${e.p[0].state} x=${e.p[0].x.toFixed(1)}`);
}

const pass = results.filter(r => r.pass).length;
console.log(`\n===== ${pass}/${results.length} PASS =====`);
process.exit(pass === results.length ? 0 : 1);
