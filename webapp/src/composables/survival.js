// 生存模式配置/编队/AI（旧 l.3791-4036 平移）：survival.json 驱动
import { shared } from '../state/shared.js';
import { useSurvStore } from '../stores/surv.js';
import { usePackStore } from '../stores/pack.js';
import { useSettingsStore } from '../stores/settings.js';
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

/** ★ 生存「当前关」唯一解析口径（2026-12-05 用户实锤根治）：
 *    survPick 内存通道（弹窗继续/重新开始的 SPA 链）→ URL stage（auto=1 直启 /
 *    同页重启链）→ **存档进度 stage** → 1。
 *  此前选人屏各处各自读「通道 / URL 否则 1」，一经过整页跳转（结算面板「选人」/
 *  「重新选人」、换人重打、重开 app）通道清空、URL 又没带 stage → 无脑回落第 1 关，
 *  存档写着第 6 关也从第 1 关打；赢一场还会把进度指针改写成 2。
 *  存档口径（survivalProgress.saveSurvProgress）：stage 恒为「下一关要打的关」
 *  （赢=+1、输=保留），所以直接拿来续关是对的；「重新开始」会把它写回 1。 */
export function survStageNow() {
  if (shared.survStage) return Number(shared.survStage) || 1;
  const u = Number(new URLSearchParams(location.search).get('stage') || 0);
  if (u >= 1) return u;
  let s = 0;
  try { const rec = useSurvStore().progress; s = rec ? Number(rec.stage) : 0; } catch { /* store 未就绪 */ }
  return s >= 1 ? s : 1;
}

/** 生存旁白（旧 l.3844 survNarr）：Boss 登场白优先 → stages 关卡白 → 默认池 */
export function survNarr(kind) {
  const c = survCfg();
  if (!c) return null;
  return pickAny(c.boss && c.boss[kind]) || pickAny(c.st && c.st[kind]) || pickN(c.dn[kind]) || null;
}

/** 关级旁白池（合并 Boss/stages/默认 三层，2026-12-05 用户需求「加载期 intro + 进场再显示一次、
 *  文案要不一样」用——一次洗牌取两条不重复）。 */
export function survNarrPool(kind) {
  const c = survCfg();
  if (!c) return [];
  const out = [];
  for (const x of [c.boss && c.boss[kind], c.st && c.st[kind], c.dn && c.dn[kind]]) {
    if (Array.isArray(x)) out.push(...x.filter(Boolean));
    else if (typeof x === 'string' && x) out.push(x);
  }
  return out;
}

/** 对战旁白池（mapping.versus 段数组；2026-12-05 两条不同文案用） */
export function vsNarrPool(kind) {
  const pack = usePackStore();
  const v = pack.mapping && pack.mapping.versus;
  const list = v && v[kind];
  return Array.isArray(list) ? list.filter(Boolean) : [];
}

