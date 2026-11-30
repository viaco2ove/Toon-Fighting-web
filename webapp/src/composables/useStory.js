// 故事联动链（旧 index.html l.2589-3049 平移）：
// roster 组装（默认绑定/实体去重/主角占位）+ pickSession 串行队列 + 绑定编辑器 + 保存/恢复
import { useConnStore } from '../stores/conn.js';
import { usePackStore } from '../stores/pack.js';
import { connApi, probeConn, fetchSessions } from './useConn.js';
import { packCharPool } from './useSelectLogic.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 资产集 roster.json 条目按名字索引 */
export function packRosterByName() {
  const pack = usePackStore();
  const m = new Map();
  if (pack.roster && Array.isArray(pack.roster.chars)) {
    for (const r of pack.roster.chars) if (r && r.name) m.set(r.name, r);
  }
  return m;
}

/** 默认绑定：roster.json defCharacterAssets → char.json → null（随机） */
export function defaultCharIdFor(name) {
  const pack = usePackStore();
  const pr = packRosterByName().get(name);
  const want = (pr && pr.defCharacterAssets) || null;
  if (want && packCharPool().includes(want)) return want;
  return null;
}

function randomCharId(avoid) {
  const pool = packCharPool().filter((id) =>
    !avoid || (Array.isArray(avoid) ? !avoid.includes(id) : id !== avoid));
  const FALLBACK = ['Lin', 'Hinako', "K'", 'Rugal2nd', 'Leona'];
  if (!pool.length) return FALLBACK[Math.floor(Math.random() * FALLBACK.length)] || '';
  return pool[Math.floor(Math.random() * pool.length)];
}

function charMetaOf(id) {
  const pack = usePackStore();
  return (pack.charMeta && pack.charMeta[id]) || null;
}
function keyframeModeOf(id) {
  const m = charMetaOf(id);
  const v = m && String(m.keyframeMode || '').toLowerCase();
  return v === 'some' || v === 'merge' || v === 'all' ? v : 'none';
}

/** 存档迁移：融合包按名字显式指定（userSet 手动改绑保留）——2026-11-29 口径 */
const FUSION_BIND = {
  '林羽': 'LinYuKFM', '苏晚晴': 'SuWanqingKFM', '林悦': 'LinYueKFM',
  '老雷': 'LaoLeiKFM', '裁判': 'CaipanKFM', '白术': 'BaishuKFM',
  '江浩': 'JiangHaoKFM', '甄选使': 'ZhenXuanshiKFM',
  '小铃铛': 'XiaoLingdangKFM', '陈阿姨': 'ChenAyiKFM', '赵大川': 'ZhaoDachuanKFM',
};
function migrateSavedCharId(name, savedCharId, s) {
  const pool = packCharPool();
  const fusionId = FUSION_BIND[name];
  if (fusionId && pool.includes(fusionId) && !(s && s.userSet)) return fusionId;
  const defId = defaultCharIdFor(name);
  if (!defId || !savedCharId || savedCharId === defId) return savedCharId;
  if (!pool.includes(savedCharId) || !pool.includes(defId)) return savedCharId;
  const defMeta = charMetaOf(defId);
  if (defMeta && defMeta.variantOf === savedCharId) return defId;
  const savedMeta = charMetaOf(savedCharId);
  if (savedMeta && savedMeta.variantOf === defId) return savedCharId;
  return savedCharId;
}

