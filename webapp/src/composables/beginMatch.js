// 开打主链（旧 beginMatch + startEngine 编排层平移）
// argv 构造 = buildEngineArgv（turns 摊命口径）；wasm 启动 = useEngine
import { shared } from '../state/shared.js';
import { useEngine, teardownEngine } from './useEngine.js';
import { usePackStore } from '../stores/pack.js';
import { useBattleStore } from '../stores/battle.js';
import { useSettingsStore } from '../stores/settings.js';
// 静态导入（动态 import 在这里会被 Vite 内联到主 chunk，导出被 tree-shake 掉，
// 运行时拿到 undefined → 整个 beginMatch 的 await 链断在静默的 Promise rejection，
// 2026-12-01 实锤：看门狗启动闸一直没置位）
import { setWatchdogEngineStarted } from './useWatchdog.js';
import { engineGone as watchdogEngineGone } from './useWatchdog.js';
import { resetResultPolling } from './useCombatBridge.js';
// 全部静态导入：动态 import 在打包后可能被内联到主 chunk 而丢掉导出，
// 运行时拿到 undefined → await 链静默断掉（无异常、无日志，最难查的一类坑）
import { renderFacebar, showAIBadge } from './battleLayer.js';
import { renderSkills } from './useMoves.js';
import { preloadSpellImgs } from './useSkillFx.js';
import { applyPad, setPadEngineStarted } from './usePadJoy.js';

/** buildEngineArgv（旧 l.6951-7001 原样）：turns 摊命 / 奇偶分边 / def 路径解析
 *  p1Ai：P1 的 AI 难度。默认 0（P1 人控）；传 >0 则 P1 也由引擎 AI 接管（双 AI 对打）。
 *        引擎原生支持 -p1.ai（select_params.go 逐角色解析），无需改引擎。 */
export function buildEngineArgv(p1List, p2List, aiVal, p1Ai = 0) {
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
  // [P1-1 性能优化] quickvs 直启标记：引擎据此跳过 select.def 全角色/舞台 SFF 预载
  // （网页版永不展示引擎原生选人屏/主菜单；不传此标记引擎会白拉全部无关角色 SFF）
  argv.push('-tfquickvs', '1');
  const p1AiVal = Number(p1Ai) || 0;
  P1.forEach((c, i) => argv.push('-p' + N1[i], charDefPath(c), '-p' + N1[i] + '.ai', String(p1AiVal)));
  P2.forEach((c, i) => argv.push('-p' + N2[i], charDefPath(c), '-p' + N2[i] + '.ai', String(aiVal)));
  if (kof) argv.push('-tmode1', '2', '-tmode2', '2');
  else {
    if (P1.length > 1) argv.push('-tmode1', '1');
    if (P2.length > 1) argv.push('-tmode2', '1');
  }
  // [v3.7] AI 参数透传（settings「游戏玩法」）：四档作弊率/攻击欲望
  //   loadStart 参数 aiprofile=<c1>.<c3>.<c6>.<c8>/<d1>.<d3>.<d6>.<d8>
  //   main.lua f_commandLine 补进 loadStart → select_params 解析 → sys.tfCheat/tfAggr
  try {
    const ap = useSettingsStore().aiProfileArgv();  // v3.8.1 总是返回全档绝对值
    if (ap) argv.push('-aiprofile', ap);
  } catch { /* 设置不可用不影响开打 */ }
  argv.push('-s', 'stages/kfm.def');
  // [P3-1 性能优化] 快速开战：引擎开局直接跳过 Intro 等待（原生 introSkipCall 路径）
  try {
    if (useSettingsStore().battle.fastIntro) argv.push('-fastintro', '1');
  } catch { /* 设置不可用不影响开打 */ }
  if (q.get('time')) argv.push('-time', q.get('time'));
  if (q.get('rounds')) argv.push('-rounds', q.get('rounds'));
  return argv;
}

