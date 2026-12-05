// 引擎血条头像覆盖层（#hudav，2026-12-05 用户需求「这两个也换成角色悬浮头像一致的头像」）
//
// 做什么：引擎在血条左上（P1）/右上（P2）各画一张 MUGEN 精灵头像（9000,0）。同一个资产包里
//   多个角色共用同一张底包脸（末世包 19 个角色全是同一张），这张头像根本认不出是谁。
//   这里用前端元素精确盖在那两个格子上，换成与头顶悬浮头像**同源**的角色头像
//   （faceSrcFor：故事角色 toonflow 头像 → 没有故事头像时回落 MUGEN 头像）。
//
// 为什么是「盖」而不是改引擎：那两张是引擎在 WebGL 里按 fight.def 画的，前端换不了贴图；
//   而同一个 MUGEN 实体在不同故事里绑定的 toonflow 头像不同（运行时才知道）。
//
// 几何口径（引擎 fightscreen.go setScale + FightScreenFace.draw 逐行换算，别凭直觉改）：
//   · 血条布局空间 = fight.def 的 localcoord 1280×720；[Turns Face] p1.pos = 20,20 /
//     p2.pos = 1260,20，头像精灵 9000,0 —— 兜底层与四资产集共五份 fight.def 这段完全一致。
//   · 9000,0 精灵：全项目 72 个角色都是 25×25、localcoord 320（引擎 portraitscale = 1，
//     char.go:3857；审计脚本 .cache/face-size-audit.mjs）。
//   · 布局坐标 → 游戏坐标：gx = (px + offsetX)·scale，gy = py·scale（scale / offsetX 见
//     lbTransform）。P2 的 facing = -1 → 精灵右边缘对齐 pos，引擎再补 1·scale「幻影像素」。
//   · 4:3 游戏（TF_HEAD 报 gameW/gameH = 320/240）下：P1 头像 = (5,5)~(30,30) 游戏单位，
//     P2 = (290.25,5)~(315.25,30)。引擎的边框精灵（50,0 / 51,0）比头像四周各大 1.2~1.6。
//     实测截图与公式吻合（.cache/shots-turns/turns-r2-p1face.png / -p1gap.png）。
//
// 盖板范围 = 头像格四周外扩：靠画布外侧 2.2、上方 2.2、下方 1.4、靠血条一侧 1.8（游戏单位）。
//   · 再大会压到东西：头像框右侧紧贴血条左端（0 间隙），下方 0.9 处是引擎画的实体名文字；
//   · 再小会漏边：引擎边框精灵最远伸到头像外 1.6，漏出来就是几个深色方角。
import { onTfSignal } from './useCombatBridge.js';
import { faceSrcFor, headScale, headGame } from './battleExtras.js';
import { resolveImgSrc } from './useImgSrc.js';

// fight.def 的血条布局空间与头像格
const LB_W = 1280, LB_H = 720;
const FACE_POS = { 1: { x: 20, y: 20, facing: 1 }, 2: { x: 1260, y: 20, facing: -1 } };
const FACE_SPR = 25;
const PAD_OUTER = 2.2, PAD_TOP = 2.2, PAD_BOTTOM = 1.4, PAD_INNER = 1.8;
const PIC_GAP = 0.9;   // 圆形头像与盖板之间的留边

let glyphOf = () => '';

/** 布局坐标 → 游戏坐标的换算系数（逐行对应引擎 FightScreen.setScale） */
function lbTransform(gw, gh) {
  // getViewport(1280, 720, gameW, gameH)：游戏画面比 16:9 窄 → 取居中的一段；否则取整宽
  const from = LB_W * gh, to = LB_H * gw;
  const vw = from > to ? LB_H * gw / gh : LB_W;
  const calcScale = vw / LB_W;
  // 4:3 视口的宽恒为 720·4/3 = 960
  return {
    scale: (320 / 960) * calcScale,
    offsetX: ((960 - LB_W * calcScale) / 2) / calcScale,
    portraitScale: (LB_W / 960) * calcScale,
  };
}

/** 某一侧盖板在游戏坐标里的矩形（左上角 + 宽高，游戏单位） */
function plateRect(side, gw, gh) {
  const t = lbTransform(gw, gh);
  const f = FACE_POS[side];
  const s = FACE_SPR * t.portraitScale;
  const ax = (f.x + t.offsetX) * t.scale + (f.facing < 0 ? t.scale : 0);
  const x0 = f.facing < 0 ? ax - s : ax;
  const y0 = f.y * t.scale;
  const h = s + PAD_TOP + PAD_BOTTOM;
  return f.facing < 0
    ? { x: x0 - PAD_INNER, y: y0 - PAD_TOP, w: s + PAD_INNER + PAD_OUTER, h }
    : { x: x0 - PAD_OUTER, y: y0 - PAD_TOP, w: s + PAD_OUTER + PAD_INNER, h };
}

/** 布局输入的指纹：画布像素尺寸 + 游戏坐标尺寸 + 画布 CSS 矩形 */
function layoutKey() {
  const cv = document.getElementById('ikemen-canvas');
  const g = headGame();
  if (!cv) return '';
  const r = cv.getBoundingClientRect();
  return [cv.width, cv.height, g.gw, g.gh, r.left, r.top, r.width, r.height].join(',');
}

