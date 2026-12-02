// 生存进度弹窗 store（旧 openSurvPick/closeSurvPick/survContinue/survRestart 平移）
// 交互口径：有进度 → 显示关卡/最佳/编队 + 继续回 stage=N（编队由选人屏预填）；
// 重新开始 → stage=1（best 保留）；取消 → 关弹窗不跳转
// 2026-12-02 SPA 化（C5 预热配套）：continue/restart 不再 location.href reload——
// reload 会把 C5 的 wasm 预热产物一起清掉（用户点弹窗的主链路断预热）。
// 改为 SPA 内切到选人屏，stage 经 shared.survStage 内存通道传递。
import { defineStore } from 'pinia';
import { survProgress, survStoryName, survStoryKey } from '../composables/survivalProgress.js';
import { useConnStore } from './conn.js';
import { usePackStore } from './pack.js';
import { useSurvStore } from './surv.js';
import { shared } from '../state/shared.js';
import { useAppStore } from './app.js';

export const useSurvPickStore = defineStore('survpick', {
  state: () => ({
    on: false,
    sub: '—',
    hasProgress: false,
  }),
  actions: {
    /** 入口弹窗（有进度显示编队/最佳；无进度提示直接开始） */
    open() {
      const pack = usePackStore();
      const rec = survProgress();
      const nm = (rec && rec.storyName) || survStoryName();
      if (rec) {
        const bits = [];
        if (nm) bits.push('「' + nm + '」');
        bits.push('下一关：第 ' + rec.stage + ' 关');
        if (rec.best) bits.push('历史最佳 ' + rec.best + ' 关');
        if (rec.team && rec.team.length) bits.push('原编队 ' + rec.team.length + ' 人');
        this.sub = bits.join(' · ') + '<br>接着上次的进度，还是从头开始？';
        this.hasProgress = true;
        window.__tfSurvPick = rec;   // 探针观测点
      } else {
        this.sub = (nm ? '「' + nm + '」' : '') + '尚无生存进度，直接从第 1 关开始。';
        this.hasProgress = false;
        window.__tfSurvPick = null;
      }
      this.on = true;
    },
    close() {
      this.on = false;
      window.__tfSurvPick = undefined;
    },
    /** 继续：SPA 回选人屏，stage 经 shared.survStage 传给开打难度（编队由选人屏预填） */
    continue() {
      const rec = survProgress();
      if (!rec) { this.restart(); return; }
      this.close();
      const app = useAppStore();
      shared.survStage = Number(rec.stage) || 1;
      app.toSelect('survival');
    },
    /** 重新开始：进度回第 1 关（历史最佳保留），SPA 进选人屏 */
    restart() {
      const pack = usePackStore();
      const surv = useSurvStore();
      const key = survStoryKey();
      const cur = surv.read(key) || {};
      surv.write(key, { storyKey: key, storyName: survStoryName(), stage: 1, best: Number(cur.best || 0), team: [], pack: pack.curDir || cur.pack || '' });
      this.close();
      const app = useAppStore();
      shared.survStage = 1;
      app.toSelect('survival');
    },
    cancel() { this.close(); },
  },
});
