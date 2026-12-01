// 技能浮字 + 属性特效引擎（旧 index.html l.4992-5455 完整平移，2026-12-01 替换简化版）
//   ATTR_FX       12 属性 → 主色
//   attrColor     属性色（技能按键文字着色）
//   skillFxAnchor 爆发锚点（优先 P1 头顶悬浮头像）
//   skillPop      技能名艺术字浮字
//   skillFx       属性粒子爆发（完整引擎：skfxDraw 15 种粒子 + SKFX_EMIT 10 属性形态）
//   SPELL_ICON / spellImg  属性球体法阵图标（images/spells/<系>/<招式>.png）
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 属性特效表（旧 l.4992）：fx → 主色 */
export const ATTR_FX = {
  normal: { c: '#ffffff' },
  fire: { c: '#ff6020' },
  water: { c: '#4fb8ff' },
  thunder: { c: '#f8ff66' },
  wind: { c: '#a0ffdd' },
  earth: { c: '#c28c50' },
  metal: { c: '#ffdd77' },
  wood: { c: '#58dd66' },
  light: { c: '#ffd76e' },
  dark: { c: '#b06ae0' },
  poison: { c: '#88dd33' },
  bleed: { c: '#dd2233' },
};

/** 属性色（旧 l.5006） */
export function attrColor(fx) { return (ATTR_FX[fx] || {}).c || '#ffc233'; }

/** 爆发锚点（旧 l.5009）：优先 P1 头顶悬浮头像，否则画布左上区（P1 常驻侧） */
export function skillFxAnchor() {
  const ha = document.querySelector('#headav.on .ha');
  if (ha) { const r = ha.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  const cv = document.getElementById('ikemen-canvas');
  const r = cv ? cv.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
  return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.45 };
}