/** 把盖板摆到画布 contain-fit 内容区上，并定圆形头像的尺寸 */
function place(node, r, sc) {
  node.style.left = (sc.ox + r.x * sc.sx) + 'px';
  node.style.top = (sc.oy + r.y * sc.sy) + 'px';
  node.style.width = (r.w * sc.sx) + 'px';
  node.style.height = (r.h * sc.sy) + 'px';
  const pic = node.querySelector('.pic');
  if (!pic) return;
  const k = Math.min(sc.sx, sc.sy);
  const d = Math.max(8, Math.min(r.w * sc.sx, r.h * sc.sy) - PIC_GAP * 2 * k);
  pic.style.width = pic.style.height = d + 'px';
  // 圈宽固定 3px、兜底首字随尺寸走（口径同头顶悬浮头像：38~46px 一律 3px 边）
  pic.style.borderWidth = '3px';
  pic.style.fontSize = Math.max(11, Math.round(d * 0.37)) + 'px';
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/** 渲染一侧（图片源 = faceSrcFor(side)，与头顶悬浮头像完全同一条链） */
function renderSide(el, side) {
  const old = el.querySelector('.hva[data-side="' + side + '"]');
  if (old) old.remove();
  const node = document.createElement('div');
  node.className = 'hva';
  node.dataset.side = String(side);
  // 首字垫在图下面：图挂了（onerror 摘掉 img）就露出首字，永不破图（同头像条口径）
  node.innerHTML = '<div class="pic"><i>' + esc(glyphOf(side)).slice(0, 1) + '</i><img alt="" onerror="this.remove()"></div>';
  const g = headGame();
  place(node, plateRect(side, g.gw, g.gh), headScale());
  el.appendChild(node);
  const src = faceSrcFor(side);
  if (!src) return;
  const img = node.querySelector('img');
  // 原生 APK：<img src="/api/..."> 不过 fetch 劫持 → 必须先解析成 blob URL（同悬浮头像）
  resolveImgSrc(src).then((s) => {
    // 期间这一侧被重渲染（换人）→ 旧节点已摘掉，别把旧图写回去
    if (!s || !img.isConnected) return;
    // 只有 MUGEN 精灵头像（25×25 放大）要像素化；toonflow 头像是 192px 缩小，像素化会出锯齿
    if (src.indexOf('/api/portrait/') !== -1) img.classList.add('mug');
    img.src = s;
  });
}

/** 两侧都渲染（开局 / 同页重开：跟头像条 renderFacebar 一起走） */
export function renderHudAvatars() {
  const el = document.getElementById('hudav');
  if (!el) return;
  renderSide(el, 1);
  renderSide(el, 2);
  el.classList.add('on');
}

/** 只重渲染一侧（回合制换人：跟头像条 renderFacebarSide 一起走） */
export function renderHudAvatarSide(side) {
  const el = document.getElementById('hudav');
  if (!el) return;
  renderSide(el, side === 1 ? 1 : 2);
  el.classList.add('on');
}

/** 只重排不动内容：画布尺寸变了（窗口缩放 / 横竖屏）或首包 TF_HEAD 带来真实游戏尺寸 */
export function layoutHudAvatars() {
  const el = document.getElementById('hudav');
  if (!el || !el.classList.contains('on')) return;
  const sc = headScale();
  const g = headGame();
  for (const node of el.querySelectorAll('.hva')) {
    place(node, plateRect(Number(node.dataset.side) || 1, g.gw, g.gh), sc);
  }
}

/**
 * 装配（App 挂载后调一次）。
 * @param {object} o  glyphOf(side) → 该侧显示名（图片挂了时露出首字；取头像条 faceInfo 口径）
 */
export function installHudAvatar(o = {}) {
  if (typeof o.glyphOf === 'function') glyphOf = o.glyphOf;
  // 重排时机 = 「布局输入」变了：画布的像素尺寸（引擎 newWindow 时才按分辨率设置写入，晚于开局
  // 首次渲染）/ CSS 位置尺寸（窗口缩放、横竖屏）/ 游戏坐标尺寸（TF_HEAD 首包带来真值）。
  // 画布的像素尺寸变化不触发 resize 事件，所以不能只挂 resize。
  let lastKey = '';
  const sync = () => {
    const k = layoutKey();
    if (k === lastKey) return;
    lastKey = k;
    layoutHudAvatars();
  };
  // 每包 TF_HEAD 只做一次字符串比较。本处理器注册在悬浮头像之前，读到的游戏尺寸是上一包的 ——
  // 游戏尺寸真变了会晚一包（4 帧）才重排，无感；画布尺寸/位置的变化则是当场生效。
  onTfSignal('head', sync);
  window.addEventListener('resize', sync);
  // 探针观测点：每侧的图片源、盖板矩形（CSS px）、图片是否真的解出来了
  window.__tfHudAv = () => {
    const el = document.getElementById('hudav');
    const out = { on: !!(el && el.classList.contains('on')), sides: {} };
    if (!el) return out;
    for (const side of [1, 2]) {
      const node = el.querySelector('.hva[data-side="' + side + '"]');
      const img = node && node.querySelector('img');
      const r = node ? node.getBoundingClientRect() : null;
      out.sides[side] = {
        src: faceSrcFor(side),
        img: img ? img.src : '',
        loaded: !!(img && img.complete && img.naturalWidth > 0),
        rect: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null,
      };
    }
    return out;
  };
}
