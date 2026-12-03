// 招式帧动画：把 smallfigure.com 的静态立绘变成可动的"帧图"。
// 整张立绘铺一张三角网格，按层级骨骼（胯 → 脊柱 → 头/双臂/双腿，肘膝独立）
// 做线性混合蒙皮变形。因为是一整张连续图像被连续拉扯，不会出现切片动画
// 常见的接缝、断线、丢描边。每帧变形结果烘焙进离屏 canvas，运行时只是 drawImage，
// 成本等于播放一张真正的 sprite sheet。

// 网格密度：横向必须够密，因为人体最细的肢体（腿、小臂）只占画面宽度的十分之一。
// 立绘宽高比约 0.667，MESH_C=20 时一格是 0.033 倍身高，而一条大腿只有 0.067 倍身高宽
// ——整整两个格子。两个格子做蒙皮，转 50 度就是一条被拉细的橡皮条。
// 30 列让腿有 3 个格子、躯干有 8 个格子，弯曲才连成弧。
// 成本靠透明三角剔除（立绘外围和两腿之间是空的）和烘焙预算控住。
const MESH_C = 30;   // 横向格数
const MESH_R = 32;   // 纵向格数

// ---- 逐帧烘焙预算 ----
// 帧图是懒烘焙的：第一次播某个招式时才现算。一套重拳 28 帧、超必杀 60 帧，
// 如果一次全烘完，慢一点的电脑会当场卡住 0.3~0.5 秒，表现就是"画面卡死不动"。
// 这里给每一渲染帧一个时间+张数预算，没轮到的帧先复用最接近的已烘焙帧，
// 帧号连续差异极小，肉眼完全看不出来，但单帧耗时被彻底钉死。
let bakeFrameStart = nowMs();
let bakeBudgetMs = 10;
let bakeCount = 0;
// 烘焙分辨率提到 336 之后单张变重了，缓存上限相应收到 88 张（两人合计约 50MB）。
// 出手动作的帧是 2 帧一档，一套招不到 30 张，加上待机/走步够用了。
const BAKE_MAX_PER_FRAME = 6;
const CACHE_MAX = 88;

function nowMs() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}
export function beginRenderFrame(budgetMs) {
  bakeFrameStart = nowMs();
  bakeBudgetMs = budgetMs == null ? 6 : budgetMs;
  bakeCount = 0;
}
function canBake() {
  const el = nowMs() - bakeFrameStart;
  // 距离上一帧起点已经很久，说明当前不是渲染帧内（预热、离线烘焙、测试调用），
  // 这时候不该按预算卡死，否则会一直退回到已有帧，永远烘不出新帧。
  if (el > 100) return true;
  return bakeCount < BAKE_MAX_PER_FRAME && el < bakeBudgetMs;
}

// 蒙皮权重调参。这三个数决定"弯曲时皮肤是被拉成一道弧，还是被拽出一根尖刺"，
// 靠肉眼挑不出来，由 tools/_rig_tune.cjs 拿全动作的网格拉伸比搜出来。
//   exp    —— 高斯指数，越小过渡带越宽越黏连，越大越硬越容易起尖
//   sigma  —— 影响半径的整体缩放
//   smooth —— 沿网格平滑权重的轮数
export const RIG_TUNE = { exp: 1.7, sigma: 1.45, smooth: 3 };

// ---------- 肢体分件 ----------
// 为什么必须分件：这批立绘是「双手垂在胯边」的静态图，手臂本来就贴着躯干。
// 用连续蒙皮（LBS）再让手臂转，肩肘附近的躯干像素会被 0.3~0.5 的权重拽着走，
// 躯干就被撕出一块突出的肉——"身体某一部分突出、不像正常抬手"的真正原因。
// 真正的 2D 格斗游戏（拳皇、罪恶装备）靠的是分件：手臂是独立图层绕肩刚性旋转，
// 身体底下另有一张把手臂抹掉再补好的底图。刚性变换的行列式恒为 ±1，
// 任何一块像素都不会被拉伸或拽出尖刺，几何上不可能再"凸出来"。
//
// 只对手臂分件，腿不切：立绘的腿是宽松裤装，轮廓离腿轴很远，
// 用胶囊切会把整条裤子都算成腿，切完补出来全是横向色块，比原来还难看。
// 腿留在网格蒙皮里连续变形，反而更自然——腿和躯干之间没有遮挡冲突，
// 蒙皮撕不出"多一块肉"的观感。
//
// cap 是肢体半宽（按身高归一化），判定用像素距离——立绘宽高比差得远
// （蝎尾 378×620、龙影 317×620），归一化坐标里的距离上下左右不等价，
// 算出来不是圆是椭圆，手臂就会切不干净。
const PART_BACK = ['armB', 'foreB'];
const PART_FRONT = ['armF', 'foreF'];
const PART_DEF = {
  armF:  { cap: 0.030, y0: 0.16, y1: 0.74 },
  foreF: { cap: 0.024, y0: 0.16, y1: 0.74 },
  armB:  { cap: 0.029, y0: 0.16, y1: 0.74 },
  foreB: { cap: 0.023, y0: 0.16, y1: 0.74 }
};

// 关节位置：以立绘包围盒归一化（0~1，y 向下）
// 这套坐标是拿 tools/_dbg9.cjs 打的 5% 坐标网格逐个角色量出来的。
// 以前这里是凭空估的（肩在 0.655、胯在 0.60），结果蒙皮权重全落在错的地方：
// 手掌离骨头十万八千里，抬胳膊时腰上会撕出一块肉——"身体某一部分突出"就是这么来的。
const BASE = {
  hip: [0.430, 0.530], neck: [0.460, 0.190], headTop: [0.460, 0.035],
  shoulderF: [0.620, 0.240], elbowF: [0.720, 0.350], handF: [0.735, 0.460],
  shoulderB: [0.300, 0.240], elbowB: [0.160, 0.340], handB: [0.270, 0.470],
  hipF: [0.520, 0.530], kneeF: [0.590, 0.740], footF: [0.660, 0.900],
  hipB: [0.350, 0.530], kneeB: [0.310, 0.740], footB: [0.300, 0.900]
};

// 每个角色立绘的站姿、比例、朝向都不同，这里逐个标定。
// artLeft：素材本身朝画面左边（诗人和醉仙）。帧图是在素材原朝向上烘焙的，
// 画到屏幕上时才会镜像，所以骨骼的「正前方」必须按素材朝向来算，
// 否则醉仙出拳会朝背后打。
export const CHAR_RIG = {
  longying: {
    headTop: [0.440, 0.030], neck: [0.440, 0.180],
    shoulderF: [0.605, 0.235], elbowF: [0.730, 0.345], handF: [0.745, 0.465],
    shoulderB: [0.285, 0.235], elbowB: [0.115, 0.315], handB: [0.265, 0.440],
    hip: [0.420, 0.520],
    hipF: [0.550, 0.525], kneeF: [0.605, 0.735], footF: [0.675, 0.905],
    hipB: [0.295, 0.525], kneeB: [0.185, 0.720], footB: [0.175, 0.905]
  },
  tiesha: {
    headTop: [0.600, 0.075], neck: [0.600, 0.215],
    shoulderF: [0.745, 0.300], elbowF: [0.815, 0.400], handF: [0.855, 0.495],
    shoulderB: [0.455, 0.300], elbowB: [0.395, 0.395], handB: [0.345, 0.475],
    hip: [0.600, 0.600],
    hipF: [0.665, 0.605], kneeF: [0.795, 0.775], footF: [0.845, 0.915],
    hipB: [0.525, 0.605], kneeB: [0.375, 0.755], footB: [0.315, 0.915]
  },
  // 素材朝左：F/B 要对调，"前手"是画面左边那只（出手时才朝对手）
  baihe: {
    artLeft: true,
    headTop: [0.560, 0.030], neck: [0.555, 0.185],
    shoulderF: [0.440, 0.235], elbowF: [0.265, 0.330], handF: [0.115, 0.300],
    shoulderB: [0.665, 0.245], elbowB: [0.700, 0.360], handB: [0.665, 0.440],
    hip: [0.555, 0.500],
    hipF: [0.440, 0.515], kneeF: [0.330, 0.760], footF: [0.290, 0.900],
    hipB: [0.655, 0.520], kneeB: [0.610, 0.770], footB: [0.615, 0.905]
  },
  zuixian: {
    artLeft: true,
    headTop: [0.330, 0.050], neck: [0.370, 0.195],
    shoulderF: [0.275, 0.250], elbowF: [0.215, 0.365], handF: [0.245, 0.470],
    shoulderB: [0.470, 0.245], elbowB: [0.560, 0.350], handB: [0.590, 0.430],
    hip: [0.470, 0.520],
    hipF: [0.395, 0.530], kneeF: [0.320, 0.720], footF: [0.235, 0.895],
    hipB: [0.520, 0.530], kneeB: [0.605, 0.705], footB: [0.575, 0.880]
  },
  xiewei: {
    headTop: [0.600, 0.050], neck: [0.600, 0.215],
    shoulderF: [0.705, 0.240], elbowF: [0.790, 0.170], handF: [0.755, 0.095],
    shoulderB: [0.440, 0.250], elbowB: [0.335, 0.395], handB: [0.345, 0.615],
    hip: [0.500, 0.550],
    hipF: [0.580, 0.560], kneeF: [0.665, 0.720], footF: [0.700, 0.880],
    hipB: [0.430, 0.550], kneeB: [0.300, 0.720], footB: [0.250, 0.890]
  },
  shiseng: {
    headTop: [0.470, 0.030], neck: [0.455, 0.190],
    shoulderF: [0.585, 0.240], elbowF: [0.670, 0.345], handF: [0.715, 0.245],
    shoulderB: [0.340, 0.240], elbowB: [0.235, 0.380], handB: [0.195, 0.600],
    hip: [0.450, 0.500],
    hipF: [0.520, 0.520], kneeF: [0.520, 0.780], footF: [0.545, 0.910],
    hipB: [0.395, 0.520], kneeB: [0.395, 0.780], footB: [0.355, 0.910]
  }
};