// ---------------- Canvas 属性粒子引擎（完整平移，旧 l.5018-5455） ----------------
const SKFX = { cv: null, ctx: null, parts: [], raf: 0, timer: 0, last: 0, lastFrameAt: 0 };
export function skfxCtx() {
  if (!SKFX.cv) {
    SKFX.cv = document.createElement('canvas');
    SKFX.cv.id = 'skfx';
    document.body.appendChild(SKFX.cv);
    SKFX.ctx = SKFX.cv.getContext('2d');
    window.__skfxCv = SKFX.cv;   // launchOrb 读画布宽度（出边缘判定）
  }
  // 只有尺寸真的变了才重设 width/height（赋值会清空画布，战斗中反复清空会闪断帧）
  const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
  if (SKFX.cv.width !== w || SKFX.cv.height !== h) {
    SKFX.cv.width = w;
    SKFX.cv.height = h;
  }
  SKFX.cv.classList.add('on');
  return SKFX.ctx;
}
// 特效循环：不用 requestAnimationFrame（窗口被遮挡/WebView 节流时 rAF 会停摆，
// 画布会停在最后一帧=用户看到的「特效残留」，后续粒子也不再更新=「只有飘字」）。
// 改用 setInterval 驱动，dt 由 performance.now() 算，低帧率也能按钟表时长播完。
export function skfxEnsure() {
  if (!SKFX.cv) skfxCtx();
  if (SKFX.timer) return;
  SKFX.last = performance.now();
  SKFX.timer = setInterval(skfxStep, 16);
}
function skfxStop() {
  if (SKFX.timer) { clearInterval(SKFX.timer); SKFX.timer = 0; }
  SKFX.raf = 0;
  if (SKFX.cv) {
    SKFX.cv.classList.remove('on');
    try { SKFX.ctx.clearRect(0, 0, SKFX.cv.width, SKFX.cv.height); } catch (e) { /* 忽略 */ }
  }
}
function skfxStep() {
  SKFX.steps = (SKFX.steps || 0) + 1;
  // 窗口被遮挡或 WebView 被节流时，rAF 会停摆 → 画布停在最后一帧。
  // 这里只依赖 setInterval + performance.now()，粒子永远按墙钟衰减到 0。
  try { skfxDraw(performance.now()); }
  catch (e) { window.__skfxErr = String(e && e.stack || e); console.warn('skfx draw error', e); }
  if (!SKFX.parts.length) skfxStop();
}
function skfxDraw(ts) {
  const ctx = SKFX.ctx;
  if (!ctx || !SKFX.cv) return;
  SKFX.lastFrameAt = performance.now();
  // dt 钳 0.25：低帧率设备上特效仍按钟表时长播完
  const dt = Math.min(0.25, (ts - (SKFX.last || ts)) / 1000);
  SKFX.last = ts;
  ctx.clearRect(0, 0, SKFX.cv.width, SKFX.cv.height);
  ctx.globalCompositeOperation = 'lighter';
  for (const p of SKFX.parts) {
    p.life -= dt;
    if (p.update) { try { p.update(p, dt); } catch (e) { p.life = 0; window.__skfxErr = window.__skfxErr || ('update:' + String(e && e.stack || e).slice(0, 300)); } }
    const a = Math.max(0, Math.min(1, p.life / p.max)) * (p.a || 1);
    if (a <= 0) continue;
    if (typeof p.r === 'number' && p.r < 0) p.r = 0;   // 负半径会让 arc/ellipse 抛异常
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.strokeStyle = p.color;
    try {
      if (p.kind === 'spark') {
        ctx.lineWidth = p.w || 2;
        ctx.beginPath(); ctx.moveTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(p.x, p.y, (p.r || 2) * a, 0, 7); ctx.fill();
      } else if (p.kind === 'glow') {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, p.color); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
      } else if (p.kind === 'arc') {
        // 弧线光带：沿历史轨迹画渐细线（金色螺旋/斩波感）
        p.hist.push(p.x, p.y);
        if (p.hist.length > 16) p.hist.splice(0, 2);
        ctx.lineWidth = (p.w || 3) * a;
        ctx.beginPath();
        for (let i = 0; i < p.hist.length; i += 2) i ? ctx.lineTo(p.hist[i], p.hist[i + 1]) : ctx.moveTo(p.hist[i], p.hist[i + 1]);
        ctx.stroke();
      } else if (p.kind === 'streak') {
        ctx.lineWidth = p.w || 2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.055, p.y - p.vy * 0.055); ctx.stroke();
      } else if (p.kind === 'ring' || p.kind === 'ringE') {
        const k = Math.max(0, Math.min(1, 1 - p.life / p.max));
        ctx.lineWidth = (p.w || 3) * a;
        ctx.beginPath();
        const rx = Math.max(0.1, p.r * (0.2 + k * 1.5)), ry = Math.max(0.1, p.r * (p.e || 1) * (0.2 + k * 1.5));
        ctx.ellipse(p.x, p.y, rx, ry, 0, 0, 7);
        ctx.stroke();
      } else if (p.kind === 'bolt') {
        ctx.lineWidth = p.w || 2.5;
        ctx.beginPath();
        let bx = p.x, by = p.y;
        ctx.moveTo(bx, by);
        for (let i = 0; i < p.segs; i++) { bx += p.dx[i]; by += p.dy[i]; ctx.lineTo(bx, by); }
        ctx.stroke();
      } else if (p.kind === 'crystal' || p.kind === 'shard') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        const s = (p.r || 4) * a;
        ctx.beginPath();
        ctx.moveTo(s, 0); ctx.lineTo(0, s * 0.45); ctx.lineTo(-s * 0.7, 0); ctx.lineTo(0, -s * 0.45);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      } else if (p.kind === 'flame') {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * a);
        g.addColorStop(0, p.c2 || '#fff2a8'); g.addColorStop(0.55, p.color); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * a, 0, 7); ctx.fill();
      } else if (p.kind === 'flash') {
        // 全屏属性色闪光（快速淡出，冲击感）
        ctx.globalAlpha = a * (p.a || 0.3);
        ctx.fillStyle = p.color;
        ctx.fillRect(0, 0, SKFX.cv.width, SKFX.cv.height);
        ctx.globalAlpha = a;
      } else if (p.kind === 'beam') {
        // 主光柱：横向渐变光带，先粗后细
        const k = 1 - p.life / p.max;
        const h = (p.h || 30) * (1 - k * 0.55);
        const g = ctx.createLinearGradient(p.x, 0, p.x2, 0);
        g.addColorStop(0, p.color); g.addColorStop(0.72, p.c2 || p.color); g.addColorStop(1, 'rgba(255,255,255,.95)');
        ctx.globalAlpha = a * 0.85;
        ctx.fillStyle = g;
        ctx.fillRect(p.x, p.y - h / 2, p.x2 - p.x, h);
        ctx.globalAlpha = a;
      } else if (p.kind === 'mist') {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, p.color); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.globalAlpha = a * 0.35;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
        ctx.globalAlpha = a;
      } else if (p.kind === 'drop') {
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 2.4, 5.5, 0, 0, 7); ctx.fill();
      } else if (p.kind === 'rangeC' || p.kind === 'rangeW' || p.kind === 'shield') {
        // 地面范围指示（field-survival 的 RangeIndicator 手法）
        const lr = Math.max(0, Math.min(1, p.life / p.max));
        const a2 = 0.30 + 0.70 * lr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(1, p.sq || 0.35);
        ctx.beginPath();
        if (p.kind === 'rangeW') {
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, Math.max(0.1, p.r), p.a0, p.a1);
          ctx.closePath();
        } else {
          ctx.arc(0, 0, Math.max(0.1, p.r), 0, 7);
        }
        ctx.fillStyle = p.fill || 'rgba(255,143,200,0.14)';
        ctx.globalAlpha = a2 * 0.5;
        ctx.fill();
        ctx.strokeStyle = p.stroke || 'rgba(255,143,200,0.38)';
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = a2;
        ctx.stroke();
        ctx.restore();
        ctx.globalAlpha = 1;
      } else if (p.kind === 'dmg') {
        // 伤害数字（上飘渐隐，属性色 + 深色描边）
        p.y += (p.vy || -52) * dt;
        ctx.font = '900 26px "Segoe UI",sans-serif';
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(8,10,14,.62)';
        ctx.strokeText(p.txt, p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.txt, p.x, p.y);
        ctx.textAlign = 'left';
      } else if (p.kind === 'orb') {
        // 属性球体（v3 远程）：核心亮白 + 属性晕 + 边缘环
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, Math.max(0.1, p.r));
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, p.color); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.1, p.r), 0, 7); ctx.fill();
        ctx.globalAlpha = a * 0.9;
        ctx.strokeStyle = p.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.1, p.r * 0.72), 0, 7); ctx.stroke();
        ctx.globalAlpha = a;
      } else if (p.kind === 'orb2') {
        // 属性球体 v2：外晕 + 旋转双环 + 大核心 + spell 法阵图标
        const rr = Math.max(0.1, p.r);
        const gw = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr * 2.1);
        gw.addColorStop(0, p.color); gw.addColorStop(0.4, p.color); gw.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = a * 0.55;
        ctx.fillStyle = gw;
        ctx.beginPath(); ctx.arc(p.x, p.y, rr * 2.1, 0, 7); ctx.fill();
        ctx.globalAlpha = a * 0.85;
        ctx.strokeStyle = p.color; ctx.lineWidth = 2.5;
        const ph = p.phase || 0;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, rr * (1.16 + 0.12 * Math.sin(ph)), rr * 0.88, ph * 1.7, 0, 7); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(p.x, p.y, rr * 0.88, rr * (1.16 + 0.12 * Math.cos(ph * 0.9)), -ph * 1.3, 0, 7); ctx.stroke();
        const g2 = ctx.createRadialGradient(p.x - rr * 0.25, p.y - rr * 0.3, 1, p.x, p.y, rr);
        g2.addColorStop(0, '#ffffff'); g2.addColorStop(0.55, p.color); g2.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = a;
        ctx.fillStyle = g2;
        ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, 7); ctx.fill();
        // 图标在【绘制时】解析（不是创建时）：Image 是异步解码的，
        // 创建那一刻多半还没 complete → 首帧拿不到图，整颗球就永远没有图标。
        // 每帧重查一次，图标一解码好就立刻出现在球上。
        const im = p.iconImg || (p.iconFx ? spellImg(p.iconFx) : null);
        if (im) {
          p.iconImg = im;
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = Math.min(1, a * 1.5);
          const s = rr * 1.6;
          try { ctx.drawImage(im, p.x - s / 2, p.y - s / 2, s, s); } catch (e) { /* 图标没就绪就只画球 */ }
          ctx.globalCompositeOperation = 'lighter';
        }
        ctx.globalAlpha = a;
      }
      if (p.kind !== 'mist') ctx.globalAlpha = 1;
    } catch (e) { /* 单个粒子画崩不能拖垮整帧 */ }
  }
  SKFX.parts = SKFX.parts.filter((p) => p.life > 0);
}
export const P = (o) => SKFX.parts.push(o);
// 调试钩子：供探针观察粒子数/循环状态（只读）
window.__skfx = () => ({ n: SKFX.parts.length, timer: !!SKFX.timer, on: !!(SKFX.cv && SKFX.cv.classList.contains('on')), last: SKFX.last, lfa: Math.round(SKFX.lastFrameAt || 0), steps: SKFX.steps || 0, hidden: document.hidden, lives: SKFX.parts.slice(0, 6).map(p => +(p.life || 0).toFixed(2)) });
const rnd = (a, b) => a + Math.random() * (b - a);
// 屏幕震动（#stage 抖一下，幅度按属性定）
function skShake(power) {
  const st = document.getElementById('stage');
  if (!st) return;
  st.classList.remove('skshake');
  void st.offsetWidth;
  st.style.setProperty('--skmag', power + 'px');
  st.classList.add('skshake');
  clearTimeout(skShake._t);
  skShake._t = setTimeout(() => st.classList.remove('skshake'), 450);
}
// 放射火花爆（n 个，速度 v0~v1）
export function skBurst(x, y, color, n, v0, v1, grav) {
  for (let i = 0; i < n; i++) {
    const an = Math.random() * Math.PI * 2, v = rnd(v0, v1);
    P({ kind: 'spark', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v,
      update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; if (grav) p.vy += grav * dt; else { p.vx *= (1 - 1.6 * dt); p.vy *= (1 - 1.6 * dt); } },
      color, r: rnd(2.5, 5), life: rnd(0.35, 0.7), max: 0.7 });
  }
}
// 多层冲击波（3 环快速扩散）
function skWaves(x, y, color, e) {
  for (let i = 0; i < 3; i++) {
    P({ kind: e ? 'ringE' : 'ring', x, y, r: 26 + i * 22, w: 5.5 - i, e: e ? 0.34 : 0,
      color, life: 0.5 + i * 0.08, max: 0.58 });
  }
}
// ---- 属性球体法阵图标（旧 l.5621-5646）：images/spells/<系>/<招式>.png（26x26） ----
export const SPELL_ICON = {
  normal: 'images/spells/enchantment/sure_blade.png',
  fire: 'images/spells/fire/fireball.png',
  water: 'images/spells/ice/freeze.png',
  thunder: 'images/spells/air/lightning_bolt.png',
  wind: 'images/spells/air/tornado.png',
  earth: 'images/spells/earth/iron_shot.png',
  metal: 'images/spells/earth/iron_shot.png',
  wood: 'images/spells/poison/poison_arrow.png',
  light: 'images/spells/restoration/minor_heal.png',
  dark: 'images/spells/necromancy/agony.png',
  poison: 'images/spells/poison/alistairs_intoxication.png',
  bleed: 'images/spells/necromancy/bolt_of_draining.png',
};
const spellImgCache = {};
// 预热：把 12 条图标路径的 Image 对象先建出来（避免第一次出招时还没解码完）
export function preloadSpellImgs() {
  for (const fx of Object.keys(SPELL_ICON)) {
    const path = SPELL_ICON[fx];
    if (spellImgCache[path] !== undefined) continue;
    try {
      const im = new Image();
      im.src = '/ikemen-fs/file/' + path;
      spellImgCache[path] = im;
    } catch (e) { spellImgCache[path] = null; }
  }
}
export function spellImg(fx) {
  const path = SPELL_ICON[fx];
  if (!path) return null;
  let im = spellImgCache[path];
  if (im === undefined) {
    try {
      im = new Image();
      im.src = '/ikemen-fs/file/' + path;
      spellImgCache[path] = im;
    } catch (e) { spellImgCache[path] = null; im = null; }
  }
  return (im && im.complete && im.naturalWidth) ? im : null;
}
// 属性发射器（旧 l.5267-5414 原样平移，10 属性形态）
const SKFX_EMIT = {
  light(x, y, C) {
    skShake(7);
    P({ kind: 'flash', color: 'rgba(255,236,190,.9)', life: 0.22, max: 0.22, a: 0.32 });
    P({ kind: 'glow', x, y, r: 110, color: 'rgba(255,214,110,.9)', life: 0.45, max: 0.45 });
    P({ kind: 'beam', x: x + 20, y: y - 6, x2: x + Math.max(260, innerWidth * 0.42), h: 36, color: C, c2: 'rgba(255,170,40,.75)', life: 0.3, max: 0.3 });
    for (let i = 0; i < 42; i++) {
      const dir = i % 2 ? 1 : -1;
      P({ kind: 'arc', x, y, hist: [], w: rnd(3, 6),
        vx: rnd(340, 760), vy: rnd(-200, 200) * dir,
        update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 150 * dt; p.vx *= (1 - 0.55 * dt); },
        color: Math.random() < 0.35 ? '#fff6d8' : C, life: rnd(0.6, 1.0), max: 1.0 });
    }
    for (let i = 0; i < 16; i++) P({ kind: 'streak', x: x + rnd(-20, 40), y: y + rnd(-60, 60), vx: rnd(900, 1600), vy: 0, color: C, w: rnd(2, 3.5), life: rnd(0.3, 0.5), max: 0.5 });
    const bx = x + Math.max(240, innerWidth * 0.36);
    P({ kind: 'glow', x: bx, y, r: 90, color: 'rgba(255,244,200,.95)', life: 0.4, max: 0.4 });
    skBurst(bx, y, C, 22, 180, 520);
    skWaves(bx, y, C);
    skBurst(x + 90, y, '#ffe9b0', 8, 120, 300);
  },
  water(x, y, C) {
    skShake(5);
    const gy = y + 84;
    P({ kind: 'flash', color: 'rgba(200,238,255,.85)', life: 0.2, max: 0.2, a: 0.2 });
    for (let i = 0; i < 4; i++) P({ kind: 'ringE', x, y: gy, r: 40 + i * 32, e: 0.32, w: 3, color: i ? C : 'rgba(235,250,255,.95)', life: 1.0, max: 1.0 });
    P({ kind: 'glow', x, y: gy, r: 90, color: 'rgba(190,236,255,.55)', life: 0.6, max: 0.6 });
    const bx = x + rnd(230, 290);
    P({ kind: 'glow', x: bx, y: y - 20, r: 100, color: 'rgba(245,253,255,.95)', life: 0.45, max: 0.45 });
    skWaves(bx, y - 20, C);
    for (let i = 0; i < 32; i++) { const an = Math.random() * Math.PI * 2, v = rnd(180, 560); P({ kind: 'crystal', x: bx, y: y - 20, rot: Math.random() * 6, vx: Math.cos(an) * v, vy: Math.sin(an) * v, update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; p.rot += 4 * dt; }, color: Math.random() < 0.5 ? '#eaf7ff' : C, r: rnd(4, 10), life: rnd(0.55, 0.95), max: 0.95 }); }
    for (let i = 0; i < 9; i++) P({ kind: 'mist', x: bx + rnd(-70, 70), y: y - 20 + rnd(-40, 50), r: rnd(34, 62), color: 'rgba(200,236,255,.85)', life: rnd(0.6, 1.0), max: 1.0 });
    skBurst(x + 100, y, '#cfeaff', 8, 110, 280);
  },
  fire(x, y, C) {
    skShake(8);
    const gy = y + 84;
    P({ kind: 'flash', color: 'rgba(255,150,50,.9)', life: 0.24, max: 0.24, a: 0.3 });
    for (let i = 0; i < 34; i++) P({ kind: 'flame', x: x + rnd(-70, 180), y: gy, r: rnd(13, 30), vx: rnd(-20, 90), vy: rnd(-190, -70), update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 60 * dt; }, color: Math.random() < 0.5 ? C : '#ff7a1e', c2: '#fff2a8', life: rnd(0.5, 0.85), max: 0.85 });
    for (let i = 0; i < 28; i++) {
      const ph = Math.random() * Math.PI * 2;
      P({ kind: 'arc', x, y: y - 10, hist: [], w: rnd(3, 6), vx: rnd(300, 640), vy: 0,
        update(p, dt) { p.t = (p.t || 0) + dt; p.x += p.vx * dt; p.y += Math.sin(p.t * 9 + ph) * 30 * dt + 24 * dt; },
        color: Math.random() < 0.45 ? '#fff2a8' : C, life: rnd(0.6, 1.0), max: 1.0 });
    }
    const bx = x + rnd(220, 280);
    P({ kind: 'glow', x: bx, y, r: 110, color: 'rgba(255,160,55,.95)', life: 0.45, max: 0.45 });
    skWaves(bx, y, C);
    skBurst(bx, y, '#ffb347', 26, 150, 480, 140);
    skBurst(x + 110, y, '#ffd27a', 10, 120, 320);
  },
  thunder(x, y, C) {
    skShake(10);
    P({ kind: 'flash', color: 'rgba(235,246,255,.95)', life: 0.18, max: 0.18, a: 0.5 });
    P({ kind: 'flash', color: 'rgba(160,210,255,.9)', life: 0.3, max: 0.3, a: 0.25 });
    for (let i = 0; i < 3; i++) {
      const tx = x + rnd(-110, 110), segs = 8, dx = [], dy = [];
      for (let k = 0; k < segs; k++) { dx.push(rnd(-30, 30)); dy.push((y + 70) / segs + rnd(-8, 8)); }
      P({ kind: 'bolt', x: tx, y: -30, segs, dx, dy, color: '#eaf4ff', w: 5.5, life: rnd(0.26, 0.45), max: 0.45, a: 0.98 });
    }
    for (let i = 0; i < 16; i++) {
      const an = Math.random() * Math.PI * 2, len = rnd(80, 200), segs = 5, dx = [], dy = [];
      for (let k = 0; k < segs; k++) { dx.push(Math.cos(an) * (len / segs) + rnd(-10, 10)); dy.push(Math.sin(an) * (len / segs) * 0.4 + rnd(-8, 8)); }
      P({ kind: 'bolt', x, y: y + 84, segs, dx, dy, color: Math.random() < 0.5 ? C : '#eaf4ff', w: 2.5, life: rnd(0.25, 0.5), max: 0.5 });
    }
    P({ kind: 'glow', x, y: y + 20, r: 100, color: 'rgba(160,210,255,.9)', life: 0.4, max: 0.4 });
    skBurst(x, y + 20, '#f8ff66', 20, 200, 560);
    skWaves(x, y + 20, '#cfe4ff');
  },
  dark(x, y, C) {
    skShake(9);
    P({ kind: 'flash', color: 'rgba(150,70,200,.9)', life: 0.26, max: 0.26, a: 0.34 });
    const bx = x + rnd(200, 260), by = y - 10;
    for (let i = 0; i < 40; i++) {
      const an = Math.random() * Math.PI * 2, r0 = rnd(90, 220);
      P({ kind: 'arc', x: bx + Math.cos(an) * r0, y: by + Math.sin(an) * r0 * 0.7, hist: [], w: rnd(2.5, 5.5),
        update(p, dt) { p.t = (p.t || 0) + dt * 5.5; const rr = Math.max(6, r0 - (p.t) * 110); p.x = bx + Math.cos(p.t + an) * rr; p.y = by + Math.sin(p.t + an) * rr * 0.7; },
        color: Math.random() < 0.3 ? '#e0b0ff' : C, life: rnd(0.65, 1.05), max: 1.05 });
    }
    P({ kind: 'glow', x: bx, y: by, r: 110, color: 'rgba(225,160,255,.9)', life: 0.5, max: 0.5 });
    for (let i = 0; i < 8; i++) {
      const an = Math.random() * Math.PI * 2, len = rnd(90, 200), segs = 6, dx = [], dy = [];
      for (let k = 0; k < segs; k++) { dx.push(Math.cos(an) * (len / segs) + rnd(-14, 14)); dy.push(Math.sin(an) * (len / segs) + rnd(-14, 14)); }
      P({ kind: 'bolt', x: bx, y: by, segs, dx, dy, color: '#ff4038', w: 2.5, life: rnd(0.25, 0.5), max: 0.5 });
    }
    skWaves(bx, by, C);
    for (let i = 0; i < 8; i++) P({ kind: 'mist', x: bx + rnd(-80, 80), y: by + rnd(-50, 50), r: rnd(36, 66), color: 'rgba(120,40,180,.8)', life: rnd(0.6, 1.0), max: 1.0 });
    skBurst(bx, by, '#d08aff', 12, 120, 340);
  },
  metal(x, y, C) {
    skShake(6);
    P({ kind: 'flash', color: 'rgba(255,240,200,.85)', life: 0.2, max: 0.2, a: 0.22 });
    for (let s = 0; s < 2; s++) {
      for (let i = 0; i < 14; i++) {
        P({ kind: 'arc', x, y: y - 10, hist: [], w: rnd(3, 5.5),
          vx: rnd(420, 820), vy: rnd(-110, 110) * (s ? 1 : -1),
          update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt * 2.2; p.vx *= (1 - 0.75 * dt); },
          color: Math.random() < 0.3 ? '#fffbe8' : C, life: rnd(0.4, 0.7), max: 0.7 });
      }
    }
    const bx = x + rnd(180, 240);
    P({ kind: 'glow', x: bx, y, r: 80, color: 'rgba(255,225,140,.9)', life: 0.4, max: 0.4 });
    skBurst(bx, y, C, 24, 220, 620, 320);
    skWaves(bx, y, C);
  },
  wind(x, y, C) {
    skShake(4);
    P({ kind: 'glow', x, y, r: 80, color: 'rgba(180,255,225,.7)', life: 0.5, max: 0.5 });
    for (let i = 0; i < 24; i++) P({ kind: 'streak', x: x + rnd(-50, 80), y: y + rnd(-90, 90), vx: rnd(700, 1500), vy: rnd(-80, 80), update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; }, color: Math.random() < 0.4 ? '#ffffff' : C, w: rnd(2, 4), life: rnd(0.35, 0.65), max: 0.65 });
    skWaves(x, y, C);
    skBurst(x + 120, y, C, 10, 130, 340);
  },
  earth(x, y, C) {
    skShake(8);
    const gy = y + 84;
    P({ kind: 'flash', color: 'rgba(200,150,90,.85)', life: 0.2, max: 0.2, a: 0.2 });
    P({ kind: 'ringE', x, y: gy, r: 70, e: 0.35, w: 6, color: C, life: 0.9, max: 0.9 });
    P({ kind: 'glow', x, y: gy, r: 80, color: 'rgba(200,150,90,.55)', life: 0.5, max: 0.5 });
    for (let i = 0; i < 22; i++) { const an = rnd(-2.8, -0.35), v = rnd(240, 560); P({ kind: 'shard', x, y: gy, rot: Math.random() * 6, vx: Math.cos(an) * v, vy: Math.sin(an) * v, update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 560 * dt; p.rot += 6 * dt; }, color: Math.random() < 0.5 ? C : '#8a6a44', r: rnd(4, 9), life: rnd(0.5, 0.85), max: 0.85 }); }
    for (let i = 0; i < 8; i++) P({ kind: 'mist', x: x + rnd(-80, 80), y: gy - 12, r: rnd(30, 55), color: 'rgba(190,150,100,.75)', life: rnd(0.6, 0.95), max: 0.95 });
    skWaves(x, gy, C, true);
  },
  wood(x, y, C) {
    skShake(4);
    P({ kind: 'glow', x, y, r: 70, color: 'rgba(140,230,150,.6)', life: 0.5, max: 0.5 });
    for (let i = 0; i < 24; i++) P({ kind: 'crystal', x: x + rnd(-90, 110), y: y + rnd(-90, 30), rot: Math.random() * 6, vx: rnd(-40, 100), vy: rnd(30, 150), update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; p.rot += 2.5 * dt; }, color: Math.random() < 0.4 ? '#c8ffb0' : C, r: rnd(3, 7), life: rnd(0.6, 1.05), max: 1.05 });
    skWaves(x, y, C);
    skBurst(x, y, C, 10, 110, 300);
  },
  poison(x, y, C) {
    skShake(4);
    for (let i = 0; i < 26; i++) P({ kind: 'drop', x: x + rnd(-110, 140), y: y + rnd(-70, 0), vx: rnd(-30, 40), vy: rnd(70, 220), update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 340 * dt; }, color: Math.random() < 0.4 ? '#c8ff70' : C, life: rnd(0.5, 0.9), max: 0.9 });
    for (let i = 0; i < 8; i++) P({ kind: 'mist', x: x + rnd(-70, 70), y: y + rnd(-30, 50), r: rnd(30, 55), color: 'rgba(110,200,60,.75)', life: rnd(0.6, 0.95), max: 0.95 });
    P({ kind: 'glow', x, y, r: 60, color: 'rgba(140,220,60,.6)', life: 0.45, max: 0.45 });
  },
};
SKFX_EMIT.bleed = (x, y) => SKFX_EMIT.poison(x, y, '#dd2233');
SKFX_EMIT.normal = (x, y, C) => {
  skShake(5);
  P({ kind: 'flash', color: 'rgba(255,255,255,.9)', life: 0.18, max: 0.18, a: 0.25 });
  P({ kind: 'glow', x, y, r: 70, color: 'rgba(255,255,255,.75)', life: 0.35, max: 0.35 });
  skWaves(x, y, C);
  skBurst(x, y, C, 18, 160, 440);
};
// 特效看门狗：粒子还在但循环死了（异常）时重启，避免「第一次有特效、后面只有飘字」
setInterval(() => {
  if (!SKFX.parts.length) return;
  if (document.hidden) return;
  const stale = performance.now() - (SKFX.lastFrameAt || 0);
  if (!SKFX.timer || stale > 1500) {
    SKFX.parts.length = 0;
    skfxStop();
    console.warn('skfx 看门狗：特效循环停摆，已清屏');
  }
}, 700);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // 页面不可见时定时器/绘制都会节流，粒子会停在最后一帧（看起来就是「特效残留不消失」）
    SKFX.parts.length = 0;
    skfxStop();
    return;
  }
  if (SKFX.parts.length) { SKFX.last = performance.now(); skfxEnsure(); }
});
/** 属性爆发（旧 l.5443 skillFx 完整版）：按属性走 SKFX_EMIT 对应形态 */
export function skillFx(fx, titleC) {
  const a = ATTR_FX[fx] || ATTR_FX.normal;
  const emit = SKFX_EMIT[fx] || SKFX_EMIT.normal;
  const p = skillFxAnchor();
  skfxCtx();
  emit(p.x, p.y, a.c);
  // 技能名艺术字位置同步炸一圈属性火花（字与特效联动）
  if (titleC) {
    P({ kind: 'glow', x: titleC.x, y: titleC.y, r: 64, color: 'rgba(255,244,214,.85)', life: 0.3, max: 0.3 });
    skBurst(titleC.x, titleC.y, a.c, 12, 100, 300);
  }
  if (!SKFX.timer) { SKFX.last = performance.now(); }
  skfxEnsure();
}

/** 技能名艺术字浮字（旧 l.5456 skillPop） */
export function skillPop(mv) {
  const d = document.createElement('div');
  d.className = 'skillpop' + (mv.fx ? ' fx-' + mv.fx : '');
  d.innerHTML = '<b>' + esc(mv.name) + '</b>' + (mv.desc ? '<span>' + esc(mv.desc) + '</span>' : '');
  document.body.appendChild(d);
  const pr = d.getBoundingClientRect();
  skillFx(mv.fx, { x: pr.left + pr.width / 2, y: pr.top + pr.height * 0.45 });
  setTimeout(() => d.remove(), 1500);
}
