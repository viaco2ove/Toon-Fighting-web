// combatCast 完整版（旧 index.html l.5477-5860 平移，2026-12-01 替换简版）：
//   P1 释放技能 → 机制可视化 + 真实效果注入（atk 五类：melee/proj/dash/retreat/buff）
//   命令桥：真实扣血/回血由前端写 save/tf-cmd.ini（engineCmdFile）→ 引擎 setLife → TF_HIT/TF_HEAL 回报
// 依赖：battleExtras 的 headPos/headScale/PX_PER_M/CHEST_LIFT（引擎实时坐标），
//       useSkillFx 的粒子引擎（P/skfxCtx/skfxEnsure/skBurst/attrColor/spellImg），
//       usePadJoy 的 INI2CODE/injectKey，useMoves 的 engineCmdFile。
import { headPos, headScale, PX_PER_M, CHEST_LIFT } from './battleExtras.js';
import { P, skfxCtx, skfxEnsure, skBurst, attrColor, spellImg } from './useSkillFx.js';
import { INI2CODE, injectKey } from './usePadJoy.js';
import { engineCmdFile } from './useCombatBridge.js';
import { useSettingsStore } from '../stores/settings.js';

const TF_BUFF_MS = 6000;                     // buff 默认时长（技能未配 cd 时）
const rnd = (a, b) => a + Math.random() * (b - a);   // 提到模块顶部：launchOrb 在声明前就要用（TDZ）
const ORB_HIT_W = 30, ORB_HIT_H = 62;        // 弹道命中判定半宽/半高
const BUFFS = { 1: null, 2: null };          // side -> {name, until, el}
const COMBO = { n: 0, until: 0, expect: 0 }; // dash 连击窗口

/** 技能语义归类（旧 l.5602）：atk.range 直给 > 名称/描述词根启发式 */
function classifyMove(mv) {
  const r = String(mv.range || '');
  if (r === 'circle' || r === 'cone' || r === 'proj' || r === 'dash' || r === 'buff') return r;
  const s = (mv.name || '') + '|' + (mv.desc || '');
  if (/蹲防|蓄势|防守|护盾|战吼|鼓舞/.test(s)) return 'buff';
  if (/护体波|飞行道具|放出|牵制|冲击|回响|回声|回溯|反弹|远程|气功|波动/.test(s)) return 'proj';
  if (/突进|冲刺|冲锋|逼近|疾进|突袭|跳袭|跳击|扣杀|接近|后撤|疾退|回避|避让|撤离/.test(s)) return 'dash';
  if (/升挑|上撩|对空|升龙|升焰|挑斩/.test(s)) return 'cone';
  return 'melee';
}
/** 技能类型：atk.kind 优先（v3 数据），否则 classifyMove 启发式兜底（cone 归入 melee，用扇形画） */
function moveKind(mv) {
  const a = mv.atk || {};
  if (a.kind) return a.kind;
  const s = classifyMove(mv);
  return s === 'cone' ? 'melee' : s;
}

/** buff 徽章（挂 P1 悬浮头像 .buffb；旧 l.5576） */
function applyBuff(side, name, durMs) {
  const node = document.querySelector('#headav .ha[data-side="' + side + '"]');
  const b = { name, until: Date.now() + durMs, el: null };
  BUFFS[side] = b;
  if (node) {
    let el = node.querySelector('.buffb');
    if (!el) { el = document.createElement('b'); el.className = 'buffb'; node.appendChild(el); }
    el.textContent = name;
    el.classList.add('on');
    b.el = el;
  }
}
setInterval(() => {
  const now = Date.now();
  for (const side of [1, 2]) {
    const b = BUFFS[side];
    if (!b) continue;
    if (b.el) b.el.textContent = b.name + ' ' + Math.max(0, (b.until - now) / 1000).toFixed(0) + 's';
    if (now >= b.until) {
      if (b.el) b.el.classList.remove('on');
      BUFFS[side] = null;
    }
  }
}, 250);

