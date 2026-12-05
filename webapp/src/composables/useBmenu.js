// 战斗菜单（旧 index.html l.6030-6283 平移）：练习假人 + KOF 招式表 5 页签
import { ALL_MOVES_CACHE, MOVE_OVERRIDE_CACHE, preloadMoves } from './useMoves.js';
import { usePackStore } from '../stores/pack.js';
import { useBattleStore } from '../stores/battle.js';
import { useSettingsStore } from '../stores/settings.js';
import { useConnStore } from '../stores/conn.js';
import { INI2CODE, injectKey } from './usePadJoy.js';
import { shared } from '../state/shared.js';

export const DUMMY_MODES = [
  ['idle', '站桩', '完全不动，随便打'],
  ['jump', '跳跃', '持续起跳，练对空'],
  ['block', '防守', '持续防御，练破防'],
  ['attack', '自由攻击', '随机出招，实战陪练'],
];
export const dummy = { mode: 'idle' };

const CMD_BTN = { a: 'A', b: 'B', c: 'C', x: 'X', y: 'Y', z: 'Z', s: 'START' };
// 方向表（⚠️ DF=下前↘ 曾漏写导致字面显示，2026-11-29 补）
const CMD_DIR = { D: '↓', DF: '↘', DB: '↙', B: '←', F: '→', U: '↑', UB: '↖', UF: '↗' };

/** KOF 紧凑指令显示（↓↘→+A；~释放态不标；数字=蓄帧） */
export function cmdLabel(tokens) {
  const parts = [];
  const btns = [];
  for (const raw of (tokens || [])) {
    let s = String(raw).trim();
    let hold = false, chargeFrames = 0;
    for (;;) {
      const c = s[0] || '';
      if (c === '/') { hold = true; s = s.slice(1); continue; }
      if (c === '~') {
        const cm = /^(\d+)/.exec(s.slice(1));
        if (cm) chargeFrames = Number(cm[1]);
        s = s.slice(1).replace(/^\d+/, '');
        continue;
      }
      if (c === '$' || c === '>') { s = s.slice(1); continue; }
      break;
    }
    const ch = /^\d+s$/i.exec(s);
    if (ch) { chargeFrames = Number(ch[0]); s = ''; }
    const up = s.toUpperCase();
    if (CMD_DIR[up] && !/^[abcxyz]$/.test(s)) {
      parts.push((chargeFrames ? CMD_DIR[up] + '蓄' + chargeFrames : (hold ? '蓄' : '') + CMD_DIR[up]));
      continue;
    }
    if (/^[abcxyzs]$/.test(s)) {
      const b = CMD_BTN[s] || s;
      if (hold) parts.push('蓄');
      btns.push(b);
      continue;
    }
    if (chargeFrames) { parts.push('蓄' + chargeFrames); continue; }
    parts.push(String(raw).trim());
  }
  const dirPart = parts.join('');
  const btnPart = btns.length ? '+' + btns.join('+') : '';
  return (dirPart + btnPart) || '-';
}

const MOVE_TABS = [
  { k: 'normal', label: '普通技' },
  { k: 'special', label: '特殊技' },
  { k: 'command', label: '必杀技' },
  { k: 'super', label: '超必杀' },
  { k: 'throw', label: '投技·防御' },
];
let bmenuMovesTab = 'command';

/** KOF 招式表分类启发式（旧 classifyMove 原样） */
export function classifyMove(m) {
  const n = String(m.name || '').toLowerCase();
  if (/^ai\d+$/.test(n)) return 'ai';
  const toks = (m.cmd || []).map((t) => String(t).trim());
  const core = toks.map((t) => t.replace(/^[~/$>]+/, '').replace(/^\d+s$/i, ''));
  const isDir = (t) => /^(D|DB|B|F|U|UB|UF)$/.test(t) && t === t.toUpperCase();
  const isBtn = (t) => /^[abcxyz]$/.test(t) && t === t.toLowerCase();
  const dirCount = core.filter(isDir).length;
  const btnCount = core.filter(isBtn).length;
  const plusCount = core.filter((t) => /^[abcxyz]\+[abcxyz]$/i.test(t)).length;
  const charge = toks.some((t) => /^~\d+/.test(t.trim()) || /^\/\$/i.test(t.trim()));
  if (/^\/\$/i.test((toks[0] || '').trim()) || /^(hold|jump|recovery|back)/.test(n)) return 'throw';
  if (plusCount && toks.length >= 5) return 'super';
  if (dirCount >= 4) return 'super';
  if (/(^|_)(dm|super|hyper|max)|潜在|超必/i.test(n)) return 'super';
  if (charge || (dirCount >= 2 && btnCount >= 1)) return 'command';
  if (plusCount) return 'throw';
  const diag = core.some((t) => /^(DB|DF|UB|UF)$/.test(t));
  if ((diag && btnCount >= 1) || (dirCount >= 2 && btnCount === 0)) return 'special';
  return 'normal';
}

