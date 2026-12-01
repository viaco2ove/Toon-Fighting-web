// 招式模块（旧 index.html l.4912-5008 + l.5879-6028 平移）：
// MOVES_CACHE 双层缓存 / MUGEN 指令编译回放 / 技能条渲染（4 每页 + 冷却 + 换组）
import { usePackStore } from '../stores/pack.js';
import { useSettingsStore } from '../stores/settings.js';
import { useBattleStore } from '../stores/battle.js';
import { tokenLabel } from './settingsLabels.js';
import { INI2CODE, injectKey } from './usePadJoy.js';
import { engineCmdFile } from './useCombatBridge.js';
import { skillPop, attrColor } from './useSkillFx.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const MOVES_CACHE = new Map();
export const ALL_MOVES_CACHE = new Map();
export const MOVE_OVERRIDE_CACHE = new Map();
export const SKILL_CD_UNTIL = new Map();

/** 泛技能：char.json genericSkills（旧 l.4965 口径） */
export function genericMovesFor(id) {
  const pack = usePackStore();
  const gs = pack.charMeta && pack.charMeta[id] && pack.charMeta[id].genericSkills;
  if (!Array.isArray(gs)) return [];
  return gs.map((g) => ({
    name: g.name, desc: g.desc || '', fx: g.fx || '', cd: Number(g.cd) || 0,
    cmd: String(g.cmd || '').split(/\s+/).filter(Boolean),
    atk: g.atk || null,
  })).filter((m) => m.cmd.length);
}

/** 通用兜底招式（旧 l.4926 DEFAULT_MOVES 原样平移）：
 *  仅作装载完成前的占位/兜底（按键是「动作名」的通用 KOF 序列，对真实角色
 *  基本打不出指令）—— 装载后确认没招的角色会隐藏技能条而不是显示废钮。 */
export const DEFAULT_MOVES = () => [
  { name: '⚡ 波动（下前+重拳）', seq: ['down', 'right', 'c'] },
  { name: '🔥 升龙（下前+轻拳）', seq: ['down', 'right', 'a'] },
  { name: '👊 轻拳', seq: ['a'] },
  { name: '🥊 中拳', seq: ['b'] },
  { name: '💥 重拳', seq: ['c'] },
  { name: '🏃 前冲', seq: ['right', 'right'] },
  { name: '↩ 疾退', seq: ['left', 'left'] },
];

/** 技能条数据源优先级：mapping.moves > genericSkills > MOVES_CACHE > DEFAULT_MOVES */
export function movesFor(id) {
  if (!id) return [];
  const pack = usePackStore();
  const ov = pack.mapping && pack.mapping.moves && pack.mapping.moves[id];
  if (Array.isArray(ov) && ov.length) return ov;
  const gs = genericMovesFor(id);
  if (gs.length) return gs;
  const cached = MOVES_CACHE.get(id);
  if (cached && cached.length) return cached;
  // 缓存为空 = 已装载且确认没接线指令 → 旧版口径是隐藏技能条，不显示废钮
  if (MOVES_CACHE.has(id)) return [];
  return DEFAULT_MOVES();
}

/** 装载角色指令（旧 preloadMoves：等包就绪 → FFDecode.loadCommands 双缓存） */
export async function preloadMoves(id) {
  const pack = usePackStore();
  if (!id || MOVES_CACHE.has(id)) return;
  for (let i = 0; i < 60 && !pack.curDir; i++) {
    await new Promise((r) => setTimeout(r, 300));
  }
  let m = null;
  try { m = await window.FFDecode.loadCommands(pack.curDir, id); } catch (e) { m = null; }
  // ⚠️ 条目键是 cmd（=token 数组）不是 tokens（2026-11-29 实测坑）
  const ok = m && m.ok && m.moves.length;
  MOVES_CACHE.set(id, ok ? m.moves.map((c) => ({ name: c.name, cmd: c.cmd })) : []);
  const all = m && (m.allMoves || m.moves);
  ALL_MOVES_CACHE.set(id, (all && all.length)
    ? all.map((c) => ({ name: c.name, cmd: c.cmd, wired: !!c.wired,
        damage: c.damage, poweradd: c.poweradd, powerNeed: c.powerNeed }))
    : []);
  try {
    const oj = await window.FFDecode.fetchPackText(pack.curDir, 'combat-move-list/' + id + '.json');
    const parsed = JSON.parse(oj);
    MOVE_OVERRIDE_CACHE.set(id, parsed && Array.isArray(parsed.moves) ? parsed : null);
  } catch (e) { MOVE_OVERRIDE_CACHE.set(id, null); }
  renderSkills();
}