/** 属性球体 v2（旧 l.5652）：真实飞行 + 逐帧碰撞判定 + spells 法阵图标 */
function launchOrb(mv, atk, from, dir, C) {
  const sc0 = headScale();
  const pierce = !!atk.pierce;
  const rangeM = Number(atk.rangeM) || 0;
  const dmgPct = Number(atk.dmgPct) || 10;
  const cvW = () => (window.__skfxCv ? window.__skfxCv.width : 1280);
  const entry = { name: mv.name, fx: mv.fx || '', pierce, rangeM, dmgPct, hits: [], kill: '', dist: 0, at: Date.now() };
  window.__tfOrbLog = window.__tfOrbLog || [];
  window.__tfOrbLog.push(entry);
  if (window.__tfOrbLog.length > 8) window.__tfOrbLog.shift();
  const orb = {
    kind: 'orb2', x: from.x, y: from.y, r: 15 * sc0.sx, color: C,
    life: 6, max: 6, phase: 0, iconImg: spellImg(mv.fx), iconFx: mv.fx || '',
    owner: 1, dir, traveled: 0, hitSet: {},
    // dmgPct/rangeM/pierce/name 必须挂在球上——update 里读 p.*，
    // 否则 engineCmdFile 收到 undefined 会把整行滤掉（2026-11-28 实测扣血参数丢失的根因）
    pierce, rangeM, dmgPct, name: mv.name,
    speed: 300 * Math.max(0.5, atk.speed || 1) * sc0.sx,
    update(p, dt2) {
      const sc = headScale();
      const step = p.speed * dt2;
      p.x += p.dir * step;
      p.traveled += step;
      p.phase += dt2 * 9;
      p.r = 15 * sc.sx;
      if (Math.random() < 0.7) P({ kind: 'spark', x: p.x - p.dir * rnd(0, p.r), y: p.y + rnd(-p.r, p.r) * 0.7,
        vx: -p.dir * rnd(30, 140), vy: rnd(-60, 60), color: p.color, r: rnd(2, 3.5), life: 0.3, max: 0.3 });
      // 逐帧碰撞：碰到谁谁扣血（每个球对每个目标只结算一次）
      for (const pn of [1, 2]) {
        if (pn === p.owner || p.hitSet[pn]) continue;
        const hp = headPos[pn];
        if (!hp) continue;
        const cx = sc.ox + hp.x * sc.sx;
        const cy = sc.oy + hp.y * sc.sy - CHEST_LIFT * sc.sy;
        if (Math.abs(p.x - cx) <= ORB_HIT_W * sc.sx && Math.abs(p.y - cy) <= ORB_HIT_H * sc.sy) {
          p.hitSet[pn] = 1;
          engineCmdFile({ dmgPct: p.dmgPct, victim: pn, name: p.name });   // 命令桥 → setLife → TF_HIT
          P({ kind: 'ringE', x: cx, y: cy, r: 26 * sc.sx, w: 3.5, e: 0.4, color: p.color, life: 0.34, max: 0.34 });
          P({ kind: 'glow', x: cx, y: cy, r: 64 * sc.sx, color: p.color, life: 0.4, max: 0.4 });
          skBurst(cx, cy, p.color, 16, 140, 430);
          if (!p.pierce) { p.life = 0; p.__kill = 'hit'; }
        }
      }
      entry.hits = Object.keys(p.hitSet).map(Number);
      entry.dist = Math.round(p.traveled / Math.max(0.01, sc.sx));
      if (p.rangeM > 0 && p.traveled >= p.rangeM * PX_PER_M * sc.sx) {
        p.life = 0; p.__kill = 'range';
        P({ kind: 'glow', x: p.x, y: p.y, r: 58 * sc.sx, color: p.color, life: 0.36, max: 0.36 });
        skBurst(p.x, p.y, p.color, 12, 110, 360);
      } else if (p.x < sc.ox + 6 || p.x > sc.ox + cvW() - 6) {
        p.life = 0; p.__kill = 'edge';
      }
      if (p.life <= 0 && !entry.kill) entry.kill = p.__kill || 'life';
    },
  };
  P(orb);
  skfxEnsure();
}