const MOVE_NAME_CN = {
  kohou: '虎炮', koou: '虎煌拳', raijin: '雷神拳', zanretsu: '暂烈拳', zannretu: '暂烈拳',
  hien: '飞燕疾脚', ryuuko: '龙虎乱舞', tenti: '天地霸凰拳',
  haou: '霸王翔吼拳', hauo: '霸王翔吼拳',
};
const MOVE_SUFFIX_CN = { x: '攻X', y: '攻Y', a: '轻拳', b: '中拳', c: '重拳', z: '攻Z' };

/** 指令中文名（清单 name_cn > 泛技能借名 > 内置词根表） */
export function moveCnName(id, m) {
  const pack = usePackStore();
  const ov = MOVE_OVERRIDE_CACHE.get(id);
  const entry = ov && Array.isArray(ov.moves) && ov.moves.find((x) => x.name === m.name);
  if (entry && entry.name_cn) return entry.name_cn;
  const gs = (pack.charMeta && pack.charMeta[id] && pack.charMeta[id].genericSkills) || [];
  const key = (arr) => arr.map((t) => String(t).toLowerCase().replace(/[~/$>]/g, '').replace(/\d+s$/i, '').trim()).join(',');
  const mine = key(m.cmd || []);
  for (const g of gs) {
    const gt = String(g.cmd || '').split(/\s+/).filter(Boolean);
    if (gt.length && key(gt) === mine) return g.name;
  }
  const lc = String(m.name || '').toLowerCase();
  const suf = /_(x|y|a|b|c|z|\d)$/.exec(lc);
  const root = suf ? lc.slice(0, -suf[0].length) : lc;
  let cnBase = MOVE_NAME_CN[root];
  if (!cnBase) {
    const k = Object.keys(MOVE_NAME_CN).find((k2) => root.startsWith(k2));
    if (k) cnBase = MOVE_NAME_CN[k];
  }
  if (!cnBase) return null;
  const tail = suf ? (MOVE_SUFFIX_CN[suf[1]] || '') : '';
  return tail ? cnBase + '·' + tail : cnBase;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 菜单招式区（全量指令 5 页签；返回 false=装载中，完成后重渲染） */
export function renderMenuMoves(id) {
  const mv = document.getElementById('bm-moves');
  if (!mv) return true;
  mv.innerHTML = '';
  const all = ALL_MOVES_CACHE.has(id) ? (ALL_MOVES_CACHE.get(id) || []) : null;
  if (all === null) {
    const row = document.createElement('div');
    row.className = 'moverow';
    row.innerHTML = '<span>正在读取角色资产（.cmd）的原生指令…</span>';
    mv.appendChild(row);
    return false;
  }
  const ov = MOVE_OVERRIDE_CACHE.get(id) || null;
  const ovOf = (m) => (ov && Array.isArray(ov.moves) && ov.moves.find((x) => x.name === m.name)) || null;
  const byTab = {}; MOVE_TABS.forEach((t) => { byTab[t.k] = []; });
  let aiCount = 0;
  for (const m of all) {
    const o = ovOf(m);
    const key = (o && o.cat) || classifyMove(m);
    if (key === 'ai' || !byTab[key]) { aiCount++; continue; }
    m._tab = key;
    byTab[key].push(m);
  }
  for (const t of MOVE_TABS) {
    byTab[t.k] = byTab[t.k].filter((m) => m.wired).concat(byTab[t.k].filter((m) => !m.wired));
  }
  const tabs = document.createElement('div');
  tabs.className = 'bm-tabs';
  for (const t of MOVE_TABS) {
    const b = document.createElement('button');
    b.className = t.k === bmenuMovesTab && byTab[t.k].length ? 'on' : '';
    b.innerHTML = esc(t.label) + '<b>' + byTab[t.k].length + '</b>';
    if (!byTab[t.k].length) b.disabled = true;
    b.addEventListener('click', () => { bmenuMovesTab = t.k; renderMenuMoves(id); });
    tabs.appendChild(b);
  }
  mv.appendChild(tabs);
  const legend = document.createElement('div');
  legend.className = 'bm-ai-note';
  legend.textContent = '指令读法：A=轻拳 B=中拳 C=重拳 X/Y/Z=攻击；「蓄」=按住保持（数字=帧数）；「未接线」=资产有定义但状态机没引用，搓了无反应';
  mv.appendChild(legend);
  if (aiCount) {
    const note = document.createElement('div');
    note.className = 'bm-ai-note';
    note.textContent = '另有 ' + aiCount + ' 条 AI 专用指令未列出（全量见资产集 combat-move-list 清单）';
    mv.appendChild(note);
  }
  const list = byTab[bmenuMovesTab];
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'bm-ai-note';
    empty.textContent = '该分类暂无指令';
    mv.appendChild(empty);
    return true;
  }
  for (const m of list) {
    const o = ovOf(m);
    const row = document.createElement('div');
    row.className = 'moverow' + (m.wired ? '' : ' unwired');
    const cn = moveCnName(id, m);
    const nameHtml = cn ? esc(cn) + ' <em class="mv-en">' + esc(m.name) + '</em>' : esc(m.name);
    const noteParts = [];
    if (o && o.note) noteParts.push(esc(o.note));
    if (m.damage) noteParts.push('伤害 ' + m.damage);
    if (m.powerNeed) noteParts.push('耗气 ' + m.powerNeed);
    else if (m.poweradd) noteParts.push('气 ' + (m.poweradd > 0 ? '+' + m.poweradd : m.poweradd));
    if (!m.wired) noteParts.push('未接线（按了无反应）');
    row.innerHTML = '<span>' + nameHtml + '</span>' +
      '<span class="keys">' + esc(cmdLabel(m.cmd)) + '</span>' +
      (noteParts.length ? '<div class="mv-note">' + noteParts.join(' · ') + '</div>' : '');
    mv.appendChild(row);
  }
  return true;
}

