// MUGEN 指令编译与回放（从 useMoves.js 抽出，独立成模块以打断循环依赖）
// useMoves.js → useCombatCast.js → useMoves.js 会形成 ESM 循环，
// 循环下 combatCast 在模块初始化阶段拿不到 fireCommandTokens（TDZ），
// 且 Vite 打包时静态/动态混合导入会导致 tree-shake 断链（静默失效）。
// 所以把「指令编译 + 按键注入」单独成模块，两边都只依赖它。
import { INI2CODE, injectKey } from './usePadJoy.js';
import { useSettingsStore } from '../stores/settings.js';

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
