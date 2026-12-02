// boot 主链（旧 index.html l.7223-7306 原样平移）：
// user-config.ini 注入 → 资产集挂载 → VFS init → auto=1 直启 / 主界面分发
import { useAppStore } from '../stores/app.js';
import { useSettingsStore } from '../stores/settings.js';
import { usePackStore } from '../stores/pack.js';
import { useSurvStore } from '../stores/surv.js';
import { useConnStore } from '../stores/conn.js';
import { shared } from '../state/shared.js';

const MODES = ['practice', 'versus', 'survival'];

/** boot 进度条（#boot .bar/.pct/#stage-text）—— 旧 progress() 口径 */
export function bootProgress(pct, text) {
  const bar = document.getElementById('bar');
  const p = document.getElementById('pct');
  const st = document.getElementById('stage-text');
  if (bar) bar.style.width = pct + '%';
  if (p) p.textContent = Math.round(pct) + '%';
  if (st) st.textContent = text || '';
}

export async function boot() {
  const app = useAppStore();
  const settings = useSettingsStore();
  const pack = usePackStore();
  const surv = useSurvStore();
  const q = new URLSearchParams(location.search);

  try {
    // [toon-vue] dist 页在 /dist/ 下，vfs.js 兜底层相对路径要指回站点根
    if (location.pathname.includes('/dist/')) globalThis.__tfVfsBase = '/ikemen-fs/file/';
    settings.load();
    surv.load();

    // ① 设置注入（必须在 ikemenVfsInit 之前 —— overlay 在其内部装载）
    try {
      await window.ikemenMods.add('save/user-config.ini',
        new TextEncoder().encode(settings.buildConfigIni()));
    } catch (e) {
      console.warn('[settings] user-config.ini 注入失败，本次按引擎默认配置启动', e);
    }

    // ② 资产集挂载（零拷贝，引擎启动会立刻读 select.def/角色包）
    await pack.load();
    const want0 = q.get('pack') || localStorage.getItem('toonfight:pack-v1') || '';
    if (want0) {
      bootProgress(1, '挂载资产集');
      const found = pack.list.find((x) => x.dir === want0 || x.id === want0);
      if (found) await pack.usePack(found.dir);
    }

    // ③ VFS 初始化（预载 main.lua + config）
    bootProgress(2, '浏览资源清单');
    let vfsDone = false;
    const n = await window.ikemenVfsInit('/ikemen-fs/manifest.json', [
      'external/script/main.lua',
      'save/config.json',
    ], (got, total) => {
      if (vfsDone) return;
      bootProgress(2 + 26 * Math.min(1, got / (total || 1)),
        `预载资源 ${(got / 1e6).toFixed(1)} / ${((total || 0) / 1e6).toFixed(0)} MB`);
    });
    vfsDone = true;
    bootProgress(30, `清单就绪（${n} 个文件）`);

    // ④ 探针观测点 + 联动探测 + 恢复上次故事会话
    // [P0-4 性能优化] auto=1 直启（续关/重打/静默恢复）不串行死等后端 HTTP 探测：
    // 先把联动探测放到后台并发跑，同时立即进入 autoStart 启动引擎（若 URL 显式带 ?pack= 已在步骤 ② 挂载完毕）；
    // 非 auto 路径（主界面/选人屏）仍 await 保证故事角色池就绪再展屏。
    window.__tfPackDir = () => pack.curDir;
    window.__tfConn = useConnStore();
    const { probeConn } = await import('./useConn.js');
    const connReady = probeConn().then(() => app.restoreLastSession()).catch((e) => {
      console.warn('[boot] 会话恢复失败', e);
    });
    if (q.get('auto') === '1') {
      app.screen = 'battle';
      // 若本次无 URL 显式 pack 且缓存还没挂包，等极短超时（800ms）尝试拿会话，超时立刻开打不阻塞
      await Promise.race([connReady, new Promise((r) => setTimeout(r, 800))]);
      const explicitPack = q.get('pack');
      if (explicitPack && pack.curDir !== explicitPack) {
        const found = pack.list.find((x) => x.dir === explicitPack || x.id === explicitPack);
        if (found) await pack.usePack(found.dir);
      }
      await autoStart(q);
      return;
    }
    await connReady;
    // 若 URL 显式指定 ?pack=，仍以 URL 参数为准（不破坏定向资产集探针）
    const explicitPack = q.get('pack');
    if (explicitPack && pack.curDir !== explicitPack) {
      const found = pack.list.find((x) => x.dir === explicitPack || x.id === explicitPack);
      if (found) await pack.usePack(found.dir);
    }

    // ⑤ 屏幕分发：?mode= 选人 / 主界面
    const m = q.get('mode');
    if (m && MODES.includes(m)) {
      shared.MODE = m;
      // 选人屏状态机同步（同 toSelect 的迁移漏项）：?mode=survival 直达时
      // sel.mode 也要跟上，否则 ok1 后卡 phase2
      const { useSelectStore } = await import('../stores/select.js');
      useSelectStore().reset(m);
      app.screen = 'select';
      if (m === 'survival') {
        const { preloadSurvival } = await import('./survival.js');
        await preloadSurvival();
      }
      const { buildPool } = await import('./useSelectLogic.js');
      buildPool();
    } else {
      app.screen = 'home';
    }

    // 收起加载屏（旧 l.7288：bootEl.classList.add('done')）
    const bootEl = document.getElementById('boot');
    if (bootEl) bootEl.classList.add('done');
  } catch (e) {
    console.error('[boot] 异常', e);
    const err = document.getElementById('err');
    if (err) err.textContent = '启动失败：' + (e && e.message || e);
  }
}