/** 打开菜单（旧 openBmenu 口径） */
export function openBmenu() {
  const battle = useBattleStore();
  const id = battle.curP1;
  const MODES = { practice: '练习模式', versus: '正式对战', survival: '生存模式' };
  const title = document.getElementById('bm-title');
  const sub = document.getElementById('bm-sub');
  const practice = document.getElementById('bm-practice');
  const hint = document.getElementById('bm-hint');
  const el = document.getElementById('bmenu');
  if (!el) return;
  if (title) title.textContent = '菜 单 · ' + (MODES[shared.MODE] || '');
  if (sub) sub.textContent = id ? ('P1 实体：' + id) : '';
  if (practice) practice.style.display = shared.MODE === 'practice' ? '' : 'none';
  if (shared.MODE === 'practice') renderDummyRows();
  if (!renderMenuMoves(id)) {
    preloadMoves(id).then(() => {
      if (el.classList.contains('on') && useBattleStore().curP1 === id) renderMenuMoves(id);
    });
  }
  if (hint) hint.textContent = shared.MODE === 'practice' ? '假人行为由前端注入按键实现，切换即时生效。' : '';
  el.classList.add('on');
}

function renderDummyRows() {
  const root = document.getElementById('bm-dummy');
  if (!root) return;
  root.innerHTML = '';
  for (const [v, t, d] of DUMMY_MODES) {
    const row = document.createElement('div');
    row.className = 'moverow';
    row.innerHTML = '<span>' + t + ' <span style="color:#6f7b8d;font-size:11px">' + d + '</span></span>';
    const chip = document.createElement('button');
    chip.className = 'chip' + (dummy.mode === v ? ' on' : '');
    chip.textContent = dummy.mode === v ? '当前' : '切换';
    chip.addEventListener('click', () => { dummy.mode = v; renderDummyRows(); });
    row.appendChild(chip);
    root.appendChild(row);
  }
}

/** 装配菜单事件 + 练习假人注入（旧 l.6263-6283） */
export function installBmenu() {
  const el = document.getElementById('bmenu');
  const btnMenu = document.getElementById('btn-menu');
  const bmClose = document.getElementById('bm-close');
  if (btnMenu) btnMenu.addEventListener('click', openBmenu);
  if (bmClose) bmClose.addEventListener('click', () => el.classList.remove('on'));
  if (el) el.addEventListener('click', (e) => { if (e.target === el) el.classList.remove('on'); });

  // 换人重打（旧 l.7221 口径）：带 ?mode= 重新加载 → 回选人屏重选角色。
  // 迁移漏项（2026-12-01 用户实报「点击没有效果」）：这个按钮一直没人挂监听。
  // ★ 2026-12-05 用户实锤（「第 2 关赢了点换人，看见的是第一关」）：关数不靠 URL 带——
  //   选人屏统一走 survival.survStageNow()（通道 → URL → 存档进度），存档 stage 就是
  //   本局关数。URL 里塞 stage 反而会残留：不刷页切到别的故事后把旧关数带过去。
  const btnChange = document.getElementById('btn-change');
  if (btnChange) btnChange.addEventListener('click', () => {
    const p = new URLSearchParams();
    p.set('mode', shared.MODE || 'versus');
    const q = new URLSearchParams(location.search);
    if (q.get('conn') === '1') {
      p.set('conn', '1');
      const conn = useConnStore();
      if (conn.sessionId) p.set('session', conn.sessionId);
    }
    location.href = location.pathname + '?' + p.toString();
  });

  // 练习假人驱动：JS 周期注入 P2 按键（引擎只读 ev.code，无需引擎配合）
  const st = useSettingsStore();
  setInterval(() => {
    if (!window.__tfEngineStarted || shared.MODE !== 'practice' || window.__tfMatchSettled) return;
    const k2 = st.keys.p2;
    const press = (act) => {
      const tok = k2[act]; const code = tok && INI2CODE[tok];
      if (!code) return;
      injectKey('keydown', code);
      setTimeout(() => injectKey('keyup', code), 90);
    };
    if (dummy.mode === 'jump' && Math.random() < 0.5) press('up');
    else if (dummy.mode === 'block') press(Math.random() < 0.5 ? 'right' : 'left');
    else if (dummy.mode === 'attack') {
      press(['a', 'b', 'c', 'x', 'y', 'z'][Math.floor(Math.random() * 6)]);
      if (Math.random() < 0.3) press(['up', 'down', 'left', 'right'][Math.floor(Math.random() * 4)]);
    }
  }, 420);
}