// 骨骼树：parent 为父骨，pivot 为自身旋转轴，seg 为影响范围，sigma 为影响半径
// root 的 base 是「每个顶点都无条件分给全局变换的权重」。以前给 0.38，
// 等于所有肢体动作都被削掉近四成：腿本该抬起 55 度，实际只转了三成，
// 剩下的部分被躯干拽住拉成锥形——这是"手脚不像正常运动"的第二个元凶。
// 现在降到 0.12，局部骨骼重新占主导；整体压缩靠帧表里的 sy 值直接补回来。
function buildBones(j) {
  return [
    { id: 'root',   parent: -1, pivot: j.hip, seg: [j.hip, j.neck], sigma: 2.0, base: 0.12 },
    { id: 'spine',  parent: 0,  pivot: j.hip, seg: [j.hip, j.neck], sigma: 0.205 },
    { id: 'head',   parent: 1,  pivot: j.neck, seg: [j.neck, j.headTop], sigma: 0.165 },
    { id: 'armF',   parent: 1,  pivot: j.shoulderF, seg: [j.shoulderF, j.elbowF], sigma: 0.085 },
    { id: 'foreF',  parent: 3,  pivot: j.elbowF, seg: [j.elbowF, j.handF], sigma: 0.075 },
    { id: 'armB',   parent: 1,  pivot: j.shoulderB, seg: [j.shoulderB, j.elbowB], sigma: 0.080 },
    { id: 'foreB',  parent: 5,  pivot: j.elbowB, seg: [j.elbowB, j.handB], sigma: 0.070 },
    { id: 'legF',   parent: 0,  pivot: j.hipF, seg: [j.hipF, j.kneeF], sigma: 0.105 },
    { id: 'shinF',  parent: 7,  pivot: j.kneeF, seg: [j.kneeF, j.footF], sigma: 0.095 },
    { id: 'legB',   parent: 0,  pivot: j.hipB, seg: [j.hipB, j.kneeB], sigma: 0.100 },
    { id: 'shinB',  parent: 9,  pivot: j.kneeB, seg: [j.kneeB, j.footB], sigma: 0.095 }
  ];
}

function distToSeg(px, py, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const wx = px - a[0], wy = py - a[1];
  const len2 = vx * vx + vy * vy || 1e-6;
  let t = (wx * vx + wy * vy) / len2;
  t = t < 0 ? 0 : (t > 1 ? 1 : t);
  const dx = px - (a[0] + vx * t), dy = py - (a[1] + vy * t);
  return Math.sqrt(dx * dx + dy * dy);
}

