// 招式帧动画：把 smallfigure.com 的静态立绘变成可动的"帧图"。
// 整张立绘铺一张三角网格，按层级骨骼（胯 → 脊柱 → 头/双臂/双腿，肘膝独立）
// 做线性混合蒙皮变形。因为是一整张连续图像被连续拉扯，不会出现切片动画
// 常见的接缝、断线、丢描边。每帧变形结果烘焙进离屏 canvas，运行时只是 drawImage，
// 成本等于播放一张真正的 sprite sheet。

const MESH_C = 14;   // 横向格数
const MESH_R = 18;   // 纵向格数（再往下减会丢肢体细节，性能靠局部采样和烘焙预算去省）

// ---- 逐帧烘焙预算 ----
// 帧图是懒烘焙的：第一次播某个招式时才现算。一套重拳 28 帧、超必杀 60 帧，
// 如果一次全烘完，慢一点的电脑会当场卡住 0.3~0.5 秒，表现就是"画面卡死不动"。
// 这里给每一渲染帧一个时间+张数预算，没轮到的帧先复用最接近的已烘焙帧，
// 帧号连续差异极小，肉眼完全看不出来，但单帧耗时被彻底钉死。
let bakeFrameStart = nowMs();
let bakeBudgetMs = 6;
let bakeCount = 0;
const BAKE_MAX_PER_FRAME = 6;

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

// 关节位置：以立绘包围盒归一化（0~1，y 向下）
const BASE = {
  hip: [0.500, 0.600], neck: [0.500, 0.240], headTop: [0.500, 0.030],
  shoulderF: [0.635, 0.255], elbowF: [0.665, 0.390], handF: [0.665, 0.545],
  shoulderB: [0.365, 0.255], elbowB: [0.350, 0.385], handB: [0.335, 0.520],
  hipF: [0.565, 0.625], kneeF: [0.590, 0.800], footF: [0.615, 0.985],
  hipB: [0.435, 0.625], kneeB: [0.410, 0.800], footB: [0.385, 0.985]
};

// 每个角色立绘的站姿略有差异，这里只微调影响形变观感的关节
export const CHAR_RIG = {
  longying: {
    shoulderF: [0.655, 0.250], elbowF: [0.700, 0.385], handF: [0.700, 0.520],
    shoulderB: [0.355, 0.250], elbowB: [0.330, 0.380], handB: [0.300, 0.470]
  },
  tiesha: {
    shoulderF: [0.640, 0.265], elbowF: [0.665, 0.395], handF: [0.660, 0.520],
    shoulderB: [0.360, 0.265], elbowB: [0.335, 0.390], handB: [0.330, 0.500]
  },
  baihe: {
    shoulderF: [0.620, 0.250], elbowF: [0.650, 0.385], handF: [0.660, 0.500],
    shoulderB: [0.340, 0.250], elbowB: [0.315, 0.380], handB: [0.300, 0.480]
  },
  zuixian: {
    shoulderF: [0.640, 0.255], elbowF: [0.670, 0.390], handF: [0.680, 0.520],
    shoulderB: [0.340, 0.255], elbowB: [0.318, 0.385], handB: [0.300, 0.490]
  },
  xiewei: {
    shoulderF: [0.620, 0.260], elbowF: [0.650, 0.395], handF: [0.660, 0.530],
    shoulderB: [0.340, 0.260], elbowB: [0.315, 0.390], handB: [0.300, 0.500]
  },
  shiseng: {
    shoulderF: [0.630, 0.260], elbowF: [0.655, 0.395], handF: [0.660, 0.530],
    shoulderB: [0.350, 0.260], elbowB: [0.328, 0.392], handB: [0.320, 0.500]
  }
};

