// 选场纯逻辑单测：36 种角色组合 × 3 个回合，确认"不同人物对打，背景不同"成立，
// 且镜像对局与决胜局都不会撞到同一座场。
import { STAGE_OWNERS, stageFor, CHARACTERS } from '../shared/consts.js';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name + (extra ? ' :: ' + extra : '')); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

const ids = CHARACTERS.map(c => c.id);
const idx = id => STAGE_OWNERS.indexOf(id);

// 1) 第 1 回合就是 P1 的主场
{
  let bad = [];
  for (const a of ids) for (const b of ids) {
    if (stageFor(a, b, 0) !== idx(a)) bad.push(a + '>' + b);
  }
  ok('第 1 回合总是 P1 的主场', bad.length === 0, bad.slice(0, 4).join(','));
}

// 2) 第 2 回合在两人不同时是 P2 的主场
{
  let bad = [];
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    if (stageFor(a, b, 1) !== idx(b)) bad.push(a + '>' + b + '=' + stageFor(a, b, 1));
  }
  ok('第 2 回合是 P2 的主场', bad.length === 0, bad.slice(0, 4).join(','));
}

// 3) 镜像对局（同角色）两回合必须换场，不能原地不动
{
  let bad = [];
  for (const a of ids) {
    if (stageFor(a, a, 0) === stageFor(a, a, 1)) bad.push(a);
  }
  ok('镜像对局两回合会换场', bad.length === 0, bad.join(','));
}

// 4) 任意组合任意回合，索引都在合法范围内且是整数
{
  let bad = [];
  for (const a of ids) for (const b of ids) for (let r = 0; r < 5; r++) {
    const v = stageFor(a, b, r);
    if (!Number.isInteger(v) || v < 0 || v >= STAGE_OWNERS.length) bad.push(a + b + r + '=' + v);
  }
  ok('选场索引合法', bad.length === 0, bad.slice(0, 3).join(','));
}

// 5) 六座场都会被用到（不能有三座场永远没人打）
{
  const used = new Set();
  for (const a of ids) for (const b of ids) for (let r = 0; r < 3; r++) used.add(stageFor(a, b, r));
  ok('六座主场都会被用到', used.size === STAGE_OWNERS.length, [...used].sort().join(','));
}

// 6) 固定 P1，换对手时至少有一回合换场（这是"不同人物对打背景不同"的核心）
{
  let bad = [];
  for (const a of ids) {
    const seen = new Map();
    for (const b of ids) {
      if (b === a) continue;
      const key = stageFor(a, b, 0) + '/' + stageFor(a, b, 1);
      if (seen.has(key)) bad.push(a + ' vs ' + seen.get(key) + '/' + b + ' 都是 ' + key);
      else seen.set(b, key);
    }
  }
  ok('同一角色换对手时场次组合不重复', bad.length === 0, bad.slice(0, 3).join(' | '));
}

// 7) 决胜局不会总是回到第 1 回合那座场（否则三局只有两种画面）
{
  let same = 0, total = 0;
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    total++;
    if (stageFor(a, b, 2) === stageFor(a, b, 0)) same++;
  }
  ok('决胜局不全落回第 1 回合的场', same < total * 0.85, `相同 ${same}/${total}`);
}

// 8) 顺序契约：STAGE_OWNERS 必须覆盖全部角色，不多不少
{
  const uniq = new Set(STAGE_OWNERS);
  ok('STAGE_OWNERS 与角色表一一对应', uniq.size === STAGE_OWNERS.length && ids.every(id => uniq.has(id)), STAGE_OWNERS.join(','));
}

// 9) 未知角色 id 不能崩，退到第 0 座
{
  ok('未知角色退到第 0 座', stageFor('nobody', 'longying', 0) === 0, String(stageFor('nobody', 'longying', 0)));
}

// 10) 负回合号当作第 1 回合处理
{
  ok('负回合号安全', stageFor('baihe', 'xiewei', -3) === idx('baihe'), String(stageFor('baihe', 'xiewei', -3)));
}

console.log(`\n===== ${pass}/${pass + fail} PASS =====`);
process.exit(fail ? 1 : 0);