// ---------- 招式帧表 ----------
// 角度单位：角色本地角。0 = 正前方，正 = 朝下，负 = 朝上。
// 为什么不用「相对静姿转了多少」：这批立绘的静姿天差地别——
// 龙影垂手、蝎尾举弓、醉仙抱坛、诗人抬手。用增量写，同一个数值对每个角色
// 都不是同一个动作（醉仙会朝背后打拳）。本地角写的是"这一段指向哪"，
// 所有角色一视同仁，才是真正能共用的招式表。
// 未写的字段 = 保持静姿；d 前缀 = 在基准上再加一个小偏移（呼吸、走步摆臂）。
//
// spine / head / rot / x / y / sx / sy 仍是"相对量"，不参与本地角换算。
const ANIMS = {
  // ---------- 基础动作 ----------
  idle: { total: 96, loop: true, keys: [
    [0, {}],
    [48, { spine: 0.016, head: 0.012, dArmF: 0.03, dForeF: 0.02, dArmB: -0.03, y: -0.004 }],
    [96, {}]
  ] },
  walk: { total: 36, loop: true, keys: [
    [0,  { dLegF: -0.34, dShinF: 0.30, dLegB: 0.30, dShinB: 0.10, dArmF: -0.26, dForeF: -0.10, dArmB: 0.26, dForeB: -0.08, spine: 0.05, y: 0.006 }],
    [9,  { dLegF: 0.04, dLegB: -0.04, dShinF: 0.10, dShinB: 0.10, spine: 0.06, y: -0.010 }],
    [18, { dLegF: 0.30, dLegB: -0.34, dShinF: 0.12, dShinB: 0.30, dArmF: 0.26, dForeF: -0.08, dArmB: -0.26, dForeB: -0.10, spine: 0.05, y: 0.006 }],
    [27, { dLegF: 0.04, dLegB: -0.04, dShinF: 0.10, dShinB: 0.10, spine: 0.06, y: -0.010 }],
    [36, { dLegF: -0.34, dShinF: 0.30, dLegB: 0.30, dShinB: 0.10, dArmF: -0.26, dForeF: -0.10, dArmB: 0.26, dForeB: -0.08, spine: 0.05, y: 0.006 }]
  ] },
  jump: { total: 40, loop: true, keys: [
    [0,  { legF: -1.25, shinF: 0.85, legB: -0.90, shinB: 0.55, armF: -0.70, foreF: -1.00, armB: 0.60, spine: 0.12 }],
    [10, { legF: -1.35, shinF: 0.95, legB: -1.00, shinB: 0.65, armF: -0.95, foreF: -1.15, armB: 0.75, spine: 0.16 }],
    [26, { legF: -1.15, shinF: 0.80, legB: -0.85, shinB: 0.50, armF: -0.60, foreF: -0.90, armB: 0.50, spine: 0.10 }],
    [40, { legF: -1.25, shinF: 0.85, legB: -0.90, shinB: 0.55, armF: -0.70, foreF: -1.00, armB: 0.60, spine: 0.12 }]
  ] },
  crouch: { total: 10, loop: true, keys: [
    [0,  { sy: 0.86, y: 0.012, legF: 0.90, shinF: 1.45, legB: 0.80, shinB: 1.30, armF: 0.45, foreF: 0.90, armB: 0.20, foreB: 0.50, spine: 0.16 }],
    [10, { sy: 0.86, y: 0.012, legF: 0.90, shinF: 1.45, legB: 0.80, shinB: 1.30, armF: 0.45, foreF: 0.90, armB: 0.20, foreB: 0.50, spine: 0.16 }]
  ] },
  // 防御：肘部前顶、前臂竖起挡在面前
  block: { total: 10, loop: true, keys: [
    [0,  { armF: 0.35, foreF: -1.30, armB: 0.25, foreB: -1.20, spine: -0.10, head: -0.05, sy: 0.98, x: -0.012 }],
    [10, { armF: 0.35, foreF: -1.30, armB: 0.25, foreB: -1.20, spine: -0.10, head: -0.05, sy: 0.98, x: -0.012 }]
  ] },
  hitstun: { total: 12, keys: [
    [0,  { spine: 0.22, head: 0.30, armF: 1.45, foreF: 1.55, armB: 1.55, foreB: 1.60, x: -0.018, dLegF: 0.10 }],
    [3,  { spine: -0.18, head: 0.22, armF: 1.10, foreF: 1.25, armB: 1.20, foreB: 1.30, x: -0.034 }],
    [12, { spine: 0.02, head: 0.05, x: -0.004 }]
  ] },
  blockstun: { total: 10, keys: [
    [0,  { armF: 0.25, foreF: -1.45, armB: 0.15, foreB: -1.32, spine: -0.18, x: -0.022, sy: 0.96 }],
    [10, { armF: 0.35, foreF: -1.30, armB: 0.25, foreB: -1.20, spine: -0.10, x: -0.012 }]
  ] },
  // 倒地：绕胯整体旋转，四肢松散地摊开
  knockdown: { total: 48, keys: [
    [0,  { spine: -0.35, head: 0.30, armF: 1.50, foreF: 1.60, armB: 1.60, foreB: 1.65, rot: -0.25, y: -0.05 }],
    [8,  { spine: -0.30, rot: -1.05, y: -0.02, armF: 1.35, foreF: 1.45, armB: 1.45, foreB: 1.50, dShinF: 0.50, dShinB: 0.42 }],
    [16, { spine: -0.10, rot: -1.52, y: 0.05, armF: 1.20, armB: 1.30, dShinF: 0.75, dShinB: 0.55 }],
    [30, { spine: -0.06, rot: -1.50, y: 0.05, armF: 1.15, armB: 1.25, dShinF: 0.60, dShinB: 0.45 }],
    [48, { spine: -0.06, rot: -1.50, y: 0.05, armF: 1.15, armB: 1.25, dShinF: 0.60, dShinB: 0.45 }]
  ] },
  // 胜利：举拳
  win: { total: 60, loop: true, keys: [
    [0,  { armF: -2.45, foreF: -2.45, armB: -1.20, foreB: -1.60, spine: -0.10, head: -0.06, y: -0.006 }],
    [28, { armF: -2.60, foreF: -2.60, armB: -1.30, foreB: -1.70, spine: -0.14, head: -0.08, y: -0.020 }],
    [60, { armF: -2.45, foreF: -2.45, armB: -1.20, foreB: -1.60, spine: -0.10, head: -0.06, y: -0.006 }]
  ] },

  // ---------- 拳脚 ----------
  // 每一拳都是「反向蓄力 → 突进 → 停留两帧 → 收势」。
  lp: { total: 15, keys: [
    [0,  {}],
    [2,  { armF: 1.05, foreF: 1.25, spine: -0.05, dArmB: 0.10, sy: 0.99 }],
    [5,  { armF: -0.05, foreF: -0.05, reachForeF: 0.06, spine: 0.12, x: 0.016, armB: 2.10, foreB: 1.10 }],
    [7,  { armF: -0.12, foreF: -0.12, reachForeF: 0.08, spine: 0.13, x: 0.018, armB: 2.15, foreB: 1.05 }],
    [11, { spine: 0.03 }],
    [15, {}]
  ] },
  hp: { total: 28, keys: [
    [0,  {}],
    [6,  { armF: 1.25, foreF: 1.45, armB: 1.30, foreB: 1.40, spine: -0.18, sy: 0.96, x: -0.016 }],
    [10, { armF: 0.35, foreF: -0.20, reachForeF: 0.06, armB: 2.25, foreB: 0.85, spine: 0.20, x: 0.032, dLegF: -0.18, dShinF: 0.16 }],
    [14, { armF: -0.12, foreF: -0.12, reachForeF: 0.10, reachArmF: 0.05, armB: 2.35, foreB: 0.80, spine: 0.26, x: 0.046, dLegF: -0.22, dShinF: 0.16 }],
    [20, { armF: 0.45, foreF: 0.10, reachForeF: 0.04, spine: 0.16, x: 0.016 }],
    [24, { spine: 0.05, x: 0.004 }],
    [28, {}]
  ] },
  lk: { total: 18, keys: [
    [0,  {}],
    [4,  { legF: -1.15, shinF: 0.55, spine: -0.06, sy: 0.99, armF: 0.60 }],
    [8,  { legF: -0.15, shinF: -0.10, reachLegF: 0.10, spine: 0.06, armF: 1.10, foreF: 1.20, armB: 1.20 }],
    [11, { legF: -0.20, shinF: -0.18, reachLegF: 0.14, reachShinF: 0.08, spine: 0.07, armF: 1.15, foreF: 1.25, armB: 1.25 }],
    [15, { legF: 0.50, shinF: 0.90, spine: 0.02 }],
    [18, {}]
  ] },
  hk: { total: 32, keys: [
    [0,  {}],
    [8,  { legF: -1.25, shinF: 0.60, spine: -0.16, sy: 0.98, armF: 1.10, armB: 2.20 }],
    [13, { legF: -0.55, shinF: -0.30, reachLegF: 0.06, spine: 0.24, rot: -0.05, armF: 1.25, armB: 2.30 }],
    [17, { legF: -0.70, shinF: -0.45, reachLegF: 0.08, spine: 0.26, rot: -0.05, armF: 1.30, armB: 2.35 }],
    [25, { legF: 0.30, shinF: 0.80, spine: 0.05 }],
    [32, {}]
  ] },
  clp: { total: 15, keys: [
    [0,  { sy: 0.87, y: 0.012, spine: 0.14, legF: 0.85, shinF: 1.40, legB: 0.75, shinB: 1.25 }],
    [3,  { sy: 0.87, y: 0.012, spine: 0.08, armF: 1.05, foreF: 1.25, legF: 0.85, shinF: 1.40, legB: 0.75, shinB: 1.25 }],
    [6,  { sy: 0.87, y: 0.012, spine: 0.24, armF: -0.05, foreF: -0.05, reachForeF: 0.06, x: 0.012, legF: 0.85, shinF: 1.40, legB: 0.75, shinB: 1.25 }],
    [9,  { sy: 0.87, y: 0.012, spine: 0.24, armF: -0.12, foreF: -0.12, reachForeF: 0.08, x: 0.012, legF: 0.85, shinF: 1.40, legB: 0.75, shinB: 1.25 }],
    [15, { sy: 0.87, y: 0.012, spine: 0.14, legF: 0.85, shinF: 1.40, legB: 0.75, shinB: 1.25, armF: 0.90, foreF: 1.00 }]
  ] },
  chp: { total: 26, keys: [
    [0,  { sy: 0.86, y: 0.014, spine: 0.14, legF: 0.88, shinF: 1.42, legB: 0.78, shinB: 1.28, armF: 0.90, foreF: 1.00 }],
    [6,  { sy: 0.84, y: 0.018, spine: 0.06, armF: 1.25, foreF: 1.45, legF: 0.88, shinF: 1.42, legB: 0.78, shinB: 1.28 }],
    [11, { sy: 0.91, y: 0.006, spine: 0.34, armF: 0.20, foreF: -0.30, reachForeF: 0.08, x: 0.030, legF: 0.80, shinF: 1.35, legB: 0.72, shinB: 1.22 }],
    [15, { sy: 0.91, y: 0.006, spine: 0.34, armF: -0.10, foreF: -0.14, reachForeF: 0.11, x: 0.030, legF: 0.80, shinF: 1.35, legB: 0.72, shinB: 1.22 }],
    [21, { sy: 0.88, y: 0.010, spine: 0.20, armF: 0.60, foreF: 0.30, x: 0.012, legF: 0.85, shinF: 1.38, legB: 0.75, shinB: 1.25 }],
    [26, { sy: 0.86, y: 0.014, spine: 0.14, legF: 0.88, shinF: 1.42, legB: 0.78, shinB: 1.28, armF: 0.90, foreF: 1.00 }]
  ] },
  // 蹲轻脚：低扫，膝先收再蹬直
  clk: { total: 16, keys: [
    [0,  { sy: 0.88, y: 0.010, spine: 0.14, legF: 0.80, shinF: 1.35 }],
    [4,  { sy: 0.88, y: 0.014, legF: -0.85, shinF: 0.70 }],
    [8,  { sy: 0.87, y: 0.010, legF: -0.35, shinF: -0.25, reachLegF: 0.06, spine: 0.20 }],
    [11, { sy: 0.87, y: 0.010, legF: -0.45, shinF: -0.32, reachLegF: 0.08, spine: 0.20 }],
    [16, { sy: 0.88, y: 0.010, spine: 0.14, legF: 0.80, shinF: 1.35 }]
  ] },
  // 扫堂腿：重心压到底，前腿贴着地面横抡出去
  chk: { total: 30, keys: [
    [0,  { sy: 0.90, y: 0.008, spine: 0.16, legF: 0.78, shinF: 1.32 }],
    [8,  { sy: 0.78, y: 0.030, spine: 0.24, legF: -0.95, shinF: 0.55, armF: 0.60 }],
    [13, { sy: 0.74, y: 0.036, spine: 0.36, legF: -0.30, shinF: -0.35, reachLegF: 0.08, armF: 0.75, armB: 0.40 }],
    [18, { sy: 0.74, y: 0.036, spine: 0.36, legF: -0.40, shinF: -0.45, reachLegF: 0.06, armF: 0.75 }],
    [24, { sy: 0.82, y: 0.020, spine: 0.24, legF: 0.10, shinF: 0.90, armF: 0.65 }],
    [30, { sy: 0.90, y: 0.008, spine: 0.16, legF: 0.78, shinF: 1.32 }]
  ] },

  // ---------- 空中攻击 ----------
  jlp: { total: 13, keys: [
    [0,  { legF: -1.20, shinF: 0.85, legB: -0.85, shinB: 0.50 }],
    [4,  { legF: -1.20, shinF: 0.85, legB: -0.85, shinB: 0.50, armF: 1.05, foreF: 1.25, spine: 0.04 }],
    [7,  { legF: -1.20, shinF: 0.85, legB: -0.85, shinB: 0.50, armF: -0.05, foreF: -0.05, reachForeF: 0.06, spine: 0.16 }],
    [13, { legF: -1.20, shinF: 0.85, legB: -0.85, shinB: 0.50, spine: 0.10 }]
  ] },
  jhp: { total: 20, keys: [
    [0,  { legF: -1.25, shinF: 0.90, legB: -0.90, shinB: 0.55 }],
    [5,  { legF: -1.25, shinF: 0.90, legB: -0.90, shinB: 0.55, armF: 1.25, foreF: 1.45, spine: -0.10 }],
    [9,  { legF: -1.25, shinF: 0.90, legB: -0.90, shinB: 0.55, armF: 0.20, foreF: -0.25, reachForeF: 0.07, spine: 0.22 }],
    [14, { legF: -1.25, shinF: 0.90, legB: -0.90, shinB: 0.55, armF: -0.12, foreF: -0.14, reachForeF: 0.10, spine: 0.24 }],
    [20, { legF: -1.25, shinF: 0.90, legB: -0.90, shinB: 0.55, spine: 0.10 }]
  ] },
  jlk: { total: 14, keys: [
    [0,  { legF: -1.10, shinF: 0.85, legB: -0.85, shinB: 0.50 }],
    [4,  { legF: -1.30, shinF: 1.00, legB: -0.85, shinB: 0.50, spine: 0.06 }],
    [8,  { legF: -0.25, shinF: -0.15, legB: -0.85, shinB: 0.50, spine: 0.16 }],
    [14, { legF: -1.10, shinF: 0.85, legB: -0.85, shinB: 0.50, spine: 0.10 }]
  ] },
  jhk: { total: 21, keys: [
    [0,  { legF: -1.15, shinF: 0.88, legB: -0.88, shinB: 0.52 }],
    [6,  { legF: -1.35, shinF: 1.05, legB: -0.88, shinB: 0.52, spine: -0.06 }],
    [11, { legF: -0.60, shinF: -0.40, legB: -0.88, shinB: 0.52, reachLegF: 0.07, spine: 0.22 }],
    [21, { legF: -1.15, shinF: 0.88, legB: -0.88, shinB: 0.52, spine: 0.10 }]
  ] },

  // ---------- 必杀 ----------
  // 双手从腰间收势起手，再同时向前贯出。
  sp: { total: 42, keys: [
    [0,  {}],
    [10, { armF: 1.25, foreF: 1.45, armB: 1.20, foreB: 1.40, spine: -0.16, sy: 0.96, x: -0.014 }],
    [16, { armF: 0.30, foreF: -0.25, reachForeF: 0.06, armB: 0.45, foreB: -0.20, reachForeB: 0.05, spine: 0.26, x: 0.044, dLegF: -0.20, dShinF: 0.12 }],
    [24, { armF: -0.05, foreF: -0.05, reachForeF: 0.09, armB: 0.10, foreB: 0.05, reachForeB: 0.07, spine: 0.30, x: 0.050, dLegF: -0.22, dShinF: 0.12 }],
    [34, { spine: 0.10 }],
    [42, {}]
  ] },
  // 升龙：屈膝下沉 → 整个人拔起来，前手从下往上贯到头顶以上
  dp: { total: 42, keys: [
    [0,  {}],
    [6,  { sy: 0.86, y: 0.030, spine: 0.18, legF: 0.95, shinF: 1.45, legB: 0.85, shinB: 1.30, armF: 1.20, foreF: 1.40 }],
    [12, { sy: 1.06, y: -0.11, spine: -0.16, armF: -2.30, foreF: -2.30, reachForeF: 0.08, armB: 2.20, legF: -0.90, shinF: 0.70, legB: 0.60, shinB: 1.00 }],
    [22, { sy: 1.04, y: -0.07, spine: -0.12, armF: -2.55, foreF: -2.55, reachForeF: 0.06, armB: 2.30, legF: -0.75, shinF: 0.75, legB: 0.55, shinB: 0.95 }],
    [34, { y: 0.01, sy: 0.96, spine: 0.04 }],
    [42, {}]
  ] },
  sup: { total: 60, keys: [
    [0,  {}],
    [10, { armF: 1.30, foreF: 1.50, armB: 1.25, foreB: 1.45, spine: -0.18, sy: 0.94, x: -0.020 }],
    [20, { armF: 0.25, foreF: -0.28, reachForeF: 0.08, armB: 0.40, foreB: -0.24, reachForeB: 0.06, spine: 0.28, x: 0.046, dLegF: -0.24, head: 0.10 }],
    [34, { armF: -0.08, foreF: -0.10, reachForeF: 0.11, armB: 0.05, foreB: 0.00, reachForeB: 0.09, spine: 0.32, x: 0.054, dLegF: -0.28, head: 0.12 }],
    [48, { spine: 0.10 }],
    [60, {}]
  ] },

  // 旋风腿：两条腿交替抡到胸口高度，手臂甩开配平。
  // 2D 单张立绘没法真的转身，所以旋转交给「绕圈残影 + 弧线气流」表达（见 render.js）。
  spin: { total: 40, spin: true, keys: [
    [0,  {}],
    [5,  { sy: 0.87, y: 0.02, legF: -0.60, shinF: 0.80, legB: 0.40, shinB: 1.20, armF: 0.30, armB: 0.20, spine: 0.14 }],
    [9,  { rot: -0.30, y: -0.06, legF: -1.30, shinF: -1.20, legB: -1.50, shinB: 0.30, armF: -0.50, armB: -0.30, spine: -0.14 }],
    [14, { rot: -0.34, y: -0.09, legF: -1.45, shinF: -1.35, legB: -1.20, shinB: 0.55, armF: -0.65, armB: -0.40, spine: -0.18 }],
    [19, { rot: 0.28, y: -0.09, legF: -1.50, shinF: 0.30, legB: -1.30, shinB: -1.20, armF: -0.55, armB: -0.70, spine: 0.10 }],
    [24, { rot: 0.32, y: -0.08, legF: -1.20, shinF: 0.55, legB: -1.45, shinB: -1.35, armF: -0.60, armB: -0.80, spine: 0.14 }],
    [30, { rot: -0.26, y: -0.05, legF: -1.35, shinF: -1.25, legB: -1.50, shinB: 0.30, armF: -0.55, armB: -0.35, spine: -0.10 }],
    [36, { sy: 0.93, y: 0.01, legF: -0.70, shinF: 0.85, legB: 0.35, shinB: 1.20, armF: 0.20, spine: 0.08 }],
    [40, {}]
  ] },

  // 闪身：压低重心横向滑开，双臂向后甩，配无敌帧用
  dodge: { total: 18, keys: [
    [0,  {}],
    [3,  { x: -0.045, spine: -0.26, rot: -0.12, armF: 1.30, foreF: 1.40, armB: 1.40, foreB: 1.45, sy: 0.94, dLegF: -0.25 }],
    [8,  { x: -0.075, spine: -0.32, rot: -0.16, armF: 1.55, foreF: 1.60, armB: 1.65, foreB: 1.70, sy: 0.92, dLegF: -0.45, dShinF: 0.40 }],
    [13, { x: -0.030, spine: -0.12, rot: -0.06, armF: 1.10, armB: 1.20, sy: 0.97 }],
    [18, {}]
  ] },

  // ---------- 组合键技 ----------
  // 光波刃：双拳在腹前合气，再把整条手臂"送"出去。出手瞬间才给 reach，
  // 这样聚气段看着是蓄力而不是橡皮人拉长。
  beam: { total: 42, keys: [
    [0,  {}],
    [6,  { armF: 0.42, foreF: 0.92, armB: 0.50, foreB: 1.00, spine: -0.10, sy: 0.98, x: -0.010 }],
    [12, { armF: 0.48, foreF: 1.02, armB: 0.56, foreB: 1.08, spine: -0.14, sy: 0.96, x: -0.014 }],
    [18, { armF: -0.08, foreF: -0.04, armB: -0.04, foreB: 0.04, reachArmF: 0.16, reachForeF: 0.20, reachArmB: 0.12, reachForeB: 0.16, spine: 0.16, x: 0.030, sy: 1.01 }],
    [22, { armF: -0.14, foreF: -0.10, armB: -0.08, foreB: -0.02, reachArmF: 0.20, reachForeF: 0.26, reachArmB: 0.16, reachForeB: 0.20, spine: 0.20, x: 0.038, sy: 1.02 }],
    [30, { armF: 0.20, foreF: 0.30, armB: 0.20, foreB: 0.30, spine: 0.08, x: 0.012 }],
    [42, {}]
  ] },

  // 倒立风车：以胯为轴翻过去（rot≈π），双腿在空中交替扫。
  // 手臂指向"上"是因为 root 翻转后正好落在地面方向——写本地角时要把这一下算进去。
  handspin: { total: 44, spin: true, bigBox: true, keys: [
    [0,  {}],
    [5,  { sy: 0.88, y: 0.03, rot: 0.35, armF: 0.85, foreF: 1.10, armB: 0.90, foreB: 1.15, spine: 0.16, legF: -0.70, shinF: 0.75, legB: 0.30, shinB: 1.10 }],
    [10, { sy: 0.82, y: -0.01, rot: 2.75, armF: -1.20, foreF: -0.60, armB: -1.30, foreB: -0.70, spine: 0.10, legF: -0.30, shinF: -0.20, legB: -1.20, shinB: 0.40 }],
    [16, { sy: 0.80, y: -0.02, rot: 3.05, armF: -1.35, foreF: -0.50, armB: -1.25, foreB: -0.65, spine: 0.08, legF: -1.60, shinF: 0.30, legB: -0.20, shinB: -1.00 }],
    [22, { sy: 0.82, y: -0.01, rot: 3.35, armF: -1.20, foreF: -0.70, armB: -1.40, foreB: -0.55, spine: 0.12, legF: -0.25, shinF: -1.10, legB: -1.55, shinB: 0.35 }],
    [28, { sy: 0.84, y: 0.00, rot: 3.05, armF: -1.30, foreF: -0.60, armB: -1.20, foreB: -0.75, spine: 0.10, legF: -1.45, shinF: 0.45, legB: -0.35, shinB: -0.90 }],
    [34, { sy: 0.90, y: 0.02, rot: 1.20, armF: 0.60, foreF: 0.90, armB: 0.70, foreB: 1.00, spine: 0.14, legF: -0.55, shinF: 0.85, legB: 0.25, shinB: 1.00 }],
    [44, {}]
  ] },

  // 旋身升龙：蹲身蓄力，然后绕胯转满一圈上升，落地回正。
  // rot 一整圈必须逐帧烘，按 2 帧一档会跳格。
  rise: { total: 44, bigBox: true, keys: [
    [0,  {}],
    [6,  { sy: 0.86, y: 0.02, spine: 0.20, armF: 0.70, foreF: 1.00, armB: 0.60, foreB: 0.90, legF: 0.75, shinF: 1.20, legB: 0.65, shinB: 1.10 }],
    [12, { rot: -0.40, y: -0.09, sy: 0.96, armF: -0.90, foreF: -1.00, armB: 0.90, foreB: 0.80, legF: -1.40, shinF: 0.50, legB: -0.60, shinB: 1.10, spine: -0.10 }],
    [20, { rot: -3.00, y: -0.11, sy: 0.98, armF: -1.20, foreF: -1.10, armB: -0.80, foreB: -0.90, legF: -1.55, shinF: 0.35, legB: -1.30, shinB: 0.60, spine: -0.14 }],
    [28, { rot: -5.40, y: -0.08, sy: 0.98, armF: -1.00, foreF: -1.00, armB: -0.60, foreB: -0.70, legF: -1.20, shinF: 0.65, legB: -0.90, shinB: 0.85, spine: -0.08 }],
    [36, { rot: -6.28, y: -0.01, sy: 0.94, armF: 0.20, foreF: 0.40, armB: 0.40, foreB: 0.60, legF: -0.40, shinF: 0.80, legB: 0.10, shinB: 1.00, spine: 0.06 }],
    [44, {}]
  ] },

  // 影袭：压低身形滑步，反手一斩。位移由引擎瞬移完成，这里只管姿态。
  phantom: { total: 38, keys: [
    [0,  {}],
    [5,  { sy: 0.90, y: 0.01, x: -0.020, spine: 0.18, armF: 1.10, foreF: 1.30, armB: 0.80, foreB: 1.00, dLegF: 0.20, dShinF: 0.30 }],
    [10, { sy: 0.94, y: 0.00, x: 0.045, spine: -0.10, armF: 1.60, foreF: 1.40, armB: 0.30, foreB: 0.80, reachArmF: 0.08, dLegF: -0.25 }],
    [15, { armF: -0.30, foreF: -0.20, armB: 1.80, foreB: 1.50, reachArmF: 0.20, reachForeF: 0.22, spine: 0.22, x: 0.035, sy: 0.98 }],
    [22, { armF: 0.40, foreF: 0.60, armB: 0.90, foreB: 1.00, spine: 0.10, x: 0.008 }],
    [38, {}]
  ] },

  // 风火轮：把气凝成竖转光轮，身体侧转把轮推出去。
  wheel: { total: 48, spin: true, keys: [
    [0,  {}],
    [8,  { armF: 0.50, foreF: -0.90, armB: 0.55, foreB: -0.85, spine: -0.12, sy: 0.97, x: -0.012 }],
    [16, { armF: 0.10, foreF: -0.40, armB: 0.20, foreB: -0.35, rot: 0.25, spine: 0.06, x: 0.010, reachArmF: 0.06, reachArmB: 0.06 }],
    [24, { armF: -0.10, foreF: -0.05, armB: -0.05, foreB: 0.00, rot: 0.55, spine: 0.18, x: 0.026, reachArmF: 0.14, reachForeF: 0.18, reachArmB: 0.10, reachForeB: 0.14 }],
    [32, { armF: 0.10, foreF: 0.20, armB: 0.15, foreB: 0.25, rot: 0.35, spine: 0.10, x: 0.014 }],
    [48, {}]
  ] }
};

