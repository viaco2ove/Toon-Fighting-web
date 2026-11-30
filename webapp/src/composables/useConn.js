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
  const dot = document.getElementById('home-conn-dot');
  const txt = document.getElementById('home-conn-text');
  if (dot) dot.className = 'dot ' + (conn.on ? 'on' : 'off');
  if (txt) txt.textContent = conn.on
    ? ('故事联动已连接' + (conn.user ? ' · ' + conn.user.name : ''))
    : '联动离线 · 可离线游玩';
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