/** 组装 roster（旧 composeRoster 原样：默认绑定 + 实体两轮去重 + 主角占 p1） */
export function composeRoster(chars, saved) {
  const pack = usePackStore();
  const savedMap = new Map(((saved && saved.storyChars) || []).map((c) => [c.name, c]));
  const packRoster = packRosterByName();
  const professionFor = (name, s) => {
    if (s && s.profession) return s.profession;
    if (pack.roster && Array.isArray(pack.roster.chars)) {
      const hit = pack.roster.chars.find((r) => r && r.name === name);
      if (hit) return hit.profession || '';
    }
    if (pack.mapping && Array.isArray(pack.mapping.rosterProfessions)) {
      const hit = pack.mapping.rosterProfessions.find((r) => r && r.name === name);
      if (hit) return hit.profession || '';
    }
    return '';
  };
  const out = chars.map((c, i) => {
    const s = savedMap.get(c.name);
    const pr = packRoster.get(c.name);
    const fallbackSide = i === 0 ? 'p1' : (i === 1 ? 'p2' : 'bench');
    const defId = defaultCharIdFor(c.name);
    const savedId = s ? migrateSavedCharId(c.name, s.charId, s) : null;
    const charId = (savedId && packCharPool().includes(savedId)) ? savedId
                 : (defId || randomCharId());
    const meta = charMetaOf(charId);
    return {
      name: c.name,
      roleType: (pr && pr.roleType) || c.roleType || (meta && meta.roleType) || 'npc',
      side: s ? s.side : fallbackSide,
      charId,
      profession: professionFor(c.name, s) || (pr && pr.profession) ||
                  (meta && meta.profession) || c.profession || '',
      avatarPath: c.avatarPath || (s && s.avatarPath) || (pr && pr.avatarPath) || '',
      description: c.description || (pr && pr.desc) || (pr && pr.description) || '',
      keyframeMode: keyframeModeOf(charId),
      win: s ? Number(s.win || 0) : 0,
      lose: s ? Number(s.lose || 0) : 0,
      userSet: !!(s && s.userSet),
    };
  });
  // 资产集 roster.json 声明但后端角色表没有的角色也进池
  for (const [name, pr] of packRoster) {
    if (out.some((c) => c.name === name)) continue;
    const defId = defaultCharIdFor(name);
    const charId = defId || randomCharId();
    const meta = charMetaOf(charId);
    out.push({
      name, roleType: (pr && pr.roleType) || 'npc', side: 'bench', charId,
      profession: (pr && pr.profession) || (meta && meta.profession) || '',
      avatarPath: (pr && pr.avatarPath) || '',
      description: (pr && pr.desc) || (pr && pr.description) || '',
      keyframeMode: keyframeModeOf(charId), win: 0, lose: 0,
    });
  }
  // —— 实体占用去重（两轮）——
  const used = new Set();
  const decided = new Set();
  for (const c of out) {
    const defId = defaultCharIdFor(c.name);
    if (c.userSet || (defId && c.charId === defId)) { used.add(c.charId); decided.add(c.name); }
  }
  for (const c of out) {
    if (decided.has(c.name)) continue;
    const defId = defaultCharIdFor(c.name);
    const id = (defId && !used.has(defId)) ? defId
             : (!used.has(c.charId) ? c.charId : randomCharId([...used]));
    c.charId = id;
    used.add(id);
    decided.add(c.name);
  }
  for (const c of out) c.keyframeMode = keyframeModeOf(c.charId);
  if (out.length && !out.some((c) => c.side === 'p1')) out[0].side = 'p1';
  if (!out.some((c) => c.side === 'p2') && out.length > 1) {
    const cand = out.find((c) => c.side !== 'p1');
    if (cand) cand.side = 'p2';
  }
  // 主角占 p1 + 排最前
  const hero = out.find((c) => c.roleType === 'player');
  if (hero) {
    for (const c of out) if (c !== hero && (c.side === 'p1' || c.side === 'p2')) c.side = 'bench';
    hero.side = 'p1';
    const p2 = out.find((c) => c !== hero);
    if (p2) p2.side = 'p2';
    const i = out.indexOf(hero);
    if (i > 0) { out.splice(i, 1); out.unshift(hero); }
  }
  return { storyChars: out };
}