// 引擎里的招式名 → 帧表 key（必杀的 key 由角色数据提供）
const MOVE_KEY = {
  '轻拳': 'lp', '重拳': 'hp', '轻脚': 'lk', '重脚': 'hk',
  '蹲轻拳': 'clp', '蹲重拳': 'chp', '蹲轻脚': 'clk', '扫堂腿': 'chk',
  '跳轻拳': 'jlp', '跳重拳': 'jhp', '跳轻脚': 'jlk', '跳重脚': 'jhk',
  '旋风腿': 'spin', '闪身': 'dodge',
  '光波刃': 'beam', '倒立风车': 'handspin', '旋身升龙': 'rise',
  '影袭': 'phantom', '风火轮': 'wheel'
};

const DEFAULTS = { sx: 1, sy: 1 };

// 缓动：smoothstep 两端速度都为零，用在"出手"这种需要爆发力的段落上会显得发软。
// 因此拆成两种：前段 easeOut（一启动就快，末了减速），后段 smooth（回位有缓冲）。
function ease(t) { return t * t * (3 - 2 * t); }
function easeOut(t) { return 1 - Math.pow(1 - t, 2.2); }

function sampleAnim(anim, frame, resolve) {
  const keys = anim.keys;
  const f = anim.loop ? ((frame % anim.total) + anim.total) % anim.total : Math.min(frame, anim.total - 1);
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] <= f) i++;
  const [f0, raw0] = keys[i];
  const [f1, raw1] = keys[Math.min(i + 1, keys.length - 1)];
  const p0 = resolve ? resolve(raw0) : raw0;
  const p1 = resolve ? resolve(raw1) : raw1;
  const span = Math.max(1, f1 - f0);
  const raw = Math.max(0, Math.min(1, (f - f0) / span));
  // 出招的前 55% 用出手曲线，之后回到平滑曲线收招。循环动作（呼吸/走步）
  // 保持原来的平滑插值，否则走路会一顿一顿。
  const t = (!anim.loop && raw > 0 && anim.total > 12 && f < anim.total * 0.55)
    ? easeOut(raw) : ease(raw);
  const out = {};
  // 关键帧里没有出现的字段，基准值是「不形变」，绝不能当成 0
  for (const k of new Set([...Object.keys(p0), ...Object.keys(p1)])) {
    const a = k in p0 ? p0[k] : (DEFAULTS[k] != null ? DEFAULTS[k] : 0);
    const b = k in p1 ? p1[k] : (DEFAULTS[k] != null ? DEFAULTS[k] : 0);
    out[k] = a + (b - a) * t;
  }
  return out;
}