// ---- MUGEN 指令编译回放（旧 compileCommand：方向滑动/蓄力/双击语义） ----
export function compileCommand(tokens) {
  const TICK = 16.7;
  const DIR_ACTS = { f: ['right'], b: ['left'], d: ['down'], u: ['up'],
    df: ['down', 'right'], db: ['down', 'left'], uf: ['up', 'right'], ub: ['up', 'left'] };
  const ev = [];
  let t = 60;
  const held = new Map();
  const rel = (act, at) => { if (held.has(act)) { ev.push({ act, type: 'keyup', at }); held.delete(act); } };
  const press = (act, at) => { if (!held.has(act)) { ev.push({ act, type: 'keydown', at }); held.set(act, at); } };
  let prev = null;
  let endHold = false;
  for (let i = 0; i < tokens.length; i++) {
    const low = String(tokens[i]).trim().toLowerCase();
    if (low === '~') continue;
    const hm = /^~(\d+)s$/.exec(low);
    if (hm) {
      if (prev) {
        const at = Math.max(prev.pressAt + Math.max(320, Number(hm[1]) * TICK), t);
        for (const a of prev.acts) rel(a, at);
        t = at + 40; prev = null;
      }
      continue;
    }
    endHold = low.endsWith('>');
    const tok = low.replace(/^~/, '').replace(/>$/, '').replace(/\d+s$/, '');
    const dirActs = DIR_ACTS[tok];
    const acts = dirActs || (/^[abcxyz]$/.test(tok) ? [tok] : null);
    if (!acts) continue;
    const isBtn = !dirActs;
    if (prev && !prev.isBtn) {
      const same = !isBtn && acts.length === prev.acts.length && acts.every((a) => prev.acts.includes(a));
      if (same) {
        for (const a of prev.acts) rel(a, t + 80);
        for (const a of acts) press(a, t + 120);
        t += 170;
      } else if (!isBtn) {
        for (const a of prev.acts) if (!acts.includes(a)) rel(a, t + 40);
        t += 50;
      }
    } else if (prev && prev.isBtn) {
      t = Math.max(t, prev.pressAt + 85);
    }
    for (const a of acts) press(a, t);
    if (isBtn) {
      for (const a of acts) rel(a, t + 70);
      prev = { acts, isBtn, pressAt: t };
      t += 90;
    } else {
      prev = { acts, isBtn, pressAt: t };
      t += 50;
    }
  }
  const tail = endHold ? 420 : (prev && !prev.isBtn ? 80 : 60);
  for (const a of [...held.keys()]) rel(a, t + tail);
  ev.sort((x, y) => x.at - y.at || (x.type === 'keydown' ? -1 : 1));
  return { events: ev, total: (ev.length ? ev[ev.length - 1].at : t) + 80 };
}

/** 指令序列注入（时间线回放） */
export async function fireCommandTokens(tokens) {
  const plan = compileCommand(tokens);
  const st = useSettingsStore();
  for (const e of plan.events) {
    setTimeout(() => {
      const tok = st.keys.p1[e.act];
      const code = tok && INI2CODE[tok];
      if (code) injectKey(e.type, code);
    }, e.at);
  }
  await new Promise((r) => setTimeout(r, plan.total));
}

/** 动作名序列注入（mapping.moves 的 seq，逐键 down→up） */
export async function fireSeq(seq) {
  const st = useSettingsStore();
  for (const act of seq || []) {
    const tok = st.keys.p1[act];
    const code = tok && INI2CODE[tok];
    if (!code) continue;
    injectKey('keydown', code);
    await new Promise((r) => setTimeout(r, 85));
    injectKey('keyup', code);
    await new Promise((r) => setTimeout(r, 30));
  }
}