/** 绑定编辑器渲染（旧 renderRosterEditor：brow 三栏 + 下拉换绑） */
export function renderRosterEditor() {
  const conn = useConnStore();
  const root = document.getElementById('charrows');
  if (!root) return;
  root.innerHTML = '';
  if (!conn.roster) return;
  const pack = usePackStore();
  for (const c of conn.roster.storyChars.slice().sort((a, b) =>
    (a.roleType === 'player' ? 0 : 1) - (b.roleType === 'player' ? 0 : 1))) {
    const row = document.createElement('div');
    row.className = 'brow' + (c.roleType === 'player' ? ' hero' : '');
    const tf = document.createElement('div');
    tf.className = 'tf';
    const avaSrc = c.avatarPath || '';
    tf.innerHTML = '<div class="ava">' + esc(c.name.slice(0, 1)) +
      (avaSrc ? '<img src="' + esc(avaSrc) + '" alt="" onerror="this.remove()">' : '') + '</div>';
    const meta = document.createElement('div');
    meta.style.minWidth = '0';
    meta.innerHTML = '<div class="nm">' + esc(c.name) +
      (c.roleType === 'player' ? '<i class="roletag">主角</i>' : '') + '</div>' +
      (c.profession ? '<span class="job">' + esc(c.profession) + '</span>' : '') +
      (c.keyframeMode && c.keyframeMode !== 'none'
        ? '<span class="kf">' + ({ some: '抽关键帧', merge: '融合关键帧', all: '全替关键帧' }[c.keyframeMode] || '全替关键帧') + '</span>' : '');
    tf.appendChild(meta);
    row.appendChild(tf);
    const mid = document.createElement('div');
    mid.className = 'mid';
    mid.textContent = ':';
    row.appendChild(mid);
    const mg = document.createElement('div');
    mg.className = 'mg';
    const charSel = document.createElement('select');
    for (const id of packCharPool()) {
      const m = charMetaOf(id) || {};
      const o = document.createElement('option');
      o.value = id;
      const cn = m.displayName || id;
      const job = m.profession || '';
      o.textContent = id + '（' + (cn && job ? cn + ' · ' + job : (cn || job || id)) + '）';
      if (c.charId === id) o.selected = true;
      charSel.appendChild(o);
    }
    charSel.addEventListener('change', () => {
      c.charId = charSel.value;
      c.userSet = true;                       // 手动改绑跨刷新保留
      c.keyframeMode = keyframeModeOf(c.charId);
      renderRosterEditor();
    });
    mg.appendChild(charSel);
    const mava = document.createElement('div');
    mava.className = 'mava';
    mava.textContent = (c.charId || '?').slice(0, 1);
    mava.innerHTML = '<span>' + (c.charId || '?').slice(0, 1) + '</span><img src="/api/portrait/' + encodeURIComponent(c.charId || '') + '" alt="" onerror="this.remove()">';
    mg.appendChild(mava);
    row.appendChild(mg);
    root.appendChild(row);
  }
}

/** 保存前按列表顺序自动排位（旧 autoSideRoster） */
export function autoSideRoster() {
  const conn = useConnStore();
  if (!conn.roster) return;
  const list = conn.roster.storyChars;
  const hero = list.find((c) => c.roleType === 'player');
  if (hero) {
    const i = list.indexOf(hero);
    if (i > 0) { list.splice(i, 1); list.unshift(hero); }
  }
  list.forEach((c, i) => { c.side = i === 0 ? 'p1' : i === 1 ? 'p2' : 'bench'; });
}

/** 保存名册 + 重写 bind（manual 标记保住——2026-11-29 口径） */
export async function saveRoster(silent) {
  const conn = useConnStore();
  const pack = usePackStore();
  if (!conn.sessionId || !conn.roster) return false;
  autoSideRoster();
  const btn = document.getElementById('sr-save');
  if (!silent && btn) btn.textContent = '保存中…';
  const [r1, r2] = await Promise.all([
    connApi('/api/conn/session-data/' + encodeURIComponent(conn.sessionId) + '/tf_fight_roster', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: conn.roster }),
    }),
    connApi('/api/conn/session-data/' + encodeURIComponent(conn.sessionId) + '/tf_fight_bind', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: {
        storyName: conn.storyName, sessionId: conn.sessionId, worldId: conn.worldId,
        packId: pack.cur ? pack.cur.dir : undefined,
        manual: !!(pack.bound && pack.bound.manual),
      } }),
    }),
  ]);
  if (btn) btn.textContent = '保 存';
  const ok = r1 && r1.ok && r2 && r2.ok;
  const statusEl = { set textContent(v){ const c = useConnStore(); c.statusText = v; }, set className(v){ const c = useConnStore(); c.statusCls = v; } };
  if (!silent && statusEl) {
    statusEl.textContent = ok ? '已保存到会话（下次进入自动载入）' : '保存失败：' + ((r1 && r1.error) || (r2 && r2.error) || '?');
    statusEl.className = 'hint ' + (ok ? 'ok' : 'err');
  }
  return !!ok;
}

let pickQueue = Promise.resolve();

/** 选中会话（串行队列——2026-11-29 并发脏数据修复口径） */
export function pickSession(sid, opts) {
  const run = pickQueue.then(() => pickSessionInner(sid, opts));
  pickQueue = run.then(() => undefined, () => undefined);
  return run;
}

