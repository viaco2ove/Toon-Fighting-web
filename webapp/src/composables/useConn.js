// 故事联动组合式函数：connApi/probeConn/openStory/pickSession（旧 l.2403-2600 平移）
import { useConnStore } from '../stores/conn.js';

export function connApi(path, opt) {
  return (async () => {
    try {
      const r = await fetch(path, Object.assign({ signal: AbortSignal.timeout(8000) }, opt || {}));
      return await r.json();
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  })();
}

export async function probeConn() {
  const conn = useConnStore();
  const r = await connApi('/api/conn/status');
  conn.on = !!(r && r.ok && r.connected);
  conn.user = r && r.user ? r.user : null;
  conn.backendVersion = r && r.backendVersion ? r.backendVersion : '';
  // 主界面联动状态（绿点/文案）由 HomeScreen 响应式渲染 conn.on/user ——
  // 命令式写 DOM 会被 Vue 重渲染回滚（2026-11-30 联调实锤），这里只写 store。
  return conn.on;
}

export function fmtTime(ts) {
  if (!ts) return '';
  try { return new Date(Number(ts)).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
}

/** 会话列表拉取（openStory 的数据层；视图渲染走 StoryScreen 响应式） */
export async function fetchSessions() {
  const conn = useConnStore();
  const r = await connApi('/api/conn/sessions');
  if (!r || !r.ok || !Array.isArray(r.sessions)) return { ok: false, error: (r && r.error) || '未知错误' };
  conn.sessions = r.sessions;
  return { ok: true, sessions: r.sessions, cached: r.cached };
}