let skillCdTimer = null;

/** 技能条渲染（旧 renderSkills：4 每页/冷却/换组/无废钮） */
export function renderSkills() {
  const root = document.getElementById('skills');
  if (!root) return;
  const battle = useBattleStore();
  const st = useSettingsStore();
  const id = battle.curP1;
  const manual = (usePackStore().mapping && usePackStore().mapping.moves && usePackStore().mapping.moves[id]) || [];
  const gs = genericMovesFor(id);
  const fromCache = MOVES_CACHE.has(id);
  if (id && !manual.length && !gs.length && !fromCache) { preloadMoves(id); }
  root.innerHTML = '';
  // 装载中（无 manual / 无 genericSkills / 缓存里还没有）→ 先占位，装载完自动重渲染
  const loading = id && !manual.length && !gs.length && !fromCache;
  const moves = loading ? null : movesFor(id);
  if (!moves) {
    const b = document.createElement('button');
    b.textContent = '读取招式…';
    b.disabled = true;
    root.appendChild(b);
    return;
  }
  if (!moves.length) return; // 解析成功但无接线指令——不显示废钮
  const SKILLS_PER_PAGE = 4;
  const pages = Math.max(1, Math.ceil(moves.length / SKILLS_PER_PAGE));
  const page = Math.min(Number(root.dataset.page || 0), pages - 1);
  for (const mv of moves.slice(page * SKILLS_PER_PAGE, page * SKILLS_PER_PAGE + SKILLS_PER_PAGE)) {
    const b = document.createElement('button');
    b.dataset.sname = mv.name;
    if (mv.fx) b.style.setProperty('--fxc', attrColor(mv.fx));   // 键序文字按属性着色
    if (mv.desc) b.title = mv.desc;
    b.innerHTML = esc(mv.name) + '<b>' +
      (mv.cmd
        ? esc(mv.cmd.join(' '))
        : esc((mv.seq || []).map((a) => tokenLabel(st.keys.p1[a] || '')).join('→'))) + '</b>';
    b.addEventListener('click', () => {
      if (!window.__tfEngineStarted) return;
      if (mv.cd && (SKILL_CD_UNTIL.get(mv.name) || 0) > Date.now()) return;
      mv.cmd ? fireCommandTokens(mv.cmd) : fireSeq(mv.seq);
      skillPop(mv);                                            // 技能名艺术字浮字 + 属性爆发
      if (mv.cd) SKILL_CD_UNTIL.set(mv.name, Date.now() + mv.cd * 1000);
      if (mv.atk) combatCast(mv);   // v3 命令桥（近程/弹道/buff）
    });
    root.appendChild(b);
  }
  if (!skillCdTimer) skillCdTimer = setInterval(() => {
    const now2 = Date.now();
    for (const b of document.querySelectorAll('#skills button[data-sname]')) {
      const left = (SKILL_CD_UNTIL.get(b.dataset.sname) || 0) - now2;
      if (left > 0) {
        if (!b.disabled) { b.dataset.orig = b.innerHTML; b.disabled = true; }
        b.innerHTML = b.dataset.sname + '<b>' + (left / 1000).toFixed(1) + 's</b>';
      } else if (b.disabled && b.dataset.orig) {
        b.disabled = false; b.innerHTML = b.dataset.orig;
      }
    }
  }, 150);
  const t = document.createElement('button');
  t.innerHTML = '<b>🔁换组 ' + (page + 1) + '/' + pages + '</b>';
  t.addEventListener('click', () => {
    root.dataset.page = String((page + 1) % pages);
    renderSkills();
  });
  root.appendChild(t);
}

/** v3 命令桥（旧 combatCast 简版）：atk 参数 → engineCmdFile */
export function combatCast(mv) {
  if (!mv || !mv.atk) return;
  engineCmdFile(Object.assign({ name: mv.name }, mv.atk));
}