async function pickSessionInner(sid, opts) {
  const conn = useConnStore();
  const pack = usePackStore();
  const statusEl = { set textContent(v){ const c = useConnStore(); c.statusText = v; }, set className(v){ const c = useConnStore(); c.statusCls = v; } };
  const s = (conn.sessions || []).find((x) => x.sessionId === sid);
  conn.sessionId = sid;
  conn.storyName = (s && (s.title || s.worldName)) || '';
  conn.worldId = (s && s.worldId) || 0;
  conn.saveLastSession(sid, conn.storyName);
  if (statusEl) { statusEl.textContent = '读取会话「' + conn.storyName + '」…'; statusEl.className = 'hint'; }

  const [rolesR, rosterR, bindR] = await Promise.all([
    connApi('/api/conn/sessions/' + encodeURIComponent(sid) + '/roles'),
    connApi('/api/conn/session-data/' + encodeURIComponent(sid) + '/tf_fight_roster'),
    connApi('/api/conn/session-data/' + encodeURIComponent(sid) + '/tf_fight_bind'),
  ]);

  const sessionBind = bindR && bindR.ok ? bindR.value : null;
  pack.bound = (sessionBind && sessionBind.packId)
    ? { storyName: sessionBind.storyName || conn.storyName, packId: sessionBind.packId }
    : null;

  // 角色来源：后端角色表 > 存档名单 > 消息提取（roles 超时不落消息提取——真机实测口径）
  let chars = [];
  conn.storyRoles = [];
  if (rolesR && rolesR.ok && Array.isArray(rolesR.roles) && rolesR.roles.length) {
    conn.storyRoles = rolesR.roles;
    conn.worldId = Number(rolesR.worldId) || conn.worldId;
    conn.storyName = rolesR.worldName || conn.storyName;
    conn.storyIntro = String(rolesR.intro || '');
    chars = rolesR.roles.map((r) => ({
      name: r.name, roleType: r.roleType, profession: r.profession || '',
      avatarPath: r.avatarPath || '', description: r.description || '',
    }));
  } else if (rosterR && rosterR.ok && rosterR.value
    && Array.isArray(rosterR.value.storyChars) && rosterR.value.storyChars.length) {
    chars = rosterR.value.storyChars.map((c) => ({
      name: c.name, roleType: c.roleType || 'npc', profession: c.profession || '',
      avatarPath: c.avatarPath || '', description: c.description || '',
    }));
  } else {
    const msgR = await connApi('/api/conn/sessions/' + encodeURIComponent(sid) + '/messages');
    if (msgR && msgR.ok) chars = rolesFromMessages(msgR.messages);
  }

  if (!chars.length) {
    if (statusEl) { statusEl.textContent = '这个会话还没有可分配的故事角色。'; statusEl.className = 'hint err'; }
    return;
  }

  // 资产集跟随故事：pack.stories 声明匹配 > 手动绑定跨故事保留 > 清空+清错位绑定
  if (pack.list.length) {
    const packStories = (p) => Array.isArray(p.stories) ? p.stories : (p.info && Array.isArray(p.info.stories) ? p.info.stories : []);
    const storyPack = pack.list.find((p) => packStories(p).includes(conn.storyName));
    if (storyPack) {
      if (!pack.cur || pack.cur.dir !== storyPack.dir) await pack.usePack(storyPack.dir);
      if (!pack.bound || pack.bound.packId !== storyPack.dir) await bindPackToSession(storyPack.dir);
    } else if (pack.bound && pack.bound.packId && pack.bound.manual) {
      const p = pack.list.find((x) => x.dir === pack.bound.packId || x.id === pack.bound.packId || x.dirName === pack.bound.packId);
      if (p && (!pack.cur || pack.cur.dir !== p.dir)) await pack.usePack(p.dir);
    } else {
      if (pack.cur) await pack.usePack(pack.cur.dir); // 保持当前包（usePack(null) 语义待接）
      if (pack.bound && pack.bound.packId) {
        connApi('/api/conn/session-data/' + encodeURIComponent(conn.sessionId) + '/tf_fight_bind', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: {} }),
        }).catch(() => { /* 清绑定失败不影响界面 */ });
      }
    }
  }

  const saved = rosterR && rosterR.ok ? rosterR.value : null;
  conn.roster = composeRoster(chars, saved);
  // 自愈回写（历史脏数据洗净）
  if (saved) {
    const sig = (r) => JSON.stringify((r.storyChars || []).map((c) => [c.name, c.charId, c.side]));
    if (sig(saved) !== sig(conn.roster)) saveRoster(true).catch(() => {});
  }
  const subEl = document.getElementById('story-sub');
  if (subEl) subEl.textContent = '故事：' + conn.storyName + ' · 共 ' + conn.roster.storyChars.length + ' 名角色';
  if (statusEl) {
    statusEl.textContent = (saved ? '已载入上次保存的绑定（可修改）' : '已自动随机分配默认资产角色')
      + ' · 共 ' + chars.length + ' 个角色';
    statusEl.className = 'hint ok';
  }
  renderRosterEditor();
  const storyEl = document.getElementById('story');
  if (opts && opts.roster) {
    // 绑定入口 → 绑定视图
    if (storyEl) storyEl.classList.add('rostering');
  } else {
    if (!(opts && opts.keepOpen) && storyEl) storyEl.classList.remove('on');
    if (storyEl) storyEl.classList.remove('rostering');
  }
  renderHomeStory();

  // 挂起绑定补写（先选文件夹后选会话）
  if (pack.pendingBind) {
    const pid = pack.pendingBind;
    pack.pendingBind = null;
    const { bindPackToSession } = await import('./usePackPick.js');
    await bindPackToSession(pid);
  } else {
    const { refreshPackStat } = await import('./usePackPick.js');
    refreshPackStat();
  }

  // 无存档 → 立即随机分配并保存
  if (!saved) {
    const ok = await saveRoster(true);
    if (ok && statusEl) {
      statusEl.textContent = '已随机分配并保存 · 共 ' + chars.length + ' 个角色';
      statusEl.className = 'hint ok';
    }
  }
}

