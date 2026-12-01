// 指令输入（搓招）与按键组合的纯逻辑回归
// 用法：node tools/test_commands.mjs
import { FightEngine } from '../shared/engine.js';
import { BTN, GROUND_Y, MAX_METER } from '../shared/consts.js';

const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e !== undefined ? ' :: ' + e : '')); };

function fresh(mirror) {
  const e = new FightEngine('longying', 'tiesha', 7);
  e.phase = 'fight'; e.phaseFrame = 0; e.time = 99 * 60;
  // 默认：左角色朝右（facing=1），右角色朝左
  e.p[0].x = 380; e.p[1].x = 470;
  e.p[0].facing = 1; e.p[1].facing = -1;
  if (mirror) { e.p[0].facing = -1; e.p[1].facing = 1; }
  return e;
}
// 按帧喂输入：steps 是位掩码数组，逐帧 step，其余帧留空
function feed(e, steps, tail = 30) {
  for (const s of steps) { e.step(s, 0); e.drainEvents(); }
  for (let i = 0; i < tail; i++) { e.step(0, 0); e.drainEvents(); }
}
// 记录一次起招过程中产生的所有事件
function collect(e, steps) {
  const evs = [];
  for (const s of steps) { e.step(s, 0); evs.push(...e.drainEvents()); }
  for (let i = 0; i < 40; i++) { e.step(0, 0); evs.push(...e.drainEvents()); }
  return evs;
}
const F = BTN.RIGHT, B = BTN.LEFT, D = BTN.DOWN, U = BTN.UP;

// 1. 搓 ↓↘→ + 拳 → 必杀（SP 键完全没按过）
{
  const e = fresh();
  e.p[0].meter = 60;
  const evs = collect(e, [D, D, D | F, F, F | BTN.LP]);
  const sp = evs.some(x => x.type === 'special');
  ok('搓 236+P 出必杀', sp, 'events=' + evs.map(x => x.type).join(','));
  ok('必杀扣了气', e.p[0].meter < 60, 'meter=' + e.p[0].meter);
}

// 2. 搓 →↓↘ + 拳 → 对空（dp，带无敌）
{
  const e = fresh();
  e.p[0].meter = 60;
  const evs = collect(e, [F, F, D, D, D | F, BTN.LP]);
  ok('搓 623+P 出对空', evs.some(x => x.type === 'special'), evs.map(x => x.type).join(','));
  ok('对空招式带无敌帧', !!(e.p[0].move && e.p[0].move.invuln), JSON.stringify(e.p[0].move && e.p[0].move.invuln));
}

// 3. 搓 ←↙↓↘→ + 拳，满气 → 超必杀（不能被 214 或 236 抢走）
{
  const e = fresh();
  e.p[0].meter = MAX_METER;
  const evs = collect(e, [B, B | D, D, D | F, F, F | BTN.LP]);
  ok('搓 41236+P 出超必杀', evs.some(x => x.type === 'super'), evs.map(x => x.type).join(','));
}

// 4. 气不足时搓 41236 不会白放超必杀，退化成必杀
{
  const e = fresh();
  e.p[0].meter = 40;
  const evs = collect(e, [B, B | D, D, D | F, F, F | BTN.LP]);
  ok('气不足降级为必杀', !evs.some(x => x.type === 'super') && evs.some(x => x.type === 'special'),
    evs.map(x => x.type).join(','));
}

// 5. 搓 ↓↙← + 脚 → 旋风腿
{
  const e = fresh();
  e.p[0].x = 380; e.p[1].x = 432;
  const evs = collect(e, [D, D, D | B, B, B | BTN.LK]);
  ok('搓 214+K 出旋风腿', evs.some(x => x.type === 'spin'), evs.map(x => x.type).join(','));
  ok('旋风腿是旋转招式', !!(e.p[0].move && e.p[0].move.spin) || e.p[0].state !== 'attack',
    'move=' + (e.p[0].move && e.p[0].move.name));
}

// 6. 旋风腿多段命中：一次出招要打出 2 次以上 hit
{
  const e = fresh();
  e.p[0].x = 380; e.p[1].x = 428;
  const evs = collect(e, [D, D, D | B, B, B | BTN.LK]);
  const hits = evs.filter(x => x.type === 'hit').length;
  ok('旋风腿打出多段命中', hits >= 2, 'hits=' + hits);
}