/** beginMatch：清信号 → argv → startEngine → 自愈链挂钩 → HUD 渲染 */
export async function beginMatch(p1List, p2List, aiVal, p1Ai = 0) {
  const battle = useBattleStore();
  const pack = usePackStore();
  // ★ 每局重写 user-config.ini overlay（2026-12-03）：boot 只注入一次，
  //   P2-lite 同页重启不 reload —— 会话内改过的键位/音量/分辨率/精灵平滑等
  //   设置若不在这里重写，下一局引擎（新 go.run 实例）读到的仍是 boot 时的旧 ini。
  //   ikemenMods.add 现在会同步内存 contents 表（vfs.js 同步修），重写即时可见。
  try {
    await window.ikemenMods.add('save/user-config.ini',
      new TextEncoder().encode(useSettingsStore().buildConfigIni()));
  } catch { /* 注入失败按 boot 时版本跑，别堵开打 */ }
  battle.settled = false;
  battle.rannScore = { 1: 0, 2: 0 };
  resetResultPolling(); // 轮询基线重置：上一场次的 tf-result.ini 不触发本局误结算
  battle.curP1 = p1List[0];
  battle.curP2 = p2List[0] || p1List[0];
  // ★ 2026-12-05 对战「局」旁白预生成（用户拍板：加载时后台生成）——curP1/curP2 落定后
  //   立刻并发 narrIntro/narrWin/narrLose 三请求（agent/smart 档），揭幕/结算直接取缓存。
  //   useSpeech 动态 import（此处静态导会成环：useSpeech←battleLayer←beginMatch 链）。
  //   同点：需求① 加载期 intro（#loadnarr 显示第 1 条，揭幕再显示第 2 条不同文案）；
  //   每局重置 intro pair 与回合发言缓存。
  try {
    window.__tfIntroPair = null;
    window.__tfRoundSpeech = null;
    import('./useSpeech.js').then(({ prefetchMatchNarr, showLoadingNarr }) => {
      prefetchMatchNarr();
      showLoadingNarr();
    });
  } catch { /* 预生成失败不影响开打 */ }
  // 本局编队快照：结算面板「继续挑战/下一局」按这个重打。
  // 选人屏开打时 URL 没有 p1/p2 参数，靠 URL 反查只会拿到空串（2026-12-01 bug2 根因）。
  battle.setRoster({
    mode: shared.MODE,
    ai: aiVal,
    p1: (p1List || []).slice(),
    p2: (p2List || []).slice(),
  });

  const argv = buildEngineArgv(p1List, p2List, aiVal, p1Ai);
  window.__tfArgv = argv; // 探针观测点

  // HUD：头像条 + AI 徽章 + 技能条 + 菜单/换人工具条（旧 startEngine 的 render 连）
  renderFacebar(battle.curP1, battle.curP2);
  showAIBadge(aiVal);
  setPadEngineStarted(true);
  setWatchdogEngineStarted(true); // fps/冻结看门狗 + engineGone 自愈链的启动闸（迁移漏项）
  window.__tfEngineStarted = true;   // 技能条点击判据
  renderSkills();
  // spells 法阵图标预热（26x26 PNG，异步解码）：
  // 不预热的话第一次出招时 Image 还没 complete → orb 球体整场没有图标
  preloadSpellImgs();
  applyPad();
  // 加载中遮罩（旧 l.7048-7049 口径）：进战斗加载 = 默认形态（进度条+强尼），
  // 二阶段（stage2 佐助）只在结算过渡用 —— 迁移漏项（2026-12-01 用户报「加载中界面没了」）
  const readyEl = document.getElementById('ready');
  if (readyEl) { readyEl.classList.remove('stage2'); readyEl.classList.add('on'); }
  // ★黑匣子：开局 + 挂加载留痕（caller=beginMatch；stage=本局生存关数，开打前已同步进 URL）
  import('./useBlackbox.js').then(({ bb }) => bb('readyOn', {
    caller: 'beginMatch', p1: p1List.join(','), p2: p2List.join(','), ai: aiVal, mode: location.search.slice(0, 80),
    stage: shared.MODE === 'survival' ? Number(new URLSearchParams(location.search).get('stage') || 0) : undefined,
  }));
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
  // ★ go 必须解构出来：run().then 里判 go.__tfManualExit（teardownEngine 打的
  //   主动回收标记）。漏解构 → 引擎正常退出时 ReferenceError: go is not defined
  //   → 误报「引擎异常」走自愈链 → 静默恢复与「下一局」重启撞车（2026-12-03 真机实锤）
  const { run, go } = await startEngine(argv, {
    onProgress: (pct, text) => {
      const bar = document.getElementById('bar');
      const p = document.getElementById('pct');
      const st = document.getElementById('stage-text');
      if (bar) bar.style.width = pct + '%';
      if (p) p.textContent = Math.round(pct) + '%';
      if (st) st.textContent = text;
    },
  });

  // 引擎退出 → engineGone 自愈（旧 l.7120-7122 口径：统一走完整版，
  // 写提示 + 1.2s 后 reload —— 旧版两档都有，Vue 版原来这个简化版在非 auto
  // 路径直接 return，引擎一退出就永久黑屏卡死，2026-12-01 用户实锤）
  window.__tfRunCalls = (window.__tfRunCalls || 0) + 1; // 探针观测点：run 调用次数（查 Instance expected）
  run()
    .then(() => {
      // [P2-lite] 主动回收的旧实例（teardownEngine 打标记）不算异常，不触发自愈链
      if (go.__tfManualExit) {
        console.log('[tf] 引擎实例已被主动回收（同页重启），跳过自愈链');
        return;
      }
      // ★ 2026-12-05 真机实锤：历史遗留的没被 teardown 杀掉的旧实例，自己打完
      //   os.Exit 时 run 也会 resolve——此刻 window.__tfGo 已是新实例，这个退出
      //   与当前局无关，绝不能拉自愈链（否则把正在打的局当成异常强行重开）。
      if (window.__tfGo && window.__tfGo !== go) {
        console.log('[tf] 旧引擎实例迟到退出（已被新局替换），跳过自愈链');
        return;
      }
      engineGone('引擎已退出');
    })
    .catch((e) => {
      if (go.__tfManualExit) {
        console.log('[tf] 引擎实例已被主动回收（同页重启），跳过自愈链');
        return;
      }
      if (window.__tfGo && window.__tfGo !== go) {
        console.log('[tf] 旧引擎实例迟到异常（已被新局替换），跳过自愈链');
        return;
      }
      window.__tfRunErr = (e && e.stack) || String(e); // 探针观测点：异常栈
      engineGone('引擎异常：' + (e && e.message || e));
    });

  return { argv, pack: pack.curDir };
}

/** 自愈重启：转发到 useWatchdog 的完整版（写 warn + 延迟 reload）
 *  —— 保留本文件导出名（旧引用点不变） */
export function engineGone(why) {
  console.warn('[tf] engineGone:', why);
  window.__tfEngineGone = Date.now(); // 探针观测点
  watchdogEngineGone(why);
}