function rolesFromMessages(messages) {
  const byName = new Map();
  for (const m of messages || []) {
    const name = String(m.role || '').trim();
    const roleType = String(m.roleType || 'npc');
    if (!name || roleType === 'narrator' || roleType === 'system') continue;
    const e = byName.get(name) || { name, roleType, count: 0 };
    e.count++; e.roleType = roleType;
    byName.set(name, e);
  }
  return [...byName.values()].sort((a, b) => b.count - a.count).slice(0, 12);
}

/** 主界面故事卡文案（旧 renderHomeStory） */
export function renderHomeStory() {
  const conn = useConnStore();
  const el = document.getElementById('home-story-name');
  const bind = document.getElementById('home-bind-name');
  if (!el || !bind) return;
  if (conn.sessionId && conn.storyName) {
    el.textContent = conn.storyName + (conn.roster ? '（' + conn.roster.storyChars.length + ' 个角色已绑定）' : '');
    el.classList.remove('free');
    bind.textContent = '已绑定 ' + conn.roster.storyChars.length + ' 个角色 · 点击调整';
    bind.classList.remove('free');
  } else {
    el.textContent = conn.on ? '未绑定（点击选择会话）' : '联动离线 · 可离线游玩全部模式';
    el.classList.add('free');
    bind.textContent = '绑定故事后可给角色分配 MUGEN 实体';
    bind.classList.add('free');
  }
}

/** 打开故事面板（旧 openStory：probeConn → 拉会话 → 恢复上次/预选会话） */
export async function openStory(opts) {
  const conn = useConnStore();
  const storyEl = document.getElementById('story');
  const statusEl = { set textContent(v){ const c = useConnStore(); c.statusText = v; }, set className(v){ const c = useConnStore(); c.statusCls = v; } };
  if (storyEl) { storyEl.classList.add('on'); storyEl.classList.remove('rostering'); }
  if (!conn.on) {
    const ok = await probeConn();
    if (!ok) {
      if (statusEl) statusEl.textContent = '联动服务未连接，无法拉取会话。';
      return;
    }
  }
  if (statusEl) statusEl.textContent = '拉取会话列表…';
  const r = await fetchSessions();
  if (!r.ok) {
    if (statusEl) { statusEl.textContent = '会话列表拉取失败：' + r.error; statusEl.className = 'hint err'; }
    return;
  }
  if (statusEl) {
    statusEl.textContent = '联动服务已连接 · ' + r.sessions.length + ' 个会话' + (r.cached ? '（缓存）' : '');
    statusEl.className = 'hint ok';
  }
  renderSessions(r.sessions);
  // 会话优先级：URL ?session= > 绑定入口的当前会话 > 上次选中
  const q = new URLSearchParams(location.search);
  const preset = q.get('session') || ((opts && opts.roster) ? conn.sessionId : null);
  const wantRoster = !!(opts && opts.roster) && !!conn.sessionId;
  if (preset && r.sessions.some((s) => s.sessionId === preset)) {
    await pickSession(preset, { roster: wantRoster, keepOpen: true });
    if (!wantRoster && storyEl) storyEl.classList.remove('rostering');
    return;
  }
  const last = conn.loadLastSession();
  if (last && last.sessionId && r.sessions.some((s) => s.sessionId === last.sessionId)) {
    await pickSession(last.sessionId, { roster: false, keepOpen: true });
    if (storyEl) storyEl.classList.remove('rostering');
  }
}

