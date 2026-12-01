// 生存模式配置/编队/AI（旧 l.3791-4036 平移）：survival.json 驱动
import { shared } from '../state/shared.js';
import { useSurvStore } from '../stores/surv.js';
import { usePackStore } from '../stores/pack.js';
import { packCharPool } from './useSelectLogic.js';

let survCfgPromise = null;

/** survival.json 预载（在途 Promise 缓存，防「已加载但还在飞」空配置——旧 l.3804 实锤注释） */
export async function preloadSurvival() {
  if (shared.MODE !== 'survival') return null;
  if (!(window.FFDecode && window.FFDecode.fetchPackText)) return null;
  const surv = useSurvStore();
  if (survCfgPromise) return survCfgPromise;
  surv.cfgLoaded = true;
  const pack = usePackStore();
  const dir = pack.curDir;
  if (!dir) return null;
  survCfgPromise = (async () => {
    try { surv.cfg = JSON.parse(await window.FFDecode.fetchPackText(dir, 'survival.json')); }
    catch { surv.cfg = null; }
    surv.oppTeam = null; surv.oppTeamKey = null; // 清敌方编队缓存（旧 l.3816）
    return surv.cfg;
  })();
  return survCfgPromise;
}

const pickN = (arr) => Array.isArray(arr) && arr.length ? arr[Math.floor(Math.random() * arr.length)] : null;
const pickAny = (v) => Array.isArray(v) ? pickN(v) : (v || null);

/** 生存旁白（旧 l.3844 survNarr）：Boss 登场白优先 → stages 关卡白 → 默认池 */
export function survNarr(kind) {
  const c = survCfg();
  if (!c) return null;
  return pickAny(c.boss && c.boss[kind]) || pickAny(c.st && c.st[kind]) || pickN(c.dn[kind]) || null;
}

/** 当前关合并配置：Boss（mini/mid/final）> stages["N"] > 默认旁白池（旧 l.3826） */
export function survCfg() {
  const surv = useSurvStore();
  const cfg = surv.cfg;
  if (!cfg) return null;
  const stage = Number(new URLSearchParams(location.search).get('stage') || 1);
  const bosses = cfg.bosses || {};
  let boss = null;
  for (const k of ['mini', 'mid', 'final']) {
    const b = bosses[k];
    if (b && Number(b.stage) === stage) boss = { rank: k, stage, char: b.char, chars: b.chars, title: b.title || '', ai: b.ai, intro: b.intro, win: b.win, lose: b.lose };
  }
  const st = (cfg.stages && cfg.stages[String(stage)]) || null;
  const dn = cfg.defaultNarration || {};
  return {
    stage, boss, st, dn,
    aiCfg: cfg.ai || null,
    pool: Array.isArray(cfg.pool) && cfg.pool.length ? cfg.pool : null,
    rounds: cfg.rounds,
  };
}

/** 当前关 AI 等级（Boss.ai > aiCfg 递增，clamp [1,8]） */
export function survAiNow() {
  const sc = survCfg();
  if (!sc) return 3;
  if (sc.boss && Number.isFinite(Number(sc.boss.ai))) return clampAi(Number(sc.boss.ai));
  const aiCfg = sc.aiCfg || {};
  const start = Number(aiCfg.start ?? 1), step = Number(aiCfg.step ?? 1), max = Number(aiCfg.max ?? 8);
  return clampAi(start + step * (sc.stage - 1), max);
}

function clampAi(v, max = 8) {
  return Math.max(1, Math.min(Number(max) || 8, Math.round(v)));
}

/** 敌方编队（1~3 人依次上场）：boss.char/chars > stages.N.char/chars > pool 随机 */
export function survEnemies(p1Ids) {
  const sc = survCfg();
  if (sc && sc.boss) {
    const list = sc.boss.chars || (sc.boss.char ? [sc.boss.char] : []);
    if (list.length) return list.map((id) => ({ id }));
  }
  if (sc && sc.st) {
    const list = sc.st.chars || (sc.st.char ? [sc.st.char] : []);
    if (list.length) return list.map((id) => ({ id }));
  }
  const surv = useSurvStore();
  const pool = (sc && sc.pool) || [];
  if (pool.length) {
    const n = 1 + Math.floor(Math.random() * Math.min(3, pool.length));
    const picked = [];
    while (picked.length < n) {
      const c = pickN(pool);
      if (!c) break;
      if (!picked.includes(c)) picked.push(c);
      if (picked.length >= pool.length) break;
    }
    return picked.map((id) => ({ id }));
  }
  // 无配置：纯随机兜底
  const all = packCharPool();
  const n = 1 + Math.floor(Math.random() * Math.min(3, all.length));
  const picked = [];
  while (picked.length < n && picked.length < all.length) {
    const c = pickN(all);
    if (c && !picked.includes(c)) picked.push(c);
  }
  return picked.map((id) => ({ id }));
}


/** 对战/练习旁白（2026-12-01 新增）：mapping.json 的 versus 段，结构同 survival.json defaultNarration */
export function vsNarr(kind) {
  const pack = usePackStore();
  const v = pack.mapping && pack.mapping.versus;
  if (!v) return null;
  const list = v[kind];
  if (!Array.isArray(list) || !list.length) return null;
  return list[Math.floor(Math.random() * list.length)];
}
