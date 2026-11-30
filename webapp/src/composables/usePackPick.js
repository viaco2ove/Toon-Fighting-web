// 资产集选择/登记组合式函数（旧 index.html l.2036-2240 平移）：
// 弹窗列表 / 文件夹登记 / 会话绑定 / 状态行文案 —— 口径原样
import { usePackStore } from '../stores/pack.js';
import { useConnStore } from '../stores/conn.js';
import { connApi } from './useConn.js';
import { useAppStore } from '../stores/app.js';
import { useSelectStore } from '../stores/select.js';

const PACK_KEY = 'toonfight:pack-v1';
let BASE_CHARS = [];

/** 兜底层角色清单（manifest 里 chars 目录下的 def 推断，旧 l.2075 口径） */
export async function loadBaseChars() {
  try {
    const mf = await (await fetch('/ikemen-fs/manifest.json', { signal: AbortSignal.timeout(15000) })).json();
    const ids = new Set();
    for (const k of Object.keys(mf.files || {})) {
      let m = /^chars\/([^/]+)\/\1\.def$/i.exec(k);
      if (!m) m = /^chars\/([^/]+)\/[^/]*\.def$/i.exec(k);
      if (m) ids.add(m[1]);
    }
    BASE_CHARS = [...ids];
  } catch (e) { /* 没有兜底清单的异常环境：维持原口径 */ }
}

/** 资产集自己缺的角色（声明池 − 自带可用 − 兜底层） */
export function missingPackChars() {
  const pack = usePackStore();
  if (!pack.mapping || !Array.isArray(pack.mapping.charPool)) return [];
  const have = pack.packChars || [];
  if (!have.length) return [];
  return pack.mapping.charPool.filter((id) => !have.includes(id) && !BASE_CHARS.includes(id));
}

/** 主界面状态行（#home-pack-stat）文案 */
export function setPackStat(text, cls) {
  const el = document.getElementById('home-pack-stat');
  if (el) { el.textContent = text; el.className = 'packstat' + (cls ? ' ' + cls : ''); }
}

export function refreshPackStat() {
  const pack = usePackStore();
  const conn = useConnStore();
  if (!pack.cur) {
    const storyHint = conn.storyName
      ? '当前故事「' + conn.storyName + '」没有声明专属资产集（pack.json 的 stories），暂用兜底角色池。'
      : '';
    setPackStat(storyHint + (pack.list.length
      ? '已登记 ' + pack.list.length + ' 个资产集，可点卡片手动切换。'
      : '点击「选择资产集文件夹」登记本地资产集，登记后自动绑定到当前故事会话。'));
    return;
  }
  const miss = missingPackChars();
  const lines = [];
  const isUser = pack.cur.source === 'user';
  const boundPack = pack.bound ? pack.list.find((x) => x.dir === pack.bound.packId || x.id === pack.bound.packId) : null;
  if (pack.bound && boundPack && boundPack.dir === pack.cur.dir) {
    lines.push('已绑定到会话「' + pack.bound.storyName + '」· packId=' + pack.cur.dir);
  } else if (pack.bound) {
    lines.push('会话「' + pack.bound.storyName + '」绑的是 packId=' + pack.bound.packId + '，当前用的是「' + pack.cur.name + '」。');
  } else if (pack.pendingBind) {
    lines.push('已登记「' + pack.cur.name + '」，选一个故事会话后自动完成绑定。');
  } else if (isUser) {
    lines.push('已登记「' + pack.cur.name + '」（自选文件夹），尚未绑定到会话。');
  } else {
    lines.push('当前使用内置资产集「' + pack.cur.name + '」，尚未绑定到会话。');
  }
  if (miss.length) lines.push('⚠ 本地缺少 ' + miss.length + ' 个角色：' + miss.join('、'));
  setPackStat(lines.join('  ｜  '), miss.length ? 'warn' : (pack.bound ? 'ok' : ''));
}

/** 读取用户选中的文件夹：只取根层级 4 个元数据 JSON（旧 readPackFiles） */
export async function readPackFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) throw new Error('没有读到文件');
  const root = (files[0].webkitRelativePath || '').split('/')[0] || '';
  const atRoot = {};
  for (const f of files) {
    const rel = f.webkitRelativePath || f.name;
    const parts = rel.split('/');
    if (parts.length !== 2) continue;
    atRoot[parts[1].toLowerCase()] = f;
  }
  const readOne = async (name) => {
    const f = atRoot[name];
    if (!f) return null;
    const txt = await f.text();
    try { return JSON.parse(txt); }
    catch { throw new Error(name + ' 不是合法 JSON'); }
  };
  const pack = await readOne('pack.json');
  if (!pack) throw new Error('这个文件夹不是资产集（缺 pack.json）');
  return {
    dirName: root, pack,
    story: await readOne('story.json'),
    roster: await readOne('roster.json'),
    mapping: await readOne('mapping.json'),
  };
}

/** 把资产集写进当前会话 tf_fight_bind（manual=用户亲手点的） */
export async function bindPackToSession(packId, manual) {
  const pack = usePackStore();
  const conn = useConnStore();
  const pid = packId || pack.curDir;
  if (!pid) return false;
  if (!conn.sessionId) {
    pack.pendingBind = pid;
    setPackStat('已登记，但还没有选择故事会话——点「当前故事 · 切换故事」选一个会话，选完会自动完成绑定。', 'warn');
    return false;
  }
  const value = {
    storyName: conn.storyName, sessionId: conn.sessionId,
    manual: !!manual, worldId: conn.worldId, packId: pid,
  };
  const r = await connApi('/api/conn/session-data/' + encodeURIComponent(conn.sessionId) + '/tf_fight_bind', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
  });
  if (r && r.ok) {
    pack.bound = value;
    pack.pendingBind = null;
    refreshPackStat();
    return true;
  }
  setPackStat('✗ 绑定到会话失败：' + ((r && r.error) || '未知错误'), 'err');
  return false;
}

