// 生存进度弹窗 store（旧 openSurvPick/closeSurvPick/survContinue/survRestart 平移）
// 交互口径：有进度 → 显示关卡/最佳/编队 + 继续跳 stage=N（编队带回）；
// 重新开始 → stage=1（best 保留）；取消 → 关弹窗不跳转
import { defineStore } from 'pinia';
import { survProgress, survStoryName, survStoryKey } from '../composables/survivalProgress.js';
import { useConnStore } from './conn.js';
import { usePackStore } from './pack.js';
import { useSurvStore } from './surv.js';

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
    /** 继续：回选人屏并带 stage/编队（不自动开打） */
    continue() {
      const conn = useConnStore();
      const rec = survProgress();
      if (!rec) { this.restart(); return; }
      const p = new URLSearchParams();
      p.set('mode', 'survival');
      p.set('stage', String(rec.stage));
      if (rec.pack) p.set('pack', rec.pack);
      if (rec.team && rec.team.length) {
        rec.team.slice(0, 3).forEach((c, i) => p.set(i ? 'p1' + String.fromCharCode(96 + i) : 'p1', c));
      }
      if (conn.sessionId && new URLSearchParams(location.search).get('conn') === '1') {
        p.set('conn', '1'); p.set('session', conn.sessionId);
      }
      location.href = location.pathname + '?' + p.toString();
    },
    /** 重新开始：进度回第 1 关（历史最佳保留） */
    restart() {
      const conn = useConnStore();
      const pack = usePackStore();
      const surv = useSurvStore();
      const key = survStoryKey();
      const cur = surv.read(key) || {};
      surv.write(key, { storyKey: key, storyName: survStoryName(), stage: 1, best: Number(cur.best || 0), team: [], pack: pack.curDir || cur.pack || '' });
      const p = new URLSearchParams();
      p.set('mode', 'survival');
      p.set('stage', '1');
      if (pack.curDir) p.set('pack', pack.curDir);
      if (conn.sessionId && new URLSearchParams(location.search).get('conn') === '1') {
        p.set('conn', '1'); p.set('session', conn.sessionId);
      }
      location.href = location.pathname + '?' + p.toString();
    },
    cancel() { this.close(); },
  },
});
