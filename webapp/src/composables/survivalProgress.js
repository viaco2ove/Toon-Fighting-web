// 生存模式入口链组合式函数（旧 index.html l.3844-4036 完整平移）：
// 进度读写 / survAiAt 乘法系数 / 弹窗 / 继续 / 重新开始 —— 口径原样
import { useSurvStore } from '../stores/surv.js';
import { useConnStore } from '../stores/conn.js';
import { usePackStore } from '../stores/pack.js';
import { useSettingsStore } from '../stores/settings.js';
import { useSelectStore } from '../stores/select.js';
// ★ 最终 AI 等级唯一真相来源在 survival.js（含 boss.ai / aiCfg / 困难系数），
//   这里静态转发，保持同名 API，避免两份实现漂移。
import { survAiAt, survAiNow } from './survival.js';

export { survAiAt, survAiNow };

/** 当前故事分片 key（探针口径：会话优先/资产集兜底/default） */
export function survStoryKey() {
  const conn = useConnStore();
  const pack = usePackStore();
  if (conn.sessionId) return 's:' + conn.sessionId;
  if (pack.cur && pack.cur.dir) return 'p:' + pack.cur.dir;
  return 'default';
}

export function survStoryName() {
  const conn = useConnStore();
  const pack = usePackStore();
  return conn.storyName || (pack.cur && pack.cur.name) || '';
}

/** 进度记录：stage < 2 不值得「继续」（旧 l.3919 口径） */
export function survProgress() {
  const surv = useSurvStore();
  const rec = surv.read(survStoryKey());
  if (!rec || !rec.stage || rec.stage < 2) return null;
  return rec;
}

/** 记录进度（beginMatch 认起点 / 胜利 +1） */
export function saveSurvProgress(stage, won) {
  const surv = useSurvStore();
  const pack = usePackStore();
  const key = survStoryKey();
  const cur = surv.read(key) || {};
  const sel = useSelectStore();
  const team = sel.slots.p1.filter(Boolean).map((k) => (poolById(k) || { id: k }).id);
  surv.write(key, {
    storyKey: key,
    storyName: survStoryName(),
    stage: won ? stage : (Number(cur.stage || 0) >= stage ? Number(cur.stage) : stage),
    best: Math.max(Number(cur.best || 0), won ? stage : 0),
    team: team.length ? team : (cur.team || []),
    pack: pack.curDir || cur.pack || '',
  });
}

function poolById(k) {
  const sel = useSelectStore();
  return sel.pool.find((e) => e.key === k) || null;
}