// 三角仿射：把源三角映射到目标三角
function triAffine(sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
  const det = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
  if (Math.abs(det) < 1e-9) return null;
  const a = ((dx1 - dx0) * (sy2 - sy0) - (dx2 - dx0) * (sy1 - sy0)) / det;
  const b = ((dy1 - dy0) * (sy2 - sy0) - (dy2 - dy0) * (sy1 - sy0)) / det;
  const c = ((dx2 - dx0) * (sx1 - sx0) - (dx1 - dx0) * (sx2 - sx0)) / det;
  const d = ((dy2 - dy0) * (sx1 - sx0) - (dy1 - dy0) * (sx2 - sx0)) / det;
  return [a, b, c, d, dx0 - a * sx0 - c * sy0, dy0 - b * sx0 - d * sy0];
}

// 循环类动画的帧量化步长：idle 一个呼吸周期 96 帧，逐帧烘焙既浪费内存也浪费算力，
// 每隔几帧取一档肉眼完全看不出来，但缓存条目数和烘焙开销能降一个数量级。
// 出手帧取 2 帧一档：格斗动作真正需要精确的是关键姿势，2 帧一档在 60fps 下
// 等于 30fps 的动画，观感没有损失，却把烘焙量直接砍半——这是低端机能跑动的关键。
const FRAME_STEP = {
  idle: 6, walk: 4, jump: 3, win: 5, crouch: 10, block: 10,
  lp: 2, hp: 2, lk: 2, hk: 2, clp: 2, chp: 2, clk: 2, chk: 2,
  jlp: 2, jhp: 2, jlk: 2, jhk: 2, sp: 2, dp: 2, sup: 3,
  // 旋转必须逐帧烘：按 18 度一档量化的话，一圈只有 20 个姿势，转起来像跳格。
  spin: 1, dodge: 1,
  beam: 2, handspin: 1, rise: 1, phantom: 2, wheel: 1,
  hitstun: 2, blockstun: 2, knockdown: 2
};

// 这几套动作会把肢体甩出立绘原边界很远（直拳、鞭腿、突进、必杀），
// 只有它们需要最宽的画布边距。其余招式省下的白边全归内存。
const WIDE_ANIM = new Set(['hp', 'hk', 'chp', 'chk', 'jhp', 'jhk', 'sp', 'dp', 'sup', 'spin',
  'beam', 'handspin', 'rise', 'phantom', 'wheel']);