/** 会话卡列表渲染（旧 renderSessions） */
export function renderSessions(list) {
  const conn = useConnStore();
  const root = document.getElementById('sesslist');
  if (!root) return;
  root.innerHTML = '';
  const fmtTime = (ts) => {
    if (!ts) return '';
    try { return new Date(Number(ts)).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    catch { return ''; }
  };
  for (const s of list) {
    const b = document.createElement('button');
    const cur = conn.sessionId === s.sessionId;
    b.className = 'sess' + (cur ? ' on' : '');
    const title = s.title || s.worldName || s.sessionId;
    const desc = s.worldIntro || s.chapterTitle || (s.latestMessage ? String(s.latestMessage.content || '').slice(0, 40) : '');
    const nRole = Array.isArray(s.roles) ? s.roles.length : (s.roleCount || '');
    b.innerHTML = '<div class="ic">📖</div>' +
      '<div style="min-width:0"><div class="t">' + esc(title) +
      (cur ? ' <span class="cur">● 当前</span>' : '') + '</div>' +
      '<div class="d">' + esc(desc) + '</div></div>' +
      '<div class="meta">' + (nRole ? '角色 ' + esc(String(nRole)) + '<br>' : '') + esc(fmtTime(s.updateTime)) + '</div>';
    b.addEventListener('click', () => pickSession(s.sessionId, { roster: false }));
    root.appendChild(b);
  }
}

/** 装配故事面板事件（App 挂载后调一次） */
export function installStory() {
  const conn = useConnStore();
  const homeStory = document.getElementById('home-story');
  const homeStoryLink = document.getElementById('home-story-link');
  const homeBind = document.getElementById('home-bind');
  if (homeStory) homeStory.addEventListener('click', () => openStory());
  if (homeStoryLink) homeStoryLink.addEventListener('click', () => openStory());
  if (homeBind) homeBind.addEventListener('click', () => openStory({ roster: true }));
  const srBack = document.getElementById('sr-back');
  const storyEl = document.getElementById('story');
  if (srBack) srBack.addEventListener('click', () => {
    if (storyEl) { storyEl.classList.remove('on'); storyEl.classList.remove('rostering'); }
    renderHomeStory();
  });
  const srSave = document.getElementById('sr-save');
  if (srSave) srSave.addEventListener('click', () => saveRoster());
  const srRestore = document.getElementById('sr-restore');
  if (srRestore) srRestore.addEventListener('click', () => {
    const c2 = useConnStore();
    if (!c2.roster || !c2.sessionId) return;
    const n = c2.roster.storyChars.length;
    const ok = window.confirm('从资产集重新读取角色资产绑定？\n当前 ' + n + ' 个角色的实体绑定会被重置为资产集默认（含随机），\n战绩保留。确认前不会写服务器，重读后需点【保存】生效。');
    if (!ok) return;
    const charsForRestore = c2.roster.storyChars.map((c) => ({
      name: c.name, roleType: c.roleType, avatarPath: c.avatarPath || '', description: c.description || '',
    }));
    const oldWin = new Map(c2.roster.storyChars.map((c) => [c.name, { win: c.win, lose: c.lose }]));
    const nextR = composeRoster(charsForRestore, null);
    for (const c of nextR.storyChars) {
      const w = oldWin.get(c.name);
      if (w) { c.win = Number(w.win || 0); c.lose = Number(w.lose || 0); }
    }
    c2.roster = nextR;
    renderRosterEditor();
    const statusEl = { set textContent(v){ const c = useConnStore(); c.statusText = v; }, set className(v){ const c = useConnStore(); c.statusCls = v; } };
    if (statusEl) {
      statusEl.textContent = '已从资产集重新读取绑定（未保存）——确认无误后点【保 存】生效。';
      statusEl.className = 'hint warn';
    }
  });
  if (storyEl) storyEl.addEventListener('click', (e) => {
    if (e.target === storyEl) { storyEl.classList.remove('on'); }
  });
  const storyClose = document.getElementById('story-close');
  if (storyClose) storyClose.addEventListener('click', () => {
    if (storyEl) storyEl.classList.remove('on');
  });
}

/** story-status 代理（读写走 conn.statusText —— Vue 常驻渲染下命令式 DOM 写会被回滚） */
function connStatusProxy() {
  const c = useConnStore();
  return {
    get textContent() { return c.statusText; },
    set textContent(v) { c.statusText = String(v); },
    set className(v) { c.statusCls = String(v); },
  };
}
