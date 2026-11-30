// 开打主链（旧 beginMatch + startEngine 编排层平移）
// argv 构造 = buildEngineArgv（turns 摊命口径）；wasm 启动 = useEngine
import { shared } from '../state/shared.js';
import { useEngine } from './useEngine.js';
import { usePackStore } from '../stores/pack.js';
import { useBattleStore } from '../stores/battle.js';

/** buildEngineArgv（旧 l.6951-7001 原样）：turns 摊命 / 奇偶分边 / def 路径解析 */
export function buildEngineArgv(p1List, p2List, aiVal) {
  const MODE = shared.MODE;
  const pack = usePackStore();
  const q = new URLSearchParams(location.search);
  const kof = MODE === 'versus' || MODE === 'survival' || MODE === 'practice';
  const kofTeam = (list) => {
    const src = (list || []).filter(Boolean);
    if (!src.length) return src;
    const out = [];
    for (let i = 0; i < 3; i++) out.push(src[i % src.length]);
    return out;
  };
  const survList = (list) => (list || []).filter(Boolean).slice(0, 3);
  const P1 = kof ? (MODE === 'versus' ? kofTeam(p1List) : survList(p1List)) : (p1List || []);
  const P2 = kof ? (MODE === 'versus' ? kofTeam(p2List) : survList(p2List)) : (p2List || []);
  const N1 = ['1', '3', '5'], N2 = ['2', '4', '6'];
  function charDefPath(charId) {
    if (!charId) return charId;
    if (charId.indexOf('/') >= 0 || /\.def$/i.test(charId)) return charId;
    const defs = pack.packDefs || {};
    if (defs[charId]) return defs[charId];
    return 'chars/' + charId + '/' + charId + '.def';
  }
  const argv = ['ikemen', '-config', 'save/user-config.ini'];
  P1.forEach((c, i) => argv.push('-p' + N1[i], charDefPath(c), '-p' + N1[i] + '.ai', '0'));
  P2.forEach((c, i) => argv.push('-p' + N2[i], charDefPath(c), '-p' + N2[i] + '.ai', String(aiVal)));
  if (kof) argv.push('-tmode1', '2', '-tmode2', '2');
  else {
    if (P1.length > 1) argv.push('-tmode1', '1');
    if (P2.length > 1) argv.push('-tmode2', '1');
  }
  argv.push('-s', 'stages/kfm.def', '-loadmotif');
  if (q.get('time')) argv.push('-time', q.get('time'));
  if (q.get('rounds')) argv.push('-rounds', q.get('rounds'));
  return argv;
}

/** beginMatch：清信号 → argv → startEngine → 自愈链挂钩 → HUD 渲染 */
export async function beginMatch(p1List, p2List, aiVal) {
  const battle = useBattleStore();
  const pack = usePackStore();
  battle.settled = false;
  battle.rannScore = { 1: 0, 2: 0 };
  battle.curP1 = p1List[0];
  battle.curP2 = p2List[0] || p1List[0];

  const argv = buildEngineArgv(p1List, p2List, aiVal);
  window.__tfArgv = argv; // 探针观测点

  // HUD：头像条 + AI 徽章 + 技能条 + 菜单/换人工具条（旧 startEngine 的 render 连）
  const { renderFacebar, showAIBadge } = await import('./battleLayer.js');
  const { renderSkills } = await import('./useMoves.js');
  const { applyPad, setPadEngineStarted } = await import('./usePadJoy.js');
  const { setWatchdogEngineStarted } = await import('./useWatchdog.js');
  renderFacebar(battle.curP1, battle.curP2);
  showAIBadge(aiVal);
  setPadEngineStarted(true);
  setWatchdogEngineStarted(true); // fps/冻结看门狗 + engineGone 自愈链的启动闸（迁移漏项）
  window.__tfEngineStarted = true;   // 技能条点击判据
  renderSkills();
  applyPad();
  // 加载中遮罩（旧 l.7048-7049 口径）：进战斗加载 = 默认形态（进度条+强尼），
  // 二阶段（stage2 佐助）只在结算过渡用 —— 迁移漏项（2026-12-01 用户报「加载中界面没了」）
  const readyEl = document.getElementById('ready');
  if (readyEl) { readyEl.classList.remove('stage2'); readyEl.classList.add('on'); }
  const canvasEl = document.getElementById('ikemen-canvas');
  if (canvasEl) canvasEl.classList.add('on');
  const toolsEl = document.getElementById('tools');
  if (toolsEl) toolsEl.classList.add('on');
  // 开场键位提示（旧 l.7057-7064 口径：12s 后淡出，不长期压住引擎左上角）
  const hudEl = document.getElementById('hud');
  if (hudEl) {
    hudEl.classList.add('on');
    clearTimeout(beginMatch._hudT);
    beginMatch._hudT = setTimeout(() => hudEl.classList.remove('on'), 12000);
  }

  const { startEngine } = useEngine();
  const { run } = await startEngine(argv, {
    onProgress: (pct, text) => {
      const bar = document.getElementById('bar');
      const p = document.getElementById('pct');
      const st = document.getElementById('stage-text');
      if (bar) bar.style.width = pct + '%';
      if (p) p.textContent = Math.round(pct) + '%';
      if (st) st.textContent = text;
    },
  });

  // 引擎退出 → engineGone 自愈（旧 l.7120-7122 口径）
  run()
    .then(() => engineGone('引擎已退出'))
    .catch((e) => engineGone('引擎异常：' + (e && e.message || e)));

  return { argv, pack: pack.curDir };
}

/** 自愈重启（旧 engineGone 简版：结算等待交给后续接线，这里先做 reload） */
export function engineGone(why) {
  console.warn('[tf] engineGone:', why);
  window.__tfEngineGone = Date.now(); // 探针观测点
  const q = new URLSearchParams(location.search);
  if (!q.get('auto')) return; // 非直启路径：保留现场给人工处理
  setTimeout(() => location.reload(), 2200);
}