export class SpriteRig {
  constructor(img, charId, outH) {
    this.img = img;
    this.w = img.naturalWidth || img.width;
    this.h = img.naturalHeight || img.height;
    this.outH = outH || 232;
    this.scale = this.outH / this.h;
    this.outW = Math.round(this.w * this.scale);
    // 出拳/踢腿会把肢体甩到立绘原始边界之外，烘焙画布必须留出安全边距。
    // 但只有大幅挥击才需要 0.62 的富余；普通招式按 0.30 就够，
    // 统一按 0.62 留白会让每张画布宽出近一半，内存和时间全花在白边上。
    this.padX = Math.round(this.outW * 0.62);
    this.padXs = Math.round(this.outW * 0.30);
    this.padY = Math.round(this.outH * 0.10);
    // 旋转类招式（旋风腿）整个人绕着胯转一整圈，扫过的圆比立绘本身大得多。
    // 普通画布装不下，会把人裁掉半个身子，所以要单独一套更大的画布。
    this.spinPadX = Math.round(this.outH * 0.38);
    this.spinPadTop = Math.round(this.outH * 0.07);
    this.spinPadBot = Math.round(this.outH * 0.26);

    const joints = {};
    const cfg = CHAR_RIG[charId] || {};
    for (const k of Object.keys(BASE)) joints[k] = cfg[k] || BASE[k];
    this.joints = joints;
    // 素材朝向：朝左的（诗人、醉仙）镜像上场，所以骨骼里的"正前方"是画面左边。
    // 帧表里的角度统一用「角色本地角」表示：0 = 正前方，正 = 朝下，负 = 朝上。
    // 本地角与世界角的关系随朝向翻转（朝左时正前方是世界角 π，朝下要往回转）。
    this.artLeft = !!cfg.artLeft;
    this.forward = this.artLeft ? Math.PI : 0;
    this.toWorld = (L) => (this.artLeft ? Math.PI - L : L);
    this.toLocal = (W) => (this.artLeft ? Math.PI - W : W);
    this.bones = buildBones(joints);
    this.nb = this.bones.length;

    // 各段骨骼的静息世界角（像素空间，y 向下，0 = 朝画面右，+1.57 = 朝下，-1.57 = 朝上）
    const worldAng = (a, b) => Math.atan2((b[1] - a[1]) * this.h, (b[0] - a[0]) * this.w);
    this.restAngle = {
      armF: worldAng(joints.shoulderF, joints.elbowF),
      foreF: worldAng(joints.elbowF, joints.handF),
      armB: worldAng(joints.shoulderB, joints.elbowB),
      foreB: worldAng(joints.elbowB, joints.handB),
      legF: worldAng(joints.hipF, joints.kneeF),
      shinF: worldAng(joints.kneeF, joints.footF),
      legB: worldAng(joints.hipB, joints.kneeB),
      shinB: worldAng(joints.kneeB, joints.footB)
    };
    // 帧表里写的是本地角，所以静息值也要换算到本地坐标系。
    this.restOffset = {};
    for (const k of Object.keys(this.restAngle)) this.restOffset[k] = this.toLocal(this.restAngle[k]);

    const cols = MESH_C + 1, rows = MESH_R + 1;
    this.cols = cols; this.rows = rows;
    const n = cols * rows;
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.weights = new Float32Array(n * this.nb);
    const pad = 0.03;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const nx = (c / MESH_C) * (1 + pad * 2) - pad;
        const ny = (r / MESH_R) * (1 + pad * 2) - pad;
        this.vx[i] = nx * this.w;
        this.vy[i] = ny * this.h;
        let sum = 0;
        for (let b = 0; b < this.nb; b++) {
          const bn = this.bones[b];
          let w;
          if (bn.id === 'root') w = bn.base;
          else {
            const d = distToSeg(nx, ny, bn.seg[0], bn.seg[1]);
            // 过渡带宽窄直接决定弯曲时是拉出弧线还是拽出尖刺，由 RIG_TUNE 控制
            w = Math.exp(-RIG_TUNE.exp * Math.pow(d / (bn.sigma * RIG_TUNE.sigma), 2));
            if (bn.id === 'head' && ny < bn.pivot[1]) w = Math.max(w, 0.85);
          }
          this.weights[i * this.nb + b] = w;
          sum += w;
        }
        const inv = 1 / (sum || 1);
        for (let b = 0; b < this.nb; b++) this.weights[i * this.nb + b] *= inv;
      }
    }
    // 线性混合蒙皮最多只该让四根骨骼影响同一个顶点。多出来的那些往往是
    // "隔了一条腿的对侧小腿"这种远邻骨，权重小但方向错，正是顶点被拽出
    // 尖刺的来源。先裁到 top-4，再沿网格做一轮平滑把交界处的跳变抹平，
    // 平滑完再裁一次并归一化。
    this.trimWeights(4);
    for (let s = 0; s < (RIG_TUNE.smooth | 0); s++) this.smoothWeights();
    this.trimWeights(4);
    this.buildOpaqueMask();
    this.boneIdx = {};
    for (let b = 0; b < this.nb; b++) this.boneIdx[this.bones[b].id] = b;
    this.buildParts();

    this.cache = new Map();
    this.cacheOrder = [];
  }

  // 生成「底图 + 八块刚性肢体」。
  // 流程：把立绘缩到烘焙分辨率 → 逐像素判定归哪根肢体 → 肢体像素从底图上抹掉
  // 并用同行最近邻补色 → 每块肢体单独出一张透明贴图。
  buildParts() {
    this.partCv = null; this.plate = null; this.plateWeights = null;
    const ph = this.outH;
    const pw = Math.max(4, Math.round(this.w * ph / this.h));
    let src;
    try {
      const cv = document.createElement('canvas');
      cv.width = pw; cv.height = ph;
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(this.img, 0, 0, pw, ph);
      src = g.getImageData(0, 0, pw, ph).data;
    } catch (e) {
      return;   // 跨域等异常：退回纯连续蒙皮，功能不受影响
    }
    const N = pw * ph;
    const names = PART_BACK.concat(PART_FRONT);
    const lab = new Int8Array(N).fill(-1);
    // 骨轴换算到烘焙像素空间，判定用像素距离（归一化坐标是椭圆不是圆）
    const segs = names.map(id => {
      const b = this.bones[this.boneIdx[id]];
      const s0 = b.seg[0], s1 = b.seg[1];
      return {
        cap: PART_DEF[id].cap * ph,
        y0: PART_DEF[id].y0, y1: PART_DEF[id].y1,
        a: [s0[0] * pw, s0[1] * ph],
        b: [s1[0] * pw, s1[1] * ph]
      };
    });
    // 逐像素：取"距离 / 该肢体半宽"最小的那根，且必须小于 1（落在肢体范围内）
    for (let y = 0; y < ph; y++) {
      const ny = y / ph;
      for (let x = 0; x < pw; x++) {
        const k = y * pw + x;
        if (src[k * 4 + 3] < 16) continue;
        let best = -1, bestR = 1;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          if (ny < s.y0 || ny > s.y1) continue;
          const r = distToSeg(x, y, s.a, s.b) / s.cap;
          if (r < bestR) { bestR = r; best = i; }
        }
        if (best >= 0) lab[k] = best;
      }
    }
    // 认领率异常说明 cap 标错了（比如整条腿没认到、或者把躯干吃掉一半），
    // 留个可读的数给探针，别等上线才看出来。
    let claimed = 0, total = 0;
    for (let k = 0; k < N; k++) {
      if (src[k * 4 + 3] < 16) continue;
      total++;
      if (lab[k] >= 0) claimed++;
    }
    this.partClaim = +(claimed / (total || 1)).toFixed(3);

    // 底图：把肢体像素抹掉，用同一行里最近的非肢体不透明像素补色。
    // 优先朝身体中线方向找——腰腹、裤腰的横向色带本来就连续，补出来和原图几乎一致。
    const cxPx = Math.round(this.joints.hip[0] * pw);
    const plate = new Uint8ClampedArray(src);
    for (let y = 0; y < ph; y++) {
      const row = y * pw;
      for (let x = 0; x < pw; x++) {
        const k = row + x;
        if (lab[k] < 0) continue;
        const dirs = x < cxPx ? [1, -1] : [-1, 1];
        let found = -1;
        for (const s of dirs) {
          for (let t = 1; t <= pw; t++) {
            const xx = x + s * t;
            if (xx < 0 || xx >= pw) break;
            const kk = row + xx;
            if (lab[kk] < 0 && src[kk * 4 + 3] > 40) { found = kk; break; }
          }
          if (found >= 0) break;
        }
        if (found < 0) {
          // 整行都没有可参考的像素（手臂悬在身体外侧之外）：改查上下
          for (let t = 1; t <= ph && found < 0; t++) {
            for (const yy of [y - t, y + t]) {
              if (yy < 0 || yy >= ph) continue;
              const kk = yy * pw + x;
              if (lab[kk] < 0 && src[kk * 4 + 3] > 40) { found = kk; break; }
            }
          }
        }
        if (found >= 0) {
          plate[k * 4] = src[found * 4];
          plate[k * 4 + 1] = src[found * 4 + 1];
          plate[k * 4 + 2] = src[found * 4 + 2];
        } else {
          plate[k * 4 + 3] = 0;
        }
      }
    }

    // 单方向最近邻补色会把手臂对侧的纹理一条条搬过来：底图上出现明暗交替的
    // 横带/竖带（原图对照里很刺眼）。这里改成对周围一圈有效像素做距离加权
    // 平均：没有方向性，颜色从躯干平滑过渡到袖口，抬手时露出来的是一块肉色
    // 而不是条纹。半径要大于手臂半宽，否则中心取不到周围像素。
    const R = Math.max(9, Math.round(0.030 * ph * 0.9));
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const k = y * pw + x;
        if (lab[k] < 0) continue;
        let sr = 0, sg = 0, sb = 0, sw = 0;
        for (let dy = -R; dy <= R; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= ph) continue;
          for (let dx = -R; dx <= R; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= pw) continue;
            const kk = yy * pw + xx;
            if (lab[kk] >= 0 || src[kk * 4 + 3] < 40) continue;
            const wt = 1 / (1 + dx * dx + dy * dy);
            sr += src[kk * 4] * wt; sg += src[kk * 4 + 1] * wt; sb += src[kk * 4 + 2] * wt;
            sw += wt;
          }
        }
        if (sw > 0) {
          plate[k * 4] = sr / sw; plate[k * 4 + 1] = sg / sw; plate[k * 4 + 2] = sb / sw;
        }
        // sw == 0：整圈都没有有效像素，保留上面横向补色的结果
      }
    }

    const put = (data) => {
      const cv = document.createElement('canvas');
      cv.width = pw; cv.height = ph;
      const g = cv.getContext('2d');
      const out = g.createImageData(pw, ph);
      out.data.set(data);
      g.putImageData(out, 0, 0);
      return cv;
    };
    this.plate = put(plate);

    this.partCv = {};
    for (let i = 0; i < names.length; i++) {
      // 膨胀 2px 让肘/膝两段互相压住，弯起来才不会露缝；再 3×3 羽化 1px 抹硬边
      const m = new Float32Array(N);
      for (let k = 0; k < N; k++) if (lab[k] === i) m[k] = 1;
      const dil = new Float32Array(N);
      for (let y = 0; y < ph; y++) {
        for (let x = 0; x < pw; x++) {
          const k = y * pw + x;
          if (m[k] > 0) { dil[k] = 1; continue; }
          let any = 0;
          for (let dy = -2; dy <= 2 && !any; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= ph) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const xx = x + dx;
              if (xx < 0 || xx >= pw) continue;
              if (m[yy * pw + xx] > 0) { any = 1; break; }
            }
          }
          dil[k] = any;
        }
      }
      const fea = new Float32Array(N);
      for (let y = 0; y < ph; y++) {
        for (let x = 0; x < pw; x++) {
          let s = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= ph) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx;
              if (xx < 0 || xx >= pw) continue;
              s += dil[yy * pw + xx]; n++;
            }
          }
          fea[y * pw + x] = n ? s / n : 0;
        }
      }
      const out = new Uint8ClampedArray(N * 4);
      for (let k = 0; k < N; k++) {
        if (fea[k] <= 0.01) continue;
        out[k * 4] = src[k * 4];
        out[k * 4 + 1] = src[k * 4 + 1];
        out[k * 4 + 2] = src[k * 4 + 2];
        out[k * 4 + 3] = src[k * 4 + 3] * (fea[k] > 1 ? 1 : fea[k]);
      }
      this.partCv[names[i]] = put(out);
    }

    // 底图网格用的权重：肢体骨骼的影响全部转给脊柱。
    // 肢体像素已经从底图上抹掉了，网格里再留着肢体骨骼只会把肩膀附近的
    // 躯干像素拽出去——那正是要消灭的现象。
    const nb = this.nb;
    const w2 = new Float32Array(this.weights);
    const limb = new Set(names);
    const n = this.cols * this.rows;
    for (let i = 0; i < n; i++) {
      const base = i * nb;
      let acc = 0;
      for (let b = 0; b < nb; b++) {
        if (limb.has(this.bones[b].id)) { acc += w2[base + b]; w2[base + b] = 0; }
      }
      w2[base + 1] += acc;
      let sum = 0;
      for (let b = 0; b < nb; b++) sum += w2[base + b];
      const inv = 1 / (sum || 1);
      for (let b = 0; b < nb; b++) w2[base + b] *= inv;
    }
    this.plateWeights = w2;
  }

  // 立绘外围和两腿之间是大片全透明区域，那些三角画进去什么都不产生，
  // 却要付一次 clip+transform+drawImage 的钱。网格加密到 20×26 之后
  // 三角数接近一千一，其中四成是空的——把这些挑出来跳过，烘焙速度基本
  // 回到加密之前的水平。判定很保守：三个顶点加三个内点全透明才敢跳。
  buildOpaqueMask() {
    this.opaque = null;
    const sw = 200, sh = Math.max(1, Math.round(sw * this.h / this.w));
    let data;
    try {
      const cv = document.createElement('canvas');
      cv.width = sw; cv.height = sh;
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(this.img, 0, 0, sw, sh);
      data = g.getImageData(0, 0, sw, sh).data;
    } catch (e) {
      return;   // 跨域污染等情况：不做剔除，全部照画
    }
    const at = (px, py) => {
      const x = Math.round((px / this.w) * (sw - 1));
      const y = Math.round((py / this.h) * (sh - 1));
      if (x < 0 || y < 0 || x >= sw || y >= sh) return 0;
      return data[(y * sw + x) * 4 + 3];
    };
    const cols = this.cols;
    const cells = MESH_C * MESH_R * 2;
    const mask = new Uint8Array(cells);
    let i = 0;
    for (let r = 0; r < MESH_R; r++) {
      for (let c = 0; c < MESH_C; c++) {
        const a = r * cols + c, b = a + 1, cc = a + cols, d = cc + 1;
        // 两个三角： (a,b,d) 与 (a,d,cc)
        for (const tri of [[a, b, d], [a, d, cc]]) {
          const [i0, i1, i2] = tri;
          const pts = [i0, i1, i2].map(k => [this.vx[k], this.vy[k]]);
          let any = 0;
          for (const p of pts) any = Math.max(any, at(p[0], p[1]));
          if (any < 6) {
            // 顶点都透明，再探三个内点（重心细分），防止细描边整个落在三角内部
            const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
            const cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
            let inner = at(cx, cy);
            for (let k = 0; k < 3; k++) {
              const p = pts[k];
              inner = Math.max(inner, at((p[0] + cx) / 2, (p[1] + cy) / 2));
            }
            if (inner < 6) { mask[i] = 0; i++; continue; }
          }
          mask[i] = 1; i++;
        }
      }
    }
    this.opaque = mask;
  }

  // 只保留每个顶点权重最大的 k 根骨骼，其余清零后重新归一化。
  // 不这么做的话，一个顶点可能同时被七八根骨影响，其中微小权重的那些方向
  // 完全无关（比如右手顶点被左小腿带走 0.02），叠起来就是局部鼓包。
  trimWeights(k) {
    const nb = this.nb, n = this.cols * this.rows, w = this.weights;
    const idx = new Int32Array(nb);
    for (let i = 0; i < n; i++) {
      const base = i * nb;
      for (let b = 0; b < nb; b++) idx[b] = b;
      // 骨骼只有十来根，插入排序足够
      for (let a = 1; a < nb; a++) {
        const id = idx[a], wv = w[base + id];
        let j = a - 1;
        while (j >= 0 && w[base + idx[j]] < wv) { idx[j + 1] = idx[j]; j--; }
        idx[j + 1] = id;
      }
      let sum = 0;
      for (let a = 0; a < k; a++) sum += w[base + idx[a]];
      const keep = new Set();
      for (let a = 0; a < k; a++) { if (w[base + idx[a]] > 0) keep.add(idx[a]); }
      const inv = 1 / (sum || 1);
      for (let b = 0; b < nb; b++) w[base + b] = keep.has(b) ? w[base + b] * inv : 0;
    }
  }

  // 沿网格四邻域对权重做一次轻度平均（自身权 0.5，四邻各 0.125）。
  // 目的是抹掉交界处"这一格归手臂、下一格归躯干"的跳变，
  // 弯曲时轮廓才会连成一条弧，而不是折出一个角。
  smoothWeights() {
    const { cols, rows, nb } = this;
    const n = cols * rows;
    const src = this.weights;
    const dst = new Float32Array(n * nb);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c, base = i * nb;
        for (let b = 0; b < nb; b++) dst[base + b] = src[base + b] * 0.5;
        let k = 0.5;
        const add = (j) => {
          const jb = j * nb;
          for (let b = 0; b < nb; b++) dst[base + b] += src[jb + b] * 0.125;
          k += 0.125;
        };
        if (c > 0) add(i - 1);
        if (c < cols - 1) add(i + 1);
        if (r > 0) add(i - cols);
        if (r < rows - 1) add(i + cols);
        const inv = 1 / k;
        let sum = 0;
        for (let b = 0; b < nb; b++) { dst[base + b] *= inv; sum += dst[base + b]; }
        const s2 = 1 / (sum || 1);
        for (let b = 0; b < nb; b++) dst[base + b] *= s2;
      }
    }
    this.weights = dst;
  }

  // 递归算出每根骨骼的仿射矩阵 [a,b,c,d,e,f]（源空间 → 形变空间）
  boneMatrices(pose) {
    const px = this.w, py = this.h;
    const hip = [this.joints.hip[0] * px, this.joints.hip[1] * py];
    const sx = pose.sx == null ? 1 : pose.sx;
    const sy = pose.sy == null ? 1 : pose.sy;
    const rot = pose.rot || 0;
    const dx = (pose.x || 0) * py, dy = (pose.y || 0) * py;

    // root: 以胯为轴的 缩放→旋转→平移
    const cR = Math.cos(rot), sR = Math.sin(rot);
    const root = [
      cR * sx, sR * sx,
      -sR * sy, cR * sy,
      hip[0] + dx - (cR * sx * hip[0] - sR * sy * hip[1]),
      hip[1] + dy - (sR * sx * hip[0] + cR * sy * hip[1])
    ];
    const mats = [root];
    const rot2 = (t) => [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t)];
    const scaleX = (k) => [k, 0, 0, 1];
    // 四肢用「世界朝向」语义：帧表写的是这一段在世界上指向哪（0 = 正前方），
    // 而不是相对静姿转了多少。各角色静姿差太多——有人垂手、有人举弓、有人抱着酒坛，
    // 用增量写必然有角色动作反方向（醉仙出拳朝背后打就是这么来的）。
    // 换算：目标世界角 - 静息世界角 = 实际要转的角度。
    const upRot = {};

    for (let i = 1; i < this.nb; i++) {
      const b = this.bones[i];
      const par = this.bones[b.parent];
      const reach = pose['reach' + b.id.slice(0, 1).toUpperCase() + b.id.slice(1)];
      let a;
      if (this.restAngle[b.id] !== undefined) {
        const rest = this.restAngle[b.id];
        const off = pose[b.id];
        const dOff = pose['d' + b.id] || 0;
        // 目标世界角：帧表没写就用静息角，写了就以本地角（正前方为零）换算
        const targetL = (off == null ? this.restOffset[b.id] : off) + dOff;
        const target = this.toWorld(targetL);
        if (par && this.restAngle[par.id] !== undefined) {
          // 下段（肘/膝）：它的世界角里已经含了上段的旋转，要减掉
          a = target - rest - (upRot[par.id] || 0);
        } else {
          a = target - rest;
        }
      } else {
        a = pose[b.id] || 0;
      }
      upRot[b.id] = a;
      const pv = [b.pivot[0] * px, b.pivot[1] * py];
      // 自身绕 pivot 旋转：T(p) R T(-p)；带 reach 时先在骨骼轴向上做伸缩，
      // 也就是 T(p)·R(a+θ)·S(k,1)·R(-θ)·T(-p)。pivot 保持不动，远端伸出去。
      //
      // 以前 reach 写成 m[4] += reach*px，那是把整根骨骼平移：前臂会整根离开肘部，
      // 小腿会被拽成一条橡皮条——"身体某一部分凸出来、不像正常手脚运动"的元凶之一。
      // 改成沿轴伸缩后，关节连接处不动，只是这一段变长，读起来是"伸"不是"飞"。
      let self;
      if (reach) {
        const dxs = (b.seg[1][0] - b.seg[0][0]) * px;
        const dys = (b.seg[1][1] - b.seg[0][1]) * py;
        const th = Math.atan2(dys, dxs);
        const L = mul(mul(rot2(a + th), scaleX(1 + reach)), rot2(-th));
        self = [L[0], L[1], L[2], L[3],
          pv[0] - (L[0] * pv[0] + L[2] * pv[1]),
          pv[1] - (L[1] * pv[0] + L[3] * pv[1])];
      } else {
        const ca = Math.cos(a), sa = Math.sin(a);
        self = [ca, sa, -sa, ca, pv[0] - ca * pv[0] + sa * pv[1], pv[1] - sa * pv[0] - ca * pv[1]];
      }
      mats[i] = mul(this.bones[i].parent >= 0 ? mats[this.bones[i].parent] : root, self);
    }
    return mats;
  }

  deform(pose) {
    return this.deformMats(this.boneMatrices(pose));
  }

  deformMats(mats) {
    const n = this.cols * this.rows;
    const ox = new Float32Array(n), oy = new Float32Array(n);
    const nb = this.nb;
    const w = this.plateWeights || this.weights;
    for (let i = 0; i < n; i++) {
      const vx = this.vx[i], vy = this.vy[i];
      let accX = 0, accY = 0;
      for (let b = 0; b < nb; b++) {
        const wb = w[i * nb + b];
        if (wb < 0.0015) continue;
        const m = mats[b];
        accX += (m[0] * vx + m[2] * vy + m[4]) * wb;
        accY += (m[1] * vx + m[3] * vy + m[5]) * wb;
      }
      ox[i] = accX; oy[i] = accY;
    }
    return { ox, oy };
  }

  // 分件绘制：整块贴图按该骨骼的仿射矩阵刚性变换。
  //
  // 单位必须对齐：骨骼矩阵 m 是在「原立绘像素空间」里算的（317×620 那种），
  // 而分件贴图 partCv 是按烘焙分辨率出的（outW×outH，和 outH/this.h 同比例）。
  // 设烘焙缩放为 k = outH/this.h，则贴图像素 t 对应原图像素 t/k，
  // 仿射 m 作用后 canvas = px + k·m(t/k) = px + A·t + k·e（仿射可分解）。
  // 所以线性部分要的是原样的 m[0..3]，平移部分才是 px + k·m[4..5]。
  //
  // 以前这里写成了 k·m[0..3]，等于把缩放算了两遍：手臂被缩到 54% 大小、
  // 挤在左上角，躯干却还是原尺寸——拼起来就是"手脚是另一块、还接不上"。
  // 重建误差 27 就是这么来的（对上了应该在 5 以内）。
  //
  // 直接按画布像素算矩阵（源图坐标 → 画布坐标 = (px + k·x, pt + k·y)），
  // 避免"源图缩放一次、画布再缩放一次"的二次重采样糊边。
  drawPart(ctx, id, mats, px, pt) {
    const cv = this.partCv[id];
    const b = this.boneIdx[id];
    if (!cv || b == null) return;
    const m = mats[b], k = this.scale;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.transform(m[0], m[1], m[2], m[3], px + k * m[4], pt + k * m[5]);
    ctx.drawImage(cv, 0, 0, cv.width, cv.height, 0, 0, cv.width, cv.height);
    ctx.restore();
  }

  renderTo(canvas, pose, box) {
    const ctx = canvas.getContext('2d');
    const px = box ? box.px : this.padX;
    const pt = box ? box.pt : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const mats = this.boneMatrices(pose);

    // 后侧肢体画在身体之后，前侧画在身体之前。
    // 分件的意义就在这里：手臂转到哪儿都不会把腰腹的像素一起带走，
    // 底图上原本被手臂挡住的区域已经补好了肉，抬手时露出来的是完整的躯干。
    if (this.partCv) for (const id of PART_BACK) this.drawPart(ctx, id, mats, px, pt);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(px, pt);
    ctx.scale(this.scale, this.scale);
    this.drawMesh(ctx, mats);

    if (this.partCv) for (const id of PART_FRONT) this.drawPart(ctx, id, mats, px, pt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 把这一帧的肢体末端落点记在画布上，供渲染层把打击光效贴到拳锋/脚尖。
    // 光效用固定坐标时，弧光扫在 y≈-96，而真实拳锋在 y≈-215，差了一个身位，
    // 看起来就像"人在打空气"。末端骨骼的矩阵已经含父级累积变换，直接用即可。
    const tipAt = (boneId, joint) => {
      const a = mats[this.boneIdx[boneId]];
      const p = [this.joints[joint][0] * this.w, this.joints[joint][1] * this.h];
      return [
        (a[0] * p[0] + a[2] * p[1] + a[4]) * this.scale + box.px,
        (a[1] * p[0] + a[3] * p[1] + a[5]) * this.scale + box.pt
      ];
    };
    // 腿没有做刚性分件（宽松裤装切开会露出乱色块），它走的是网格蒙皮。
    // 网格顶点经过 top-4 权重裁剪和平滑，实际位移远小于 shinF 的骨骼矩阵——
    // 用矩阵算脚尖会把光效甩到对手身上，而脚还在自己身前。这里直接取
    // 变形后的网格顶点，光效才和观众看到的脚在同一点。
    const footAt = (joint) => {
      const { ox, oy } = this.deformMats(mats);
      const jx = this.joints[joint][0] * this.w, jy = this.joints[joint][1] * this.h;
      let best = 0, bd = Infinity;
      for (let i = 0; i < this.vx.length; i++) {
        const d = (this.vx[i] - jx) ** 2 + (this.vy[i] - jy) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      return [ox[best] * this.scale + box.px, oy[best] * this.scale + box.pt];
    };
    ctx.canvas.__tips = {
      handF: tipAt('foreF', 'handF'), handB: tipAt('foreB', 'handB'),
      footF: footAt('footF'), footB: footAt('footB')
    };
  }

  drawMesh(ctx, mats) {
    const { ox, oy } = this.deformMats(mats);
    const img = this.plate || this.img;
    const cols = this.cols;
    // 三角外扩量必须换算成"画布像素"再回到源图像素。原来固定 0.7 源像素，
    // 在 216 高的烘焙图上只有 0.19 画布像素，等于没外扩；分辨率一提高，
    // 网格接缝就会以发丝状裂纹的形式暴露出来。现在恒定 2.2 画布像素。
    const grow = 2.2 / this.scale;
    const mask = this.opaque;
    let t = 0;
    for (let r = 0; r < MESH_R; r++) {
      for (let c = 0; c < MESH_C; c++) {
        const i00 = r * cols + c, i10 = i00 + 1, i01 = i00 + cols, i11 = i01 + 1;
        if (!mask || mask[t]) this.tri(ctx, i00, i10, i11, ox, oy, grow, img);
        t++;
        if (!mask || mask[t]) this.tri(ctx, i00, i11, i01, ox, oy, grow, img);
        t++;
      }
    }
  }

  tri(ctx, a, b, c, ox, oy, growPx, img) {
    img = img || this.img;
    const sx0 = this.vx[a], sy0 = this.vy[a];
    const sx1 = this.vx[b], sy1 = this.vy[b];
    const sx2 = this.vx[c], sy2 = this.vy[c];
    let dx0 = ox[a], dy0 = oy[a], dx1 = ox[b], dy1 = oy[b], dx2 = ox[c], dy2 = oy[c];
    // 目标三角外扩，消除网格接缝
    const mx = (dx0 + dx1 + dx2) / 3, my = (dy0 + dy1 + dy2) / 3;
    const grow = growPx == null ? 0.7 : growPx;
    const ex = (x, y) => {
      const len = Math.hypot(x - mx, y - my) || 1;
      return [x + (x - mx) / len * grow, y + (y - my) / len * grow];
    };
    [dx0, dy0] = ex(dx0, dy0);
    [dx1, dy1] = ex(dx1, dy1);
    [dx2, dy2] = ex(dx2, dy2);

    const m = triAffine(sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2);
    if (!m) return;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(dx0, dy0); ctx.lineTo(dx1, dy1); ctx.lineTo(dx2, dy2); ctx.closePath();
    ctx.clip();
    ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    // 关键性能点：以前每个三角都 drawImage 整张立绘，504 个三角就是每帧采样几百 MB，
    // 核显/软件渲染的机器直接卡死。这里只画三角形在源图上的包围盒，
    // 变换后语义完全等价，但采样量降到几十分之一。
    const bx0 = Math.min(sx0, sx1, sx2), by0 = Math.min(sy0, sy1, sy2);
    const bx1 = Math.max(sx0, sx1, sx2), by1 = Math.max(sy0, sy1, sy2);
    const pad = 2;
    const ix = Math.max(0, Math.floor(bx0 - pad));
    const iy = Math.max(0, Math.floor(by0 - pad));
    const iw = Math.min(this.w, Math.ceil(bx1 + pad)) - ix;
    const ih = Math.min(this.h, Math.ceil(by1 + pad)) - iy;
    if (iw <= 0 || ih <= 0) { ctx.restore(); return; }
    // 源图可能不是原分辨率（底图是烘焙分辨率的缩图），源矩形必须按比例换算，
    // 否则整张底图会被当成原图采样——躯干直接错位，拉伸比和重建误差全部失真。
    // 这里同时把源矩形裁进图内、目标矩形按比例同步收缩，避免浏览器做拉伸补偿。
    const kx = img.width / this.w, ky = img.height / this.h;
    const sx = ix * kx, sy = iy * ky, sw = iw * kx, sh = ih * ky;
    const cx0 = Math.max(0, sx), cy0 = Math.max(0, sy);
    const cx1 = Math.min(img.width, sx + sw), cy1 = Math.min(img.height, sy + sh);
    if (cx1 <= cx0 || cy1 <= cy0) { ctx.restore(); return; }
    const fx = (cx0 - sx) / sw, fy = (cy0 - sy) / sh;
    const fw = (cx1 - cx0) / sw, fh = (cy1 - cy0) / sh;
    ctx.drawImage(img, cx0, cy0, cx1 - cx0, cy1 - cy0,
      ix + fx * iw, iy + fy * ih, fw * iw, fh * ih);
    ctx.restore();
  }

  // 找这套动作里已烘焙过、且与目标帧最接近的一帧（用于预算不足时顶上）
  nearestBakedFrame(anim, idx) {
    let best = null, bestD = Infinity;
    for (const key of this.cacheOrder) {
      const p = key.lastIndexOf('#');
      if (p < 0 || key.slice(0, p) !== anim) continue;
      const f = +key.slice(p + 1);
      const d = Math.abs(f - idx);
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  }

  touch(k) {
    const at = this.cacheOrder.indexOf(k);
    if (at >= 0) { this.cacheOrder.splice(at, 1); this.cacheOrder.push(k); }
  }

  // 只查缓存，绝不触发烘焙。残影这类装饰性绘制用它，避免把烘焙量放大两三倍。
  peekFrame(anim, frameIdx) {
    const animDef = ANIMS[anim] || ANIMS.idle;
    let idx = animDef.loop
      ? ((frameIdx % animDef.total) + animDef.total) % animDef.total
      : Math.max(0, Math.min(animDef.total - 1, frameIdx));
    const step = FRAME_STEP[anim] || 1;
    if (step > 1) idx = Math.floor(idx / step) * step;
    const k = anim + '#' + idx;
    const cv = this.cache.get(k);
    if (cv) { this.touch(k); return cv; }
    // 这一档没烘过就退回最近的一档，还是没烘过就放弃这一层残影
    const near = this.nearestBakedFrame(anim, idx);
    if (near == null) return null;
    const nk = anim + '#' + near;
    const ncv = this.cache.get(nk);
    if (ncv) this.touch(nk);
    return ncv || null;
  }

  // 取（并缓存）指定帧的位图
  frame(anim, frameIdx) {
    const animDef = ANIMS[anim] || ANIMS.idle;
    let idx = animDef.loop
      ? ((frameIdx % animDef.total) + animDef.total) % animDef.total
      : Math.max(0, Math.min(animDef.total - 1, frameIdx));
    const step = FRAME_STEP[anim] || 1;
    if (step > 1) idx = Math.floor(idx / step) * step;
    const k = anim + '#' + idx;
    let cv = this.cache.get(k);
    if (cv) { this.touch(k); return cv; }

    // 预算用完了：先拿最接近的已烘焙帧顶着，下一帧再补
    if (!canBake()) {
      const near = this.nearestBakedFrame(anim, idx);
      if (near != null) {
        const nk = anim + '#' + near;
        const ncv = this.cache.get(nk);
        if (ncv) { this.touch(nk); return ncv; }
      }
      // 这套动作一张都没有过（刚开局）：允许强制烘一次，否则人物会空白
      if (this.cache.size > 0) {
        const first = this.cacheOrder[this.cacheOrder.length - 1];
        const fcv = this.cache.get(first);
        if (fcv) return fcv;
      }
    }

    const pose = this.poseAt(anim, idx);
    // 旋转类动作换用能装下整圈的大画布；大幅挥击用宽边距；其余沿用紧凑画布。
    // 每个动作各用各的边距，实际用的 px 会挂在画布上，draw 时按它对齐。
    const box = animDef.bigBox
      ? { px: this.spinPadX, pt: this.spinPadTop, bot: this.spinPadBot }
      : { px: WIDE_ANIM.has(anim) ? this.padX : this.padXs, pt: 0, bot: this.padY };
    cv = document.createElement('canvas');
    cv.width = this.outW + box.px * 2;
    cv.height = this.outH + box.pt + box.bot;
    this.renderTo(cv, pose, box);
    // 绘制时需要知道画布里脚底中点在什么位置，挂到画布对象上，draw 直接用
    cv.__px = box.px; cv.__pt = box.pt;
    bakeCount++;
    this.cache.set(k, cv);
    this.cacheOrder.push(k);
    if (this.cacheOrder.length > CACHE_MAX) {
      const old = this.cacheOrder.shift();
      this.cache.delete(old);
    }
    return cv;
  }

  // 帧表里的四肢字段是「相对正前方」的角度，没写就等于静息。
  // 插值前先把没写的字段补成静息偏移量，这样两个关键帧之间插出来的
  // 仍然是同一个坐标系里的角度（否则从"静息"过渡到"出拳"会走错方向）。
  resolvePose(p) {
    const out = Object.assign({}, p);
    for (const k of Object.keys(this.restOffset)) {
      if (out[k] == null) out[k] = this.restOffset[k];
    }
    return out;
  }

  // 次级运动：真实人体不是所有部位同时到位。头比躯干晚一点点，后侧的
  // 手臂和腿慢半拍，整个人才有重量。做法是让这些骨骼部分采用「早两帧」
  // 的角度——采样点往后挪，角度自然滞后。只改这几个字段，躯干与出招肢体
  // 保持逐帧精确，手感不受影响。
  applySecondary(animDef, idx, pose) {
    const lag = (field, delay, blend) => {
      const p = sampleAnim(animDef, idx - delay, (raw) => this.resolvePose(raw));
      const a = pose[field] || 0, b = p[field];
      if (b == null && !pose[field]) return;
      pose[field] = a * (1 - blend) + (b || 0) * blend;
    };
    lag('head', 2, 0.55);
    lag('armB', 1, 0.40);
    lag('foreB', 1, 0.40);
    lag('legB', 1, 0.30);
    lag('shinB', 1, 0.30);
  }

  // 取某一帧最终使用的姿势（含次级运动）。烘焙和诊断都走这里，
  // 保证"看到的"和"量到的"是同一套数据。
  poseAt(anim, idx) {
    const def = ANIMS[anim] || ANIMS.idle;
    const p = sampleAnim(def, idx, (raw) => this.resolvePose(raw));
    this.applySecondary(def, idx, p);
    return p;
  }

  // 诊断用：某一帧里被拉得最狠的那条网格边有多长（相对原始长度）。
  // 数值远大于 1 就说明该处皮肤被单根骨骼拽成了尖刺——"身体某部分凸出来"
  // 在几何上的定义就是这个。正常姿势应普遍低于 1.6。
  strainAt(anim, idx) {
    const { ox, oy } = this.deform(this.poseAt(anim, idx));
    const cols = this.cols;
    let worst = 0, wi = -1;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (this.opaque && !this.opaque[Math.min(this.opaque.length - 1, (r * MESH_C + c) * 2)]) continue;
        for (const j of [c < cols - 1 ? i + 1 : -1, r < this.rows - 1 ? i + cols : -1]) {
          if (j < 0) continue;
          const s = Math.hypot(this.vx[j] - this.vx[i], this.vy[j] - this.vy[i]) || 1;
          const d = Math.hypot(ox[j] - ox[i], oy[j] - oy[i]);
          const ratio = d / s;
          if (ratio > worst) { worst = ratio; wi = i; }
        }
      }
    }
    return { ratio: worst, at: wi };
  }

  // 渲染层调用：flip=1 保持素材朝向，-1 镜像；peek=true 时只画已烘焙的帧
  draw(ctx, anim, frameIdx, x, y, flip, drawH, alpha, peek) {
    const cv = peek ? this.peekFrame(anim, frameIdx) : this.frame(anim, frameIdx);
    if (!cv) return;
    const px = cv.__px == null ? this.padX : cv.__px;
    const pt = cv.__pt == null ? 0 : cv.__pt;
    const k = drawH / this.outH;
    const w = cv.width * k, h = cv.height * k;
    // 水平按"脚底中点"对齐（不能按画布中线，旋转画布的左右边距不对称，按中线会横跳）；
    // 垂直按胯的高度对齐，这样普通帧和旋转帧切换时人物不会上下窜。
    const footX = (px + this.outW / 2) * k;
    const baseY = (pt + this.outH + this.padY) * k;
    ctx.save();
    if (alpha != null && alpha < 1) ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    if (flip < 0) ctx.scale(-1, 1);
    ctx.drawImage(cv, -footX, -baseY, w, h);
    ctx.restore();
  }
}