/** 登记用户选的文件夹 → 重扫 → 切包 → 绑定（旧 registerPickedPack） */
export async function registerPickedPack(fileList) {
  setPackStat('正在读取文件夹…');
  let data;
  try {
    data = await readPackFiles(fileList);
  } catch (e) {
    setPackStat('✗ ' + ((e && e.message) || '读取失败'), 'err');
    return false;
  }
  setPackStat('正在登记「' + (data.pack.name || data.dirName) + '」…');
  let r = null;
  try {
    r = await fetch('/api/packs/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data), signal: AbortSignal.timeout(15000),
    }).then((x) => x.json());
  } catch (e) {
    setPackStat('✗ 登记请求失败：' + ((e && e.message) || '网络错误'), 'err');
    return false;
  }
  if (!r || !r.ok) {
    setPackStat('✗ 登记失败：' + ((r && r.error) || '未知错误'), 'err');
    return false;
  }
  const pack = usePackStore();
  await pack.load();
  const dir = (r.pack && r.pack.dir) || (data.pack.id || data.dirName);
  await pack.usePack(dir);
  const app = useAppStore();
  if (app.screen === 'select') {
    const { buildPool } = await import('./useSelectLogic.js');
    buildPool();
  }
  const bound = await bindPackToSession(dir, true);
  if (!bound) refreshPackStat();
  return true;
}

/** 装配 packpick 弹窗 + 文件夹选择器事件（App 挂载后调一次） */
export function installPackPick() {
  const pack = usePackStore();
  const dlg = document.getElementById('packpick');
  const inp = document.getElementById('pack-dir-input');
  // 文件夹选择器输入控件（旧 #pack-dir-input 是静态 HTML；Vue 版动态补）
  if (!inp) {
    const el = document.createElement('input');
    el.type = 'file'; el.id = 'pack-dir-input'; el.multiple = true; el.hidden = true;
    el.setAttribute('webkitdirectory', '');
    document.body.appendChild(el);
  }
  const input = document.getElementById('pack-dir-input');
  input.addEventListener('change', async (e) => {
    await registerPickedPack(e.target.files);
    e.target.value = '';
  });

  // 主界面：点「选择资产集文件夹」= 开系统目录选择器；点整行 = 打开已登记列表
  const pick = document.getElementById('home-pack-pick');
  if (pick) pick.addEventListener('click', async (e) => {
    e.stopPropagation();
    const el = document.getElementById('pack-dir-input');
    if (!('webkitdirectory' in el) && !el.hasAttribute('webkitdirectory')) {
      setPackStat('✗ 当前浏览器不支持选择文件夹（webkitdirectory），请改用下面的已登记列表。', 'err');
      return;
    }
    el.value = '';
    el.click();
  });
  const homePack = document.getElementById('home-pack');
  if (homePack) homePack.addEventListener('click', async () => {
    if (!pack.list.length) {
      setPackStat('还没有可用的资产集。点击「选择资产集文件夹」选一个含 pack.json 的目录。', 'warn');
      return;
    }
    openPackPicker();
  });
  const closeBtn = document.getElementById('packpick-close');
  if (closeBtn) closeBtn.addEventListener('click', () => dlg.classList.remove('on'));

  renderPackLine();
}

/** 主界面资产行文案（#home-pack-name/#home-pack-meta —— HomeScreen 的响应式渲染补 HTML 侧挂钩） */
export function renderPackLine() {
  const pack = usePackStore();
  const nm = document.getElementById('home-pack-name');
  const meta = document.getElementById('home-pack-meta');
  if (!nm) return;
  if (pack.cur) {
    nm.textContent = pack.cur.name || pack.cur.dir;
    nm.classList.remove('free');
    const n = (pack.packChars && pack.packChars.length) || 0;
    if (meta) meta.textContent = n ? n + ' 个角色' : '';
  } else {
    nm.textContent = pack.list.length ? '未选择资产集' : '加载中…';
    nm.classList.add('free');
    if (meta) meta.textContent = '';
  }
}

/** 资产集选择弹窗（旧 openPackPicker：卡片列表 + 点卡切换 + 手动绑定） */
export function openPackPicker() {
  const pack = usePackStore();
  const dlg = document.getElementById('packpick');
  const list = document.getElementById('packpick-list');
  if (!dlg || !list) return;
  list.innerHTML = '';
  for (const p of pack.list) {
    const b = document.createElement('button');
    b.className = 'storycard' + (pack.cur && pack.cur.dir === p.dir ? ' on' : '');
    const stories = Array.isArray(p.stories) && p.stories.length ? p.stories.join('、') : '（未声明故事）';
    b.innerHTML = '<div class="mark">' + String(p.name || p.dir).slice(0, 1) + '</div>' +
      '<div style="min-width:0"><div class="t">' + (p.name || p.dir) +
      (p.source === 'user' ? ' <span style="font-size:10px;color:var(--cyan)">已登记</span>' : '') + '</div>' +
      '<div class="ch">' + (p.id || p.dir) + ' · ' + stories + '</div>' +
      '<div class="intro">' + (p.notes || '资产集（映射与文案）') + '</div></div>';
    b.addEventListener('click', async () => {
      await pack.usePack(p.dir);
      const app = useAppStore();
      if (app.screen === 'select') {
        const { buildPool } = await import('./useSelectLogic.js');
        buildPool();
      }
      dlg.classList.remove('on');
      renderPackLine();
      await bindPackToSession(p.dir, true);
    });
    list.appendChild(b);
  }
  dlg.classList.add('on');
}