// 骨骼树：parent 为父骨，pivot 为自身旋转轴，seg 为影响范围，sigma 为影响半径
function buildBones(j) {
  return [
    { id: 'root',   parent: -1, pivot: j.hip, seg: [j.hip, j.neck], sigma: 2.0, base: 0.38 },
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
// 每个动作 = 总帧数 + 关键帧。角度单位弧度：角色朝右时，
// 手臂/腿负值 = 向正前方挥出；spine 正值 = 身体前倾；elbow/knee 为相对父骨的弯曲。
const ANIMS = {
  idle: { total: 96, loop: true, keys: [
    [0, {}],
    [48, { spine: 0.016, head: 0.012, armF: 0.020, foreF: 0.03, armB: -0.018, y: -0.004 }],
    [96, {}]
  ] },
  walk: { total: 36, loop: true, keys: [
    [0,  { legF: -0.20, legB: 0.18, kneeF: 0.10, kneeB: 0.06, armF: 0.12, foreF: -0.10, armB: -0.12, foreB: 0.10, spine: 0.04, y: 0.006 }],
    [9,  { legF: 0.02, legB: -0.02, armF: 0, armB: 0, spine: 0.05, y: -0.008 }],
    [18, { legF: 0.20, legB: -0.18, kneeF: 0.06, kneeB: 0.10, armF: -0.12, foreF: 0.10, armB: 0.12, foreB: -0.10, spine: 0.04, y: 0.006 }],
    [27, { legF: 0.02, legB: -0.02, armF: 0, armB: 0, spine: 0.05, y: -0.008 }],
    [36, { legF: -0.20, legB: 0.18, kneeF: 0.10, kneeB: 0.06, armF: 0.12, foreF: -0.10, armB: -0.12, foreB: 0.10, spine: 0.04, y: 0.006 }]
  ] },
  jump: { total: 40, loop: true, keys: [
    [0,  { legF: -0.42, legB: 0.30, kneeF: 0.70, kneeB: 0.30, armF: -0.30, foreF: -0.35, armB: 0.30, spine: 0.10 }],
    [10, { legF: -0.55, legB: 0.45, kneeF: 0.90, kneeB: 0.35, armF: -0.55, foreF: -0.45, armB: 0.45, spine: 0.14 }],
    [26, { legF: -0.35, legB: 0.28, kneeF: 0.60, kneeB: 0.28, armF: -0.35, foreF: -0.30, armB: 0.30, spine: 0.08 }],
    [40, { legF: -0.42, legB: 0.30, kneeF: 0.70, kneeB: 0.30, armF: -0.30, foreF: -0.35, armB: 0.30, spine: 0.10 }]
  ] },
  crouch: { total: 10, loop: true, keys: [
    [0,  { sy: 0.87, y: 0.010, legF: -0.34, legB: 0.32, kneeF: 0.62, kneeB: 0.55, armF: -0.32, foreF: -0.30, armB: -0.22, foreB: -0.25, spine: 0.14 }],
    [10, { sy: 0.87, y: 0.010, legF: -0.34, legB: 0.32, kneeF: 0.62, kneeB: 0.55, armF: -0.32, foreF: -0.30, armB: -0.22, foreB: -0.25, spine: 0.14 }]
  ] },
  block: { total: 10, loop: true, keys: [
    [0,  { armF: -1.05, foreF: -0.55, armB: -0.85, foreB: -0.50, spine: -0.10, head: -0.04, sy: 0.98, x: -0.012 }],
    [10, { armF: -1.05, foreF: -0.55, armB: -0.85, foreB: -0.50, spine: -0.10, head: -0.04, sy: 0.98, x: -0.012 }]
  ] },
  hitstun: { total: 12, keys: [
    [0,  { spine: 0.20, head: 0.28, armF: 0.42, foreF: 0.30, armB: 0.50, foreB: 0.25, x: -0.016, legF: 0.10 }],
    [3,  { spine: -0.15, head: 0.20, armF: 0.20, foreF: 0.15, armB: 0.34, foreB: 0.15, x: -0.030 }],
    [12, { spine: 0.02, head: 0.05, armF: 0.04, armB: 0.06, x: -0.004 }]
  ] },
  blockstun: { total: 10, keys: [
    [0,  { armF: -1.15, foreF: -0.60, armB: -0.95, foreB: -0.55, spine: -0.16, x: -0.020, sy: 0.96 }],
    [10, { armF: -1.02, foreF: -0.52, armB: -0.82, foreB: -0.48, spine: -0.10, x: -0.012 }]
  ] },
  knockdown: { total: 48, keys: [
    [0,  { spine: -0.35, head: 0.30, armF: 0.60, foreF: 0.30, armB: 0.70, foreB: 0.25, rot: -0.25, y: -0.05 }],
    [8,  { spine: -0.30, rot: -1.05, y: -0.02, armF: 0.40, foreF: 0.20, armB: 0.55, foreB: 0.20, kneeF: 0.4, kneeB: 0.3 }],
    [16, { spine: -0.10, rot: -1.52, y: 0.05, armF: 0.20, foreF: 0.10, armB: 0.30, kneeF: 0.6, kneeB: 0.4 }],
    [30, { spine: -0.06, rot: -1.50, y: 0.05, kneeF: 0.5, kneeB: 0.35 }],
    [48, { spine: -0.06, rot: -1.50, y: 0.05, kneeF: 0.5, kneeB: 0.35 }]
  ] },
  win: { total: 60, loop: true, keys: [
    [0,  { armF: -2.10, foreF: -0.25, armB: -1.95, foreB: -0.30, spine: -0.06, y: -0.006 }],
    [28, { armF: -2.25, foreF: -0.20, armB: -2.10, foreB: -0.25, spine: -0.10, y: -0.020 }],
    [60, { armF: -2.10, foreF: -0.25, armB: -1.95, foreB: -0.30, spine: -0.06, y: -0.006 }]
  ] },

  // ---- 拳脚 ----
  lp: { total: 15, keys: [
    [0,  {}],
    [3,  { armF: 0.28, foreF: 0.45, spine: -0.05, armB: 0.10 }],
    [6,  { armF: -0.95, foreF: -0.50, reachForeF: 0.085, spine: 0.10, x: 0.012, armB: 0.22, foreB: 0.10 }],
    [8,  { armF: -1.00, foreF: -0.55, reachForeF: 0.092, spine: 0.11, x: 0.012, armB: 0.22, foreB: 0.10 }],
    [12, { armF: -0.35, foreF: -0.15, spine: 0.02 }],
    [15, {}]
  ] },
  hp: { total: 28, keys: [
    [0,  {}],
    [6,  { armF: 0.48, foreF: 0.55, armB: -0.28, foreB: -0.30, spine: -0.12, sy: 0.97 }],
    [11, { armF: -1.02, foreF: -0.62, reachForeF: 0.105, armB: 0.42, foreB: 0.30, spine: 0.20, x: 0.030, legF: -0.12, kneeF: 0.15 }],
    [14, { armF: -1.06, foreF: -0.66, reachForeF: 0.112, armB: 0.44, foreB: 0.30, spine: 0.21, x: 0.032 }],
    [21, { armF: -0.45, foreF: -0.25, armB: 0.10, spine: 0.05, x: 0.008 }],
    [28, {}]
  ] },
  lk: { total: 18, keys: [
    [0,  {}],
    [4,  { legF: 0.22, kneeF: 0.55, spine: -0.05, sy: 0.99 }],
    [8,  { legF: -0.92, kneeF: -0.10, reachLegF: 0.075, spine: 0.06, armF: 0.20, armB: 0.26 }],
    [11, { legF: -0.96, kneeF: -0.12, reachLegF: 0.082, spine: 0.07, armF: 0.22, armB: 0.28 }],
    [15, { legF: -0.30, kneeF: 0.20, spine: 0.02 }],
    [18, {}]
  ] },
  hk: { total: 32, keys: [
    [0,  {}],
    [8,  { legF: 0.26, kneeF: 0.65, spine: -0.14, sy: 0.98, armF: 0.24 }],
    [13, { legF: -1.24, kneeF: -0.14, reachLegF: 0.095, spine: 0.24, rot: -0.05, armF: 0.52, armB: 0.30 }],
    [17, { legF: -1.28, kneeF: -0.16, reachLegF: 0.100, spine: 0.25, rot: -0.05, armF: 0.52, armB: 0.30 }],
    [25, { legF: -0.38, kneeF: 0.25, spine: 0.05 }],
    [32, {}]
  ] },
  clp: { total: 15, keys: [
    [0,  { sy: 0.88, y: 0.010, spine: 0.12, legF: -0.32, legB: 0.30, kneeF: 0.60, kneeB: 0.55 }],
    [3,  { sy: 0.88, y: 0.010, spine: 0.08, armF: 0.26, foreF: 0.42, legF: -0.32, legB: 0.30, kneeF: 0.60, kneeB: 0.55 }],
    [6,  { sy: 0.88, y: 0.010, spine: 0.22, armF: -0.92, foreF: -0.48, reachForeF: 0.080, x: 0.010, legF: -0.32, legB: 0.30, kneeF: 0.60, kneeB: 0.55 }],
    [9,  { sy: 0.88, y: 0.010, spine: 0.22, armF: -0.96, foreF: -0.52, reachForeF: 0.088, x: 0.010, legF: -0.32, legB: 0.30, kneeF: 0.60, kneeB: 0.55 }],
    [15, { sy: 0.88, y: 0.010, spine: 0.12, legF: -0.32, legB: 0.30, kneeF: 0.60, kneeB: 0.55 }]
  ] },
  chp: { total: 26, keys: [
    [0,  { sy: 0.87, y: 0.012, spine: 0.14, legF: -0.34, legB: 0.32, kneeF: 0.62, kneeB: 0.56 }],
    [6,  { sy: 0.85, y: 0.016, spine: 0.06, armF: 0.50, foreF: 0.52, legF: -0.34, legB: 0.32, kneeF: 0.62, kneeB: 0.56 }],
    [11, { sy: 0.92, y: 0.004, spine: 0.30, armF: -1.04, foreF: -0.60, reachForeF: 0.095, x: 0.026, legF: -0.30, legB: 0.28, kneeF: 0.55, kneeB: 0.50 }],
    [15, { sy: 0.92, y: 0.004, spine: 0.30, armF: -1.08, foreF: -0.64, reachForeF: 0.100, x: 0.026, legF: -0.30, legB: 0.28, kneeF: 0.55, kneeB: 0.50 }],
    [26, { sy: 0.87, y: 0.012, spine: 0.14, legF: -0.34, legB: 0.32, kneeF: 0.62, kneeB: 0.56 }]
  ] },
  clk: { total: 16, keys: [
    [0,  { sy: 0.88, y: 0.010, spine: 0.14, legF: -0.30, kneeF: 0.55 }],
    [4,  { sy: 0.88, y: 0.014, legF: 0.08, kneeF: 0.50 }],
    [8,  { sy: 0.87, y: 0.010, legF: -0.46, kneeF: 0.05, reachLegF: 0.050, spine: 0.20 }],
    [11, { sy: 0.87, y: 0.010, legF: -0.50, kneeF: 0.02, reachLegF: 0.056, spine: 0.20 }],
    [16, { sy: 0.88, y: 0.010, spine: 0.14, legF: -0.30, kneeF: 0.55 }]
  ] },
  chk: { total: 30, keys: [
    [0,  { sy: 0.90, y: 0.008, spine: 0.16, legF: -0.32, kneeF: 0.55 }],
    [8,  { sy: 0.80, y: 0.028, spine: 0.22, legF: 0.12, kneeF: 0.70, armF: 0.30 }],
    [13, { sy: 0.76, y: 0.034, spine: 0.34, legF: -0.72, kneeF: -0.05, reachLegF: 0.110, armF: 0.46, armB: 0.20 }],
    [18, { sy: 0.76, y: 0.034, spine: 0.34, legF: -0.78, kneeF: -0.08, reachLegF: 0.095, armF: 0.46 }],
    [30, { sy: 0.90, y: 0.008, spine: 0.16, legF: -0.32, kneeF: 0.55 }]
  ] },

  // ---- 空中攻击 ----
  jlp: { total: 13, keys: [
    [0,  { legF: -0.46, legB: 0.34, kneeF: 0.75, kneeB: 0.30, spine: 0.10 }],
    [4,  { legF: -0.46, legB: 0.34, kneeF: 0.75, kneeB: 0.30, armF: 0.24, foreF: 0.40, spine: 0.04 }],
    [7,  { legF: -0.46, legB: 0.34, kneeF: 0.75, kneeB: 0.30, armF: -1.08, foreF: -0.58, spine: 0.18 }],
    [13, { legF: -0.46, legB: 0.34, kneeF: 0.75, kneeB: 0.30, armF: -0.40, foreF: -0.20, spine: 0.10 }]
  ] },
  jhp: { total: 20, keys: [
    [0,  { legF: -0.50, legB: 0.38, kneeF: 0.80, kneeB: 0.32, spine: 0.10 }],
    [5,  { legF: -0.50, legB: 0.38, kneeF: 0.80, kneeB: 0.32, armF: 0.50, foreF: 0.50, spine: -0.10 }],
    [9,  { legF: -0.50, legB: 0.38, kneeF: 0.80, kneeB: 0.32, armF: -1.05, foreF: -0.62, reachForeF: 0.100, spine: 0.22 }],
    [20, { legF: -0.50, legB: 0.38, kneeF: 0.80, kneeB: 0.32, armF: -0.40, foreF: -0.20, spine: 0.10 }]
  ] },
  jlk: { total: 14, keys: [
    [0,  { legF: -0.40, legB: 0.34, kneeF: 0.70, kneeB: 0.30, spine: 0.10 }],
    [4,  { legF: 0.12, legB: 0.34, kneeF: 0.75, kneeB: 0.30, spine: 0.06 }],
    [8,  { legF: -0.95, legB: 0.30, kneeF: -0.10, kneeB: 0.30, spine: 0.16 }],
    [14, { legF: -0.40, legB: 0.34, kneeF: 0.70, kneeB: 0.30, spine: 0.10 }]
  ] },
  jhk: { total: 21, keys: [
    [0,  { legF: -0.44, legB: 0.36, kneeF: 0.72, kneeB: 0.30, spine: 0.10 }],
    [6,  { legF: 0.24, legB: 0.40, kneeF: 0.80, kneeB: 0.32, spine: -0.06 }],
    [11, { legF: -1.20, legB: 0.24, kneeF: -0.15, kneeB: 0.34, reachLegF: 0.110, spine: 0.22 }],
    [21, { legF: -0.44, legB: 0.36, kneeF: 0.72, kneeB: 0.30, spine: 0.10 }]
  ] },

  // ---- 必杀 ----
  sp: { total: 42, keys: [
    [0,  {}],
    [10, { armF: 0.62, foreF: 0.55, armB: 0.55, foreB: 0.45, spine: -0.14, sy: 0.97, x: -0.012 }],
    [16, { armF: -1.10, foreF: -0.60, reachForeF: 0.135, armB: -0.90, foreB: -0.50, reachForeB: 0.080, spine: 0.24, x: 0.038, legF: -0.16, kneeF: 0.12 }],
    [24, { armF: -1.14, foreF: -0.64, reachForeF: 0.145, armB: -0.94, foreB: -0.52, reachForeB: 0.085, spine: 0.26, x: 0.042, legF: -0.18, kneeF: 0.12 }],
    [34, { armF: -0.60, foreF: -0.25, armB: -0.40, foreB: -0.20, spine: 0.06 }],
    [42, {}]
  ] },
  dp: { total: 42, keys: [
    [0,  {}],
    [6,  { sy: 0.86, y: 0.026, spine: 0.16, legF: -0.32, legB: 0.30, kneeF: 0.62, kneeB: 0.56 }],
    [12, { sy: 1.04, y: -0.10, spine: -0.14, armF: -1.55, foreF: -0.95, reachForeF: 0.100, armB: 0.30, legF: 0.30, legB: -0.24, kneeF: 0.20, kneeB: 0.50 }],
    [22, { sy: 1.02, y: -0.06, spine: -0.10, armF: -1.65, foreF: -1.05, reachForeF: 0.110, armB: 0.34, legF: 0.20, legB: -0.18, kneeF: 0.25, kneeB: 0.45 }],
    [34, { y: 0.01, sy: 0.96, armF: -0.60, foreF: -0.30, spine: 0.04 }],
    [42, {}]
  ] },
  sup: { total: 60, keys: [
    [0,  {}],
    [10, { armF: 0.85, foreF: 0.60, armB: 0.80, foreB: 0.50, spine: -0.16, sy: 0.95, x: -0.018 }],
    [20, { armF: -1.15, foreF: -0.62, reachForeF: 0.150, armB: -0.98, foreB: -0.52, reachForeB: 0.092, spine: 0.26, x: 0.040, legF: -0.20, head: 0.10 }],
    [34, { armF: -1.20, foreF: -0.66, reachForeF: 0.160, armB: -1.02, foreB: -0.55, reachForeB: 0.098, spine: 0.28, x: 0.046, legF: -0.22, head: 0.12 }],
    [48, { armF: -0.80, foreF: -0.40, armB: -0.65, foreB: -0.30, spine: 0.08 }],
    [60, {}]
  ] },

  // 旋风腿：腿交替抡圆，身体前后倾。
  // 试过两种"真转"的做法都不行：绕胯转 360° 整个人倒栽葱；水平挤压过侧身时
  // 立绘被压成一条竖线，看着像人消失。2D 单张立绘没法真的转身，所以旋转交给
  // 「绕圈残影 + 弧线气流」去表达（见 render.js），本体只负责把腿抡开。
  spin: { total: 40, spin: true, keys: [
    [0,  {}],
    [5,  { sy: 0.87, y: 0.02, legF: -0.28, legB: 0.24, kneeF: 0.55, kneeB: 0.50, armF: 0.30, armB: 0.20, spine: 0.14 }],
    [9,  { rot: -0.30, y: -0.06, legF: -1.30, legB: -0.20, kneeF: 0.12, kneeB: 0.30, armF: 1.00, armB: 1.50, spine: -0.14 }],
    [14, { rot: -0.34, y: -0.09, legF: -1.45, legB: 0.30, kneeF: 0.10, kneeB: 0.60, armF: 1.20, armB: 1.65, spine: -0.18 }],
    [19, { rot: 0.28, y: -0.09, legF: -0.40, legB: -1.35, kneeF: 0.50, kneeB: 0.14, armF: 1.50, armB: 1.10, spine: 0.10 }],
    [24, { rot: 0.32, y: -0.08, legF: -0.20, legB: -1.45, kneeF: 0.60, kneeB: 0.12, armF: 1.60, armB: 1.20, spine: 0.14 }],
    [30, { rot: -0.26, y: -0.05, legF: -1.25, legB: -0.30, kneeF: 0.16, kneeB: 0.35, armF: 1.00, armB: 1.40, spine: -0.10 }],
    [36, { sy: 0.93, y: 0.01, legF: -0.34, legB: 0.26, kneeF: 0.42, armF: 0.22, spine: 0.08 }],
    [40, {}]
  ] },

  // 闪身：压低重心横向滑开，配无敌帧用
  dodge: { total: 18, keys: [
    [0,  {}],
    [3,  { x: -0.045, spine: -0.26, rot: -0.12, armF: 0.38, foreF: 0.22, armB: 0.48, foreB: 0.18, sy: 0.94, legF: 0.18 }],
    [8,  { x: -0.075, spine: -0.32, rot: -0.16, armF: 0.46, foreF: 0.26, armB: 0.58, foreB: 0.22, sy: 0.92, legF: 0.26, kneeF: 0.24 }],
    [13, { x: -0.030, spine: -0.12, rot: -0.06, armF: 0.20, armB: 0.26, sy: 0.97 }],
    [18, {}]
  ] }
};

// 引擎里的招式名 → 帧表 key（必杀的 key 由角色数据提供）
const MOVE_KEY = {
  '轻拳': 'lp', '重拳': 'hp', '轻脚': 'lk', '重脚': 'hk',
  '蹲轻拳': 'clp', '蹲重拳': 'chp', '蹲轻脚': 'clk', '扫堂腿': 'chk',
  '跳轻拳': 'jlp', '跳重拳': 'jhp', '跳轻脚': 'jlk', '跳重脚': 'jhk',
  '旋风腿': 'spin', '闪身': 'dodge'
};

const DEFAULTS = { sx: 1, sy: 1 };

function ease(t) { return t * t * (3 - 2 * t); }

function sampleAnim(anim, frame) {
  const keys = anim.keys;
  const f = anim.loop ? ((frame % anim.total) + anim.total) % anim.total : Math.min(frame, anim.total - 1);
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] <= f) i++;
  const [f0, p0] = keys[i];
  const [f1, p1] = keys[Math.min(i + 1, keys.length - 1)];
  const span = Math.max(1, f1 - f0);
  const t = ease(Math.max(0, Math.min(1, (f - f0) / span)));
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
  hitstun: 2, blockstun: 2, knockdown: 2
};