function mul(A, B) {
  return [
    A[0] * B[0] + A[2] * B[1],
    A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3],
    A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4],
    A[1] * B[4] + A[3] * B[5] + A[5]
  ];
}

// 从引擎快照推断该播哪套帧
export function animFor(f, char) {
  const st = f.state;
  // 线上快照里 move 是字符串；本地测试夹具偶尔会写成 { name }。
  // 两种都认，否则一律退回 idle，动作看起来就是"根本没出招"。
  const mv = f.move;
  const name = (typeof mv === 'string' ? mv : (mv && mv.name)) || '';
  let key = MOVE_KEY[name];
  if (!key && name) {
    const sp = char.specials || {};
    if (name === sp.sp) key = 'sp';
    else if (name === sp.dp) key = 'dp';
    else if (name === sp.sup) key = 'sup';
  }
  if (st === 'attack' && key) return { anim: key, frame: f.mf || 0 };
  if (st === 'walk') return { anim: 'walk', frame: f.sf || 0 };
  if (st === 'jump') return { anim: 'jump', frame: 0 };
  if (st === 'crouch') return { anim: 'crouch', frame: 0 };
  if (st === 'dodge') return { anim: 'dodge', frame: Math.min(17, f.sf || 0) };
  if (st === 'blockstun') return { anim: 'blockstun', frame: Math.min(9, f.sf || 0) };
  if (st === 'hitstun') return { anim: 'hitstun', frame: Math.min(11, f.sf || 0) };
  if (st === 'knockdown' || st === 'ko') return { anim: 'knockdown', frame: Math.min(47, 12 + (f.sf || 0)) };
  if (st === 'win') return { anim: 'win', frame: f.sf || 0 };
  if (f.guard) return { anim: 'block', frame: 0 };
  return { anim: 'idle', frame: f.sf || 0 };
}

export { ANIMS, MOVE_KEY };