/** 当前关合并配置：Boss（mini/mid/final）> stages["N"] > 默认旁白池（旧 l.3826） */
export function survCfg(stageOverride) {
  const surv = useSurvStore();
  const cfg = surv.cfg;
  if (!cfg) return null;
  // ★ 2026-12-03 实锤（手机 AI 闯关）：同页重启重抽对手时 URL 还是上一关的
  //   （restartEngineInPlace 里 survEnemies 在 replaceState 之前调用）→ 读旧 URL
  //   会把「下一关」的对手抽成「上一关」的 boss/编队（第 4 关刷出第 3 关 mini boss）。
  //   加 stageOverride 参数：重抽方在 replaceState 前就把目标关传进来。
  const stage = Number(stageOverride ?? survStageNow());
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

/** 生存关「原难度」（Boss.ai > aiCfg 递增，clamp [1,8]）—— 未乘用户难度系数 */
export function survBaseAi(stage) {
  const sc = survCfg();
  if (!sc) return Number(stage) > 0 ? 1 : 3;
  const stg = Number(stage) || sc.stage;
  if (sc.boss && Number.isFinite(Number(sc.boss.ai))) return clampAi(Number(sc.boss.ai));
  const aiCfg = sc.aiCfg || {};
  const start = Number(aiCfg.start ?? 1), step = Number(aiCfg.step ?? 1), max = Number(aiCfg.max ?? 8);
  return clampAi(start + step * (stg - 1), max);
}

/** 当前关原难度（= survBaseAi 当前关） */
export function survRawAiNow() {
  const sc = survCfg();
  return survBaseAi(sc ? sc.stage : 1);
}

/** 用户难度（1简单/3一般/6困难/8地狱）→ 困难系数（设计文档：简单0.3/一般0.5/困难1/地狱1.5） */
export const SURV_DIFF_MULT = { 1: 0.3, 3: 0.5, 6: 1, 8: 1.5 };

function userDiffMult() {
  const d = Number(useSettingsStore().battle?.difficulty) || 3;
  return SURV_DIFF_MULT[d] !== undefined ? SURV_DIFF_MULT[d] : 1;
}

/**
 * 最终传给引擎的 AI 等级 = 生存原难度 × 困难系数，clamp [1,8]
 * ★ 难度徽章显示的必须是这个值（徽章 = 实际传给引擎的值）。
 * 下限保底 1：aiLevel=0 在引擎里表示「该玩家由人类控制」，
 * 对手必须由 AI 接管；「弱」由决策层参数（aggression/攻击频率）实现，不靠 0。
 */
export function survAiAt(stage) {
  const base = survBaseAi(stage);
  return clampAi(base * userDiffMult());
}

/** 当前关最终 AI 等级（Boss.ai 同样要乘系数） */
export function survAiNow() {
  const sc = survCfg();
  return survAiAt(sc ? sc.stage : 1);
}

function clampAi(v, max = 8) {
  return Math.max(1, Math.min(Number(max) || 8, Math.round(v)));
}

/** 敌方编队（1~3 人依次上场）：boss.char/chars > stages.N.char/chars > pool 随机
 *
 *  ★ 2026-12-01 修复（用户实测：战斗里 P2 的名字/头像与选人屏看到的不一致）：
 *    随机编队必须**抽一次就锁定**。原来每次调用都重新随机，
 *    而调用方有三处（选人屏 panelData 的 computed、resolveSlots、autoStart），
 *    于是「选人屏显示 A → 开打实际打 B」—— 同一关显示三个不同角色。
 *    现在按 (关卡, 我方编队) 缓存首次抽中的结果，后续调用返回同一份。
 */
const ENEMY_CACHE = new Map();   // key → [{id}]

function enemyCacheKey(p1Ids, stageOverride) {
  // ★ stageOverride 同 survCfg：重抽发生在 URL replaceState 之前，读旧 URL 会跨关串缓存
  const stage = Number(stageOverride ?? survStageNow());
  return stage + '|' + (Array.isArray(p1Ids) ? p1Ids.join(',') : '');
}

/** 清空敌方编队缓存（换关/换编队/重打时调） */
export function resetSurvEnemiesCache() { ENEMY_CACHE.clear(); }

export function survEnemies(p1Ids, stageOverride) {
  // Boss / 关卡固定编队：本身就是确定的，直接返回（不走缓存）
  const sc = survCfg(stageOverride);
  if (sc && sc.boss) {
    const list = sc.boss.chars || (sc.boss.char ? [sc.boss.char] : []);
    if (list.length) return list.map((id) => ({ id }));
  }
  if (sc && sc.st) {
    const list = sc.st.chars || (sc.st.char ? [sc.st.char] : []);
    if (list.length) return list.map((id) => ({ id }));
  }
  // 随机编队：抽一次锁住
  const key = enemyCacheKey(p1Ids, stageOverride);
  const cached = ENEMY_CACHE.get(key);
  if (cached) return cached.map((e) => ({ id: e.id }));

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
    const team = picked.map((id) => ({ id }));
    ENEMY_CACHE.set(key, team);
    return team.map((e) => ({ id: e.id }));
  }
  // 无配置：纯随机兜底
  const all = packCharPool();
  const n = 1 + Math.floor(Math.random() * Math.min(3, all.length));
  const picked = [];
  while (picked.length < n && picked.length < all.length) {
    const c = pickN(all);
    if (c && !picked.includes(c)) picked.push(c);
  }
  const team = picked.map((id) => ({ id }));
  ENEMY_CACHE.set(key, team);
  return team.map((e) => ({ id: e.id }));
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

/** 局级文案统一入口（2026-12-06 加载台词/结算台词改成角色发言后三模式共用）：
 *  生存=survival.json（Boss/关卡白优先 → 默认池），对战/练习=mapping.versus */
export function matchNarr(kind) {
  return shared.MODE === 'survival' ? survNarr(kind) : vsNarr(kind);
}
export function matchNarrPool(kind) {
  return shared.MODE === 'survival' ? survNarrPool(kind) : vsNarrPool(kind);
}