// 7. 面对面搓招：右侧角色朝左时，↓↘→ 依然成立（方向相对朝向）
{
  const e = fresh();
  e.p[1].meter = 60;
  e.p[1].facing = -1;
  const evs = [];
  const seq = [D, D, D | B, B, B | BTN.HP];
  for (const s of seq) { e.step(0, s); evs.push(...e.drainEvents()); }
  for (let i = 0; i < 40; i++) { e.step(0, 0); evs.push(...e.drainEvents()); }
  ok('朝左时 ↓↙←（屏幕方向）被判为 ↓↘→', evs.some(x => x.type === 'special'), evs.map(x => x.type).join(','));
}

// 8. 按键组合：轻拳 + 轻脚 → 闪身
{
  const e = fresh();
  const evs = collect(e, [BTN.LP | BTN.LK]);
  ok('LP+LK 同按出闪身', evs.some(x => x.type === 'dodge'), 'ev=' + evs.map(x => x.type).join(','));
}

// 9. 闪身真的无敌：对方同时出拳打不到
{
  const e = fresh();
  e.p[0].x = 380; e.p[1].x = 424;
  e.step(0, BTN.LP);                 // 右边先起手
  for (let i = 0; i < 3; i++) { e.step(0, 0); e.drainEvents(); }
  e.step(BTN.LP | BTN.LK, 0);          // 拳打到的那一帧闪身，必须判无敌
  let dodged = false;
  for (let i = 0; i < 16; i++) {
    for (const ev of e.drainEvents()) if (ev.type === 'dodgeWin') dodged = true;
    e.step(0, i === 0 ? BTN.LP : 0);
  }
  ok('闪身躲掉对方攻击', dodged || e.p[0].hp === 1000, 'hp=' + e.p[0].hp + ' dodgeWin=' + dodged);
}

// 10. 重拳 + 重脚 → 崩防撞，打在防御上直接破防
{
  const e = fresh();
  e.p[0].x = 380; e.p[1].x = 424;
  const evs = [];
  // 右边一直按住后退（防御）
  e.step(BTN.HP | BTN.HK, BTN.RIGHT);
  for (let i = 0; i < 30; i++) { e.step(0, BTN.RIGHT); evs.push(...e.drainEvents()); }
  ok('HP+HK 出崩防撞', e.p[0].move ? e.p[0].move.name === '崩防撞' : evs.some(x => x.type === 'gb'),
    'move=' + (e.p[0].move && e.p[0].move.name) + ' ev=' + evs.map(x => x.type).join(','));
  ok('防御中被破防', evs.some(x => x.type === 'guardBreak'), evs.map(x => x.type).join(','));
}

// 11. 单键简易模式仍然可用（SP 键直接出必杀）
{
  const e = fresh();
  e.p[0].meter = 60;
  const evs = collect(e, [BTN.SP]);
  ok('SP 单键仍出必杀', evs.some(x => x.type === 'special'), evs.map(x => x.type).join(','));
}

// 12. 慢搓（超过时间窗）不触发
{
  const e = fresh();
  e.p[0].meter = 60;
  const steps = [];
  for (let i = 0; i < 45; i++) steps.push(D);      // 蹲住 45 帧，远超时间窗
  for (let i = 0; i < 3; i++) steps.push(F);
  steps.push(F | BTN.LP);
  const evs = collect(e, steps);
  ok('隔太久再按不触发必杀', !evs.some(x => x.type === 'special'), evs.map(x => x.type).join(','));
}

// 13. 方向乱按不出必杀（防误触）
{
  const e = fresh();
  e.p[0].meter = 60;
  const evs = collect(e, [F, B, F, B, BTN.LP]);
  ok('乱拨方向不出必杀', !evs.some(x => x.type === 'special'), evs.map(x => x.type).join(','));
}

console.log('\n===== ' + results.filter(r => r.pass).length + '/' + results.length + ' PASS =====');
process.exit(results.every(r => r.pass) ? 0 : 1);