export class SpriteRig {
  constructor(img, charId, outH) {
    this.img = img;
    this.w = img.naturalWidth || img.width;
    this.h = img.naturalHeight || img.height;
    this.outH = outH || 232;
    this.scale = this.outH / this.h;
    this.outW = Math.round(this.w * this.scale);
    // 出拳/踢腿会把肢体甩到立绘原始边界之外，烘焙画布必须留出安全边距
    this.padX = Math.round(this.outW * 0.62);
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
    this.bones = buildBones(joints);
    this.nb = this.bones.length;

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
            w = Math.exp(-2.6 * Math.pow(d / bn.sigma, 2));
            if (bn.id === 'head' && ny < bn.pivot[1]) w = Math.max(w, 0.85);
          }
          this.weights[i * this.nb + b] = w;
          sum += w;
        }
        const inv = 1 / (sum || 1);
        for (let b = 0; b < this.nb; b++) this.weights[i * this.nb + b] *= inv;
      }
    }

    this.cache = new Map();
    this.cacheOrder = [];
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

    for (let i = 1; i < this.nb; i++) {
      const b = this.bones[i];
      const a = pose[b.id] || 0;
      const pv = [b.pivot[0] * px, b.pivot[1] * py];
      // 自身绕 pivot 旋转：T(p) R T(-p)
      const ca = Math.cos(a), sa = Math.sin(a);
      const self = [ca, sa, -sa, ca, pv[0] - ca * pv[0] + sa * pv[1], pv[1] - sa * pv[0] - ca * pv[1]];
      let m = mul(this.bones[i].parent >= 0 ? mats[this.bones[i].parent] : root, self);
      // 肢体"打出"位移：沿正前方拉伸，格斗游戏里夸张出拳的标准做法
      const reach = pose['reach' + b.id.slice(0, 1).toUpperCase() + b.id.slice(1)];
      if (reach) {
        m = [m[0], m[1], m[2], m[3], m[4] + reach * px, m[5]];
      }
      mats[i] = m;
    }
    return mats;
  }

  deform(pose) {
    const mats = this.boneMatrices(pose);
    const n = this.cols * this.rows;
    const ox = new Float32Array(n), oy = new Float32Array(n);
    const nb = this.nb;
    for (let i = 0; i < n; i++) {
      const vx = this.vx[i], vy = this.vy[i];
      let accX = 0, accY = 0;
      for (let b = 0; b < nb; b++) {
        const w = this.weights[i * nb + b];
        if (w < 0.0015) continue;
        const m = mats[b];
        accX += (m[0] * vx + m[2] * vy + m[4]) * w;
        accY += (m[1] * vx + m[3] * vy + m[5]) * w;
      }
      ox[i] = accX; oy[i] = accY;
    }
    return { ox, oy };
  }

  renderTo(canvas, pose, box) {
    const ctx = canvas.getContext('2d');
    const px = box ? box.px : this.padX;
    const pt = box ? box.pt : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(px, pt);
    ctx.scale(this.scale, this.scale);
    const { ox, oy } = this.deform(pose);
    const cols = this.cols;
    for (let r = 0; r < MESH_R; r++) {
      for (let c = 0; c < MESH_C; c++) {
        const i00 = r * cols + c, i10 = i00 + 1, i01 = i00 + cols, i11 = i01 + 1;
        this.tri(ctx, i00, i10, i11, ox, oy);
        this.tri(ctx, i00, i11, i01, ox, oy);
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  tri(ctx, a, b, c, ox, oy) {
    const img = this.img;
    const sx0 = this.vx[a], sy0 = this.vy[a];
    const sx1 = this.vx[b], sy1 = this.vy[b];
    const sx2 = this.vx[c], sy2 = this.vy[c];
    let dx0 = ox[a], dy0 = oy[a], dx1 = ox[b], dy1 = oy[b], dx2 = ox[c], dy2 = oy[c];
    // 目标三角外扩 0.7px，消除网格接缝
    const mx = (dx0 + dx1 + dx2) / 3, my = (dy0 + dy1 + dy2) / 3;
    const grow = 0.7;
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
    ctx.drawImage(img, ix, iy, iw, ih, ix, iy, iw, ih);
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

    const pose = sampleAnim(animDef, idx);
    // 旋转类动作换用能装下整圈的大画布，其余动作沿用紧凑画布，省内存也省烘焙时间
    const box = animDef.bigBox
      ? { px: this.spinPadX, pt: this.spinPadTop, bot: this.spinPadBot }
      : { px: this.padX, pt: 0, bot: this.padY };
    cv = document.createElement('canvas');
    cv.width = this.outW + box.px * 2;
    cv.height = this.outH + box.pt + box.bot;
    this.renderTo(cv, pose, box);
    // 绘制时需要知道画布里脚底中点在什么位置，挂到画布对象上，draw 直接用
    cv.__px = box.px; cv.__pt = box.pt;
    bakeCount++;
    this.cache.set(k, cv);
    this.cacheOrder.push(k);
    if (this.cacheOrder.length > 128) {
      const old = this.cacheOrder.shift();
      this.cache.delete(old);
    }
    return cv;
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
  const name = f.move || '';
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