/** ?auto=1 直启（旧 l.7259-7285 口径）：生存续关编队恢复 / 普通 p1/p2 直启 */
async function autoStart(q) {
  const pack = usePackStore();
  const a = q.get('ai');
  // 旧版 MODE 在顶层按 q 解析（auto 分支也在其后）——这里补上，否则
  // ?auto=1&mode=practice 的 bmenu 假人区/难度口径全落到 versus 默认
  const m = q.get('mode');
  if (m && MODES.includes(m)) shared.MODE = m;
  const MODE = shared.MODE;
  const { beginMatch } = await import('./beginMatch.js');
  if (MODE === 'survival') {
    const team = [q.get('p1'), q.get('p1a'), q.get('p1b')].filter(Boolean);
    const team2 = [q.get('p2'), q.get('p2a'), q.get('p2b')].filter(Boolean);
    const { preloadSurvival, survEnemies, survAiNow } = await import('./survival.js');
    await preloadSurvival();
    const p1 = team.length ? team : ['Lin'];
    // 继续挑战本关会带 p2（保持原对手不重抽）；下一关续关不带 p2（按新关卡抽对手）
    const p2 = team2.length ? team2 : survEnemies(p1).map((e) => e.id);
    const ai = a === null ? survAiNow() : Number(a);
    // [v3.8] 生存 AI 闯关：勾选时 P1 也交给 AI（难度=settings.aiSurvival.level）
    let p1Ai = 0;
    try {
      const { useSettingsStore } = await import('../stores/settings.js');
      if (useSettingsStore().aiSurvival.on) p1Ai = useSettingsStore().aiSurvival.level;
    } catch { /* 设置不可用=人控 */ }
    await beginMatch(p1, p2, ai, p1Ai);
    return;
  }
  // 对战/练习：编队可能 1~3 人（p1/p1a/p1b + p2/p2a/p2b）
  // —— 漏读 a/b 段会让「3v3 重打」退化成 1v1（2026-12-01 bug2 修复）
  const team1 = [q.get('p1'), q.get('p1a'), q.get('p1b')].filter(Boolean);
  const team2 = [q.get('p2'), q.get('p2a'), q.get('p2b')].filter(Boolean);
  const p1 = team1.length ? team1 : ['Lin'];
  const p2 = team2.length ? team2 : ['Hinako'];
  // ?ai1= 为 P1 的 AI 难度（默认 0 = P1 人控）；供「双 AI 对打」难度实测用。
  const a1 = q.get('ai1');
  await beginMatch(p1, p2, a === null ? 0 : Number(a), a1 === null ? 0 : Number(a1));
}
