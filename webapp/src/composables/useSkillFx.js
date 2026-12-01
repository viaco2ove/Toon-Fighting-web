// 技能浮字 + 属性特效（旧 index.html l.5395-5470 平移）
//   ATTR_FX   属性 → 主色（normal/fire/water/wood/poison…）
//   attrColor 属性色（技能按键文字着色）
//   skillFxAnchor 爆发锚点（优先 P1 头顶悬浮头像，其次画布左上区）
//   skillPop  技能名艺术字浮字（点击技能按钮时弹）
//   skillFx   属性粒子爆发（简化版：光晕 + 碎片 + 圆环，旧版是完整粒子引擎）
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 属性特效表（旧 l.5380 口径）：fx → 主色 + 爆发形态 */
export const ATTR_FX = {
  normal: { c: '#ffffff' },
  fire: { c: '#ff6020' },
  water: { c: '#4fb8ff' },
  wood: { c: '#6ee06a' },
  poison: { c: '#a8e04a' },
  ice: { c: '#9fe8ff' },
  thunder: { c: '#ffe14a' },
  dark: { c: '#a06cff' },
};

/** 属性色（旧 l.5006 attrColor） */
export function attrColor(fx) { return (ATTR_FX[fx] || {}).c || '#ffc233'; }

/** 爆发锚点（旧 l.5009 skillFxAnchor）：优先 P1 头顶悬浮头像 */
export function skillFxAnchor() {
  const ha = document.querySelector('#headav.on .ha');
  if (ha) { const r = ha.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  const cv = document.getElementById('ikemen-canvas');
  const r = cv ? cv.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
  return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.45 };
}

// ---- 简化粒子层（#skfx 全屏 canvas） ----
const SKFX = { cv: null, ctx: null, parts: [], raf: 0, timer: 0, last: 0, lastFrameAt: 0 };
function skfxCtx() {
  if (!SKFX.cv) {
    // 旧版是 JS 动态创建的 canvas（l.5020-5024），DOM 里没有 → 这里同样动态建
    let cv = document.getElementById('skfx');
    if (!cv) {
      cv = document.createElement('canvas');
      cv.id = 'skfx';
      cv.className = 'on';
      document.body.appendChild(cv);
    }
    SKFX.cv = cv;
    SKFX.ctx = cv.getContext('2d');
  }
  if (!SKFX.ctx) return null;
  const cv = SKFX.cv;
  if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
  return SKFX.ctx;
}
function P(p) { SKFX.parts.push(p); }
function skBurst(x, y, color, n, spread, speed) {
  for (let i = 0; i < n; i++) {
    const an = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.65);
    P({ kind: 'spark', x, y, rot: Math.random() * 6, vx: Math.cos(an) * v, vy: Math.sin(an) * v,
      color, r: 2 + Math.random() * 3, life: 0.4 + Math.random() * 0.4, max: 0.8,
      update(p, dt) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 220 * dt; p.rot += 5 * dt; } });
  }
}
function skRing(x, y, color) {
  P({ kind: 'ring', x, y, r: 12, color, life: 0.45, max: 0.45,
    update(p, dt) { p.r += 420 * dt; } });
}
function skfxEnsure() {
  if (SKFX.timer) return;
  const ctx = skfxCtx();
  if (!ctx) return;
  SKFX.last = performance.now();
  const frame = () => {
    const c = skfxCtx();
    if (!c) { SKFX.raf = 0; SKFX.timer = 0; return; }
    const now = performance.now();
    const dt = Math.min(0.05, (now - SKFX.last) / 1000);
    SKFX.last = now;
    SKFX.lastFrameAt = now;
    c.clearRect(0, 0, SKFX.cv.width, SKFX.cv.height);
    for (const p of SKFX.parts) {
      p.life -= dt;
      if (p.update) p.update(p, dt);
      const a = Math.max(0, p.life / (p.max || 1));
      c.globalAlpha = a;
      if (p.kind === 'spark') {
        c.fillStyle = p.color;
        c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
      } else if (p.kind === 'glow') {
        const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, p.color); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      } else if (p.kind === 'ring') {
        c.strokeStyle = p.color; c.lineWidth = 3 * a;
        c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.stroke();
      }
    }
    c.globalAlpha = 1;
    SKFX.parts = SKFX.parts.filter((p) => p.life > 0);
    if (SKFX.parts.length) { SKFX.raf = requestAnimationFrame(frame); }
    else { SKFX.raf = 0; SKFX.timer = 0; }
  };
  SKFX.raf = requestAnimationFrame(frame);
  SKFX.timer = 1;
}

/** 属性爆发（旧 l.5440 skillFx）：光晕 + 碎片 + 圆环 */
export function skillFx(fx, titleC) {
  const a = ATTR_FX[fx] || ATTR_FX.normal;
  const p = skillFxAnchor();
  skfxCtx();
  P({ kind: 'glow', x: p.x, y: p.y, r: 70, color: a.c + 'cc', life: 0.35, max: 0.35 });
  skBurst(p.x, p.y, a.c, 16, 120, 380);
  skRing(p.x, p.y, a.c);
  if (titleC) {
    P({ kind: 'glow', x: titleC.x, y: titleC.y, r: 64, color: 'rgba(255,244,214,.85)', life: 0.3, max: 0.3 });
    skBurst(titleC.x, titleC.y, a.c, 10, 90, 280);
  }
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
