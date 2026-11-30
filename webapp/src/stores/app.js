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
    /** 选人屏【开始】→ 开打（SelectScreen.onFight 回调） */
    beginMatchFromSelect(rs) {
      import('../composables/beginMatch.js').then(({ beginMatch }) => {
        const battle = useBattleStore();
        battle.curP1 = rs.p1[0];
        battle.curP2 = rs.p2[0] || rs.p1[0];
        this.screen = 'battle';
        beginMatch(rs.p1, rs.p2, this.selDifficulty());
      });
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
    },
    /** 当前难度（选人屏下拉） */
    selDifficulty() {
      const el = document.getElementById('ai-sel');
      return el ? Number(el.value) || 3 : 3;
    },
  },
});
