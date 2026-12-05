// 应用屏路由 store：boot 流程按旧版 boot() 口径分发屏幕
// 旧版 index.html boot()（l.7223-7306）口径：
//   ?auto=1 → 直启引擎；?conn=1 → 自动开故事面板（带 mode= 时不弹，
//   否则故事面板盖在选人屏上）；?mode= 直达对应模式选人屏。
import { defineStore } from 'pinia';
import { shared } from '../state/shared.js';
import { usePackStore } from './pack.js';
import { useSurvStore } from './surv.js';
import { useSettingsStore } from './settings.js';
import { useConnStore } from './conn.js';
import { useBattleStore } from './battle.js';

const MODES = ['practice', 'versus', 'survival'];

export const useAppStore = defineStore('app', {
  state: () => ({
    /** 'boot' | 'home' | 'select' | 'story' | 'settings' | 'battle' */
    screen: 'boot',
    /** 故事面板视图：'list'（会话列表）| 'rostering'（角色实体绑定）——链路 B 入口区分用 */
    storyView: 'list',
    /** 加载屏文案 */
    bootText: '初始化',
  }),
  actions: {
    /** boot 主链（旧 l.7223-7306）：stores 装载 + ?mode= 直达 + 探针观测点 */
    async boot() {
      // ① stores 初始化（localStorage 恢复 + 资产集拉取）
      const settings = useSettingsStore(); settings.load();
      const pack = usePackStore(); await pack.load();
      const surv = useSurvStore(); surv.load();

      const q = new URLSearchParams(location.search);
      const m = q.get('mode');
      if (m && MODES.includes(m)) {
        shared.MODE = m;
        // ?pack= 直选资产集（旧版 l.1896 口径）
        const want = q.get('pack') || localStorage.getItem('toonfight:pack-v1');
        if (want) await pack.usePack(want);
        this.screen = 'select';
      } else {
        const want = q.get('pack') || localStorage.getItem('toonfight:pack-v1');
        if (want) await pack.usePack(want);
        this.screen = 'home';
      }
      this.bootText = '清单就绪';

      // ② 探针观测点（回归探针依赖，口径同旧版）
      window.__tfPackDir = () => pack.curDir;
      window.__tfConn = useConnStore();
    },
    /** 选人屏【开始】→ 开打（SelectScreen.onFight 回调）
     *  ★ 难度：对战/练习 = 用户难度直取；生存 = 生存原难度 × 困难系数（survAiAt）
     *  —— 徽章显示的就是这里传出去的值（= 引擎实际拿到的值） */
    beginMatchFromSelect(rs) {
      import('../composables/beginMatch.js').then(async ({ beginMatch }) => {
        const battle = useBattleStore();
        battle.curP1 = rs.p1[0];
        battle.curP2 = rs.p2[0] || rs.p1[0];
        this.screen = 'battle';
        let ai = this.selDifficulty();
        // ★ 2026-12-05 练习模式回归修复（12-01 51968bc 引入）：练习假人行为（站桩/跳跃/防守/
        //   自由攻击）由战斗菜单前端周期注入 P2 按键驱动，要求 P2=人控（ai=0）——引擎 AI（ai>0）
        //   走 sys.aiInput 随机按键，KeyboardEvent 注入进不了 AI 输入通道，站桩也会被引擎 AI
        //   乱打、三个假人行为全失效（用户实报「练习站桩但 P2 在攻击我」）。练习 P2 永远 ai=0，
        //   难度只在对战（直取）与生存（survAiAt）生效。
        if (shared.MODE === 'practice') ai = 0;
        if (shared.MODE === 'survival') {
          try {
            const { survAiAt, survStageNow } = await import('../composables/survival.js');
            // ★ 2026-12-05：关数走唯一口径 survStageNow（通道 → URL → 存档进度 → 1）。
            //   此前是「通道 → URL → 1」：弹窗「继续」以外的入口（结算「选人」/换人重打/
            //   重开 app）一整页跳转就回落第 1 关——存档写着第 6 关也从第 1 关打。
            const stage = survStageNow();
            ai = survAiAt(stage);
            // 本局关数同步进 URL（不刷新页面）：战斗期间按 URL 取关数的地方——结算
            // 记进度 / 换人重打 / 继续挑战兜底 / 台词按关——在不刷页开打这条链上才拿得到。
            // 漏了它 = 赢一场把存档进度按「第 1 关」改写成 2（真机实锤 6 → 2）。
            this.syncStageUrl(stage);
          } catch { /* 走用户难度兜底 */ }
        }
        shared.survStage = 0; // 一次性通道，用完即清
        // [v3.8] 生存 AI 闯关：P1 也交给引擎 AI（难度=settings.aiSurvival.level）
        let p1Ai = 0;
        if (shared.MODE === 'survival') {
          try {
            const { useSettingsStore } = await import('./settings.js');
            if (useSettingsStore().aiSurvival.on) p1Ai = useSettingsStore().aiSurvival.level;
          } catch { /* 设置不可用=人控 */ }
        }
        beginMatch(rs.p1, rs.p2, ai, p1Ai);
      });
    },
    /** 把本局生存关数写进地址栏（replaceState，不刷新）：只动 stage，其余参数原样保留 */
    syncStageUrl(stage) {
      try {
        const q = new URLSearchParams(location.search);
        if (q.get('stage') === String(stage)) return;
        q.set('stage', String(stage));
        history.replaceState(null, '', location.pathname + '?' + q.toString());
      } catch { /* 地址栏不可写时按旧口径 */ }
    },
    /** 主界面模式按钮 / 顶栏页签 → 进选人屏（生存有进度先弹窗） */
    enterMode(mode) {
      if (mode === 'survival') {
        // 入口统一走 enterSurvival：有进度弹 #survpick，无进度直接进
        import('../composables/survivalProgress.js').then(({ survProgress }) => {
          if (survProgress()) {
            import('./survPick.js').then(({ useSurvPickStore }) => useSurvPickStore().open());
            return;
          }
          this.toSelect(mode);
        });
        return;
      }
      this.toSelect(mode);
    },
    toSelect(mode) {
      shared.MODE = mode;
      // 选人屏状态机同步（迁移漏项 2026-11-30 实锤）：sel.mode 不同步的话
      // survival 分支（ok1 直跳 phase3 / p2 锁死系统随机）全部失效，
      // 卡在 phase2 等对方选人 —— 旧版 openSelect 里 MODE/mode 是同步的
      import('./select.js').then(({ useSelectStore }) => useSelectStore().reset(mode));
      this.screen = 'select';
      import('../composables/useSelectLogic.js').then(({ buildPool }) => buildPool());
      // 生存模式预载 survival.json（旧 l.4183：Boss/旁白/敌人池，缺了 survEnemies 走随机兜底）
      if (mode === 'survival') {
        import('../composables/survival.js').then(({ preloadSurvival }) => preloadSurvival());
      }
    },
    /** 故事面板（openStory 命令式链已废弃）：view=list 会话列表 | rostering 角色绑定 */
    async openStory(view = 'list') {
      this.storyView = view;
      this.screen = 'story';
      const conn = useConnStore();
      // 会话列表拉取（旧 openStory 数据层）；conn.sessions 默认 null 要判空
      if (!conn.sessions || !conn.sessions.length) {
        const { probeConn, fetchSessions } = await import('../composables/useConn.js');
        if (!conn.on) await probeConn();
        if (conn.on) {
          conn.statusText = '拉取会话列表…'; conn.statusCls = 'hint';
          const r = await fetchSessions();
          conn.statusText = r.ok
            ? '联动服务已连接 · ' + r.sessions.length + ' 个会话' + (r.cached ? '（缓存）' : '')
            : '会话列表拉取失败：' + r.error;
          conn.statusCls = r.ok ? 'hint ok' : 'hint err';
        } else {
          conn.statusText = '联动服务未连接，无法拉取会话。'; conn.statusCls = 'hint err';
        }
      }
      // 绑定入口：已有会话则直接进绑定视图；没有则留列表让用户选
      if (view === 'rostering' && conn.sessionId && conn.sessions && conn.sessions.some((s) => s.sessionId === conn.sessionId)) {
        const { pickSession } = await import('../composables/useStory.js');
        await pickSession(conn.sessionId, { roster: true, keepOpen: true });
      }
    },
    /** 会话卡点击 → 读会话 → 进绑定视图（旧 pickSession 口径，视图切换走 store） */
    async pickSessionById(sid) {
      const { pickSession } = await import('../composables/useStory.js');
      await pickSession(sid, { roster: false, keepOpen: true });
      this.storyView = 'rostering';
    },
    /** 刷新后恢复上次选中的故事会话（旧 l.2499 restoreLastSession，boot 必跑）：
     *  拉会话列表 → pickSession 选回同一个 session，主界面直接显示绑定好的角色，不弹面板 */
    async restoreLastSession() {
      const conn = useConnStore();
      if (!conn.on) return;
      const last = conn.loadLastSession();
      if (!last || !last.sessionId) return;
      if (conn.sessionId === last.sessionId) return;
      if (!conn.sessions || !conn.sessions.length) {
        const { fetchSessions } = await import('../composables/useConn.js');
        const r = await fetchSessions();
        if (!r.ok) return;
      }
      if (!(conn.sessions || []).some((s) => s.sessionId === last.sessionId)) return; // 会话已不存在
      const { pickSession } = await import('../composables/useStory.js');
      await pickSession(last.sessionId, { roster: false, keepOpen: true });
    },
    /** 当前难度（选人屏下拉） */
    selDifficulty() {
      const el = document.getElementById('ai-sel');
      return el ? Number(el.value) || 3 : 3;
    },
  },
});