/** P1 释放技能 → 机制可视化 + 真实效果注入（旧 l.5710 combatCast 完整平移） */
export function combatCast(mv) {
  const kind = moveKind(mv);
  const atk = mv.atk || {};
  (window.__tfShapeLog = window.__tfShapeLog || []).push({ s: kind, n: mv.name, at: Date.now() });
  if (window.__tfShapeLog.length > 8) window.__tfShapeLog.shift();
  const st = useSettingsStore();
  const toks = Array.isArray(mv.cmd) ? mv.cmd : String(mv.cmd || '').split(/\s+/).filter(Boolean);
  // —— 不依赖坐标的部分先做：徽章 / 真回血命令桥 / 真冲锋连击注入 ——
  if (kind === 'buff') applyBuff(1, mv.name, (mv.cd || 0) > 0 ? mv.cd * 1000 : TF_BUFF_MS);
  if (kind === 'retreat') {
    applyBuff(1, '攻+' + (atk.atkUp || 5), (atk.durSec || 5) * 1000);
    engineCmdFile({ healPct: atk.healPct || 1, name: mv.name });   // 命令桥 → Lua setLife 真回血 → TF_HEAL
  }
  if (kind === 'dash') {
    // 真冲锋 v3：双击前方向 + 保持按住，每 80ms 查距离，贴身（≤1.5米）或 3.5s 超时才松开 → 3 连击
    const hits = Math.max(1, atk.hits || 3);
    COMBO.n = 0; COMBO.until = Date.now() + 7500; COMBO.expect = hits;
    const p1h = headPos[1], p2h = headPos[2];
    const fwdAct = (p1h && p2h && p2h.x < p1h.x) ? 'left' : 'right';
    const fwdCode = INI2CODE[st.keys.p1[fwdAct]];
    const atkCode = INI2CODE[st.keys.p1.a] || 'KeyZ';
    const dashDmgPct = Math.max(1, atk.dmgPct || 6);
    (async () => {
      try {
        let chaseMs = -1;   // IIFE 顶层：击回调也要读（块内 const 会 ReferenceError）
        if (fwdCode) {
          injectKey('keydown', fwdCode);
          setTimeout(() => injectKey('keyup', fwdCode), 80);
          setTimeout(() => injectKey('keydown', fwdCode), 150);
          const t0 = Date.now();
          while (Date.now() - t0 < 3500) {
            await new Promise((r) => setTimeout(r, 80));
            const q1 = headPos[1], q2 = headPos[2];
            if (q1 && q2 && Math.abs(q2.x - q1.x) <= 1.5 * PX_PER_M) break;
          }
          injectKey('keyup', fwdCode);
          chaseMs = Date.now() - t0;
          (window.__tfDashLog = window.__tfDashLog || []).push({ ev: 'chaseDone', chased: chaseMs, dist: (() => { const q1 = headPos[1], q2 = headPos[2]; return q1 && q2 ? Math.round(Math.abs(q2.x - q1.x)) : -1; })() });
        } else {
          await fireCommandTokens(toks.length ? toks : ['f', 'f']);
        }
        for (let i = 0; i < hits; i++) {
          injectKey('keydown', atkCode);
          setTimeout(() => injectKey('keyup', atkCode), 70);
          const q1 = headPos[1], q2 = headPos[2];
          const dist = (q1 && q2) ? Math.abs(q2.x - q1.x) : -1;
          const fire = q1 && q2 && dist <= 3 * PX_PER_M;
          (window.__tfDashLog = window.__tfDashLog || []).push({ ev: 'hit' + i, dist: Math.round(dist), fire, hold: chaseMs });
          if (fire) {
            console.log('TF_DASHFIRE:i=' + i + ',dist=' + Math.round(dist) + ',dmg=' + dashDmgPct);
            engineCmdFile({ dmgPct: dashDmgPct, victim: 2, name: mv.name });
            const sc2 = headScale();
            const C = attrColor(mv.fx || 'normal');
            const cx2 = sc2.ox + q2.x * sc2.sx, cy2 = sc2.oy + q2.y * sc2.sy - CHEST_LIFT * sc2.sy;
            P({ kind: 'ringE', x: cx2, y: cy2, r: 26 * sc2.sx, w: 3.5, e: 0.4, color: C, life: 0.3, max: 0.3 });
            skBurst(cx2, cy2, C, 10, 120, 380);
          }
          await new Promise((r) => setTimeout(r, 260));
        }
      } catch (e) {
        (window.__tfDashLog = window.__tfDashLog || []).push({ ev: 'err', msg: String((e && e.stack) || e).slice(0, 220) });
      }
    })();
  } else if (kind === 'retreat') {
    // 真后撤：双击后方向 = MUGEN 通用后撤步
    const p1h = headPos[1], p2h = headPos[2];
    const backAct = (p1h && p2h && p2h.x < p1h.x) ? 'right' : 'left';
    const backCode = INI2CODE[st.keys.p1[backAct]];
    if (backCode) {
      injectKey('keydown', backCode);
      setTimeout(() => injectKey('keyup', backCode), 70);
      setTimeout(() => injectKey('keydown', backCode), 130);
      setTimeout(() => injectKey('keyup', backCode), 640);
    }
  }
  const p1 = headPos[1], p2 = headPos[2];
  if (!p1 || !p2) return;                    // 没有坐标包（引擎未出帧）→ 只走浮字
  const sc = headScale();
  const ax = sc.ox + p1.x * sc.sx, ay = sc.oy + p1.y * sc.sy;   // 轴点 ≈ 脚下
  const bx = sc.ox + p2.x * sc.sx, by = sc.oy + p2.y * sc.sy;
  const chestY = ay - CHEST_LIFT * sc.sy;       // 胸口（起手点）
  const dir = bx >= ax ? 1 : -1;
  const C = attrColor(mv.fx || 'normal');
  const FILL = 'rgba(255,143,200,0.14)', STROKE = 'rgba(255,143,200,0.38)';  // field-survival 粉
  skfxCtx();
  if (kind === 'melee' || kind === 'cone') {
    // 近程：范围圈 + 胸前斩击光带打到范围终点
    const rangePx = Math.max(36, (atk.rangeM || 2) * PX_PER_M) * sc.sx;
    if (kind === 'cone') {
      const base = dir >= 0 ? 0 : Math.PI;
      P({ kind: 'rangeW', x: ax, y: ay, r: rangePx, a0: base - Math.PI / 6, a1: base + Math.PI / 6,
        color: C, fill: FILL, stroke: STROKE, life: 0.7, max: 0.7 });
    } else {
      P({ kind: 'rangeC', x: ax, y: ay, r: rangePx, color: C, fill: FILL, stroke: STROKE, life: 0.7, max: 0.7 });
    }
    const endX = ax + dir * rangePx;
    P({ kind: 'beam', x: Math.min(ax, endX), y: chestY, x2: Math.max(ax, endX), h: 14,
      color: C, life: 0.26, max: 0.26 });
    P({ kind: 'glow', x: endX, y: chestY, r: 44, color: C, life: 0.3, max: 0.3 });
    skBurst(endX, chestY, C, 10, 100, 330);
    // 真实伤害：rangeM 米内的对手都扣血（命令桥 → 引擎 setLife → TF_HIT 回报）
    const meleeDmgPct = Math.max(1, atk.dmgPct || 10);
    const meleeRange = (atk.rangeM || 2) * PX_PER_M;
    setTimeout(() => {
      const q1 = headPos[1], q2 = headPos[2];
      if (!q1 || !q2) return;
      const dist = Math.abs(q2.x - q1.x);
      if (dist <= meleeRange) {
        engineCmdFile({ dmgPct: meleeDmgPct, victim: 2, name: mv.name });
        const sc2 = headScale();
        const cx2 = sc2.ox + q2.x * sc2.sx, cy2 = sc2.oy + q2.y * sc2.sy - CHEST_LIFT * sc2.sy;
        P({ kind: 'ringE', x: cx2, y: cy2, r: 26 * sc2.sx, w: 3.5, e: 0.4, color: C, life: 0.34, max: 0.34 });
        P({ kind: 'glow', x: cx2, y: cy2, r: 64 * sc2.sx, color: C, life: 0.4, max: 0.4 });
        skBurst(cx2, cy2, C, 14, 130, 400);
      }
    }, 120);
  } else if (kind === 'proj') {
    // 远程 v2：pierce=穿透全场；rangeM=射程走满就炸；dmgPct=碰撞扣血（命令桥）
    launchOrb(mv, atk, { x: ax, y: chestY }, dir, C);
  } else if (kind === 'dash') {
    // 冲锋轨迹（真实判定由注入承担，命中见连击计数）
    for (let i = 0; i < 12; i++) {
      P({ kind: 'streak', x: ax + dir * i * 16 * sc.sx, y: ay - rnd(8, 80) * sc.sy,
        vx: dir * rnd(700, 1300), vy: rnd(-30, 30), color: C, w: rnd(2, 3.5), life: rnd(0.3, 0.5), max: 0.5 });
    }
  } else if (kind === 'retreat') {
    // 撤离轨迹（往后拖）+ 护体绿环；回血数字等 TF_HEAL 真实值
    for (let i = 0; i < 8; i++) {
      P({ kind: 'streak', x: ax - dir * i * 14 * sc.sx, y: ay - rnd(8, 70) * sc.sy,
        vx: -dir * rnd(500, 900), vy: rnd(-30, 30), color: C, w: rnd(2, 3), life: rnd(0.25, 0.4), max: 0.4 });
    }
    P({ kind: 'shield', x: ax, y: ay, r: 58 * sc.sx, color: C,
      fill: 'rgba(120,255,170,0.10)', stroke: 'rgba(120,255,170,0.42)', life: 0.9, max: 0.9 });
  } else if (kind === 'buff') {
    P({ kind: 'shield', x: ax, y: ay, r: 64 * sc.sx, color: C,
      fill: 'rgba(120,255,170,0.10)', stroke: 'rgba(120,255,170,0.42)', life: 1.0, max: 1.0 });
  }
  skfxEnsure();
}

async function fireCommandTokens(tokens) {
  const { fireCommandTokens: fire } = await import('./useCmdReplay.js');
  return fire(tokens);
}

