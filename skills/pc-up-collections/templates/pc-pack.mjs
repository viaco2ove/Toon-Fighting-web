// PC 端资产集收口校验 / 登记 / 绑定故事。
//
// PC 端没有「安装」动作：serve.cjs 每请求现扫 map_design + assets/assetpacks/index.json，
// 包目录放对 + 元数据收口 = 上架。「绑定故事」= 直接写后端插件数据 tf_fight_bind
// （与前端 bindPackToSession / 手机 bind_story_session 同一份契约，manual:true 跨故事保留）。
//
// 用法:
//   node pc-pack.mjs check   <资产集目录>          # 四件套 + manifest 字节复核 + index.json + API（如可达）
//   node pc-pack.mjs register <资产集目录>         # 幂等登记进 assets/assetpacks/index.json
//   node pc-pack.mjs bind     <资产集目录> [--auto] # 写 tf_fight_bind（缺省 manual:true，--auto=流程自动写）
// 环境变量: PC_PORT（默认 8100，check 时试 /api/assetpacks）
import fs from 'node:fs';
import path from 'node:path';

const cmd = process.argv[2];
const packDir = process.argv[3];
if (!cmd || !packDir || !fs.existsSync(packDir)) {
  console.error('用法: node pc-pack.mjs check|register|bind <资产集目录> [--auto]');
  process.exit(1);
}
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const pack = fs.existsSync(path.join(packDir, 'pack.json')) ? readJson(path.join(packDir, 'pack.json')) : null;
const story = fs.existsSync(path.join(packDir, 'story.json')) ? readJson(path.join(packDir, 'story.json')) : null;
const dirName = path.basename(packDir);

// ---------- check ----------
async function check() {
  const problems = [];
  const need = ['pack.json', 'story.json', 'mapping.json', 'roster.json', 'manifest.json'];
  for (const f of need) if (!fs.existsSync(path.join(packDir, f))) problems.push('缺 ' + f);
  if (pack) {
    if (!Array.isArray(pack.stories) || !pack.stories.length) problems.push('pack.json 未声明 stories（故事跟随会失效）');
    else if (story && story.storyName && !pack.stories.includes(story.storyName)) problems.push(`pack.json stories 不含 story.json 的 storyName「${story.storyName}」`);
  }
  // manifest 字节复核（重算 vs 登记）
  let mByteErr = 0, mCount = 0;
  try {
    const mf = readJson(path.join(packDir, 'manifest.json'));
    const ENGINE_DIRS = new Set(['chars', 'data', 'external', 'font', 'save', 'sound', 'stages']);
    const actual = {};
    const walk = (d, rel) => { for (const n of fs.readdirSync(d)) { if (/\.bak/i.test(n)) continue; const f = path.join(d, n); const st = fs.statSync(f); const k = rel ? rel + '/' + n.replace(/\\/g, '/') : n; if (st.isDirectory()) walk(f, k); else { actual[k] = st.size; mCount++; } } };
    for (const top of fs.readdirSync(packDir)) if (ENGINE_DIRS.has(top)) walk(path.join(packDir, top), top);
    for (const [k, v] of Object.entries(actual)) if (mf.files[k] !== v) mByteErr++;
    for (const k of Object.keys(mf.files)) if (!(k in actual)) mByteErr++;
  } catch (e) { problems.push('manifest 复核失败：' + e.message); }
  // index.json 登记
  const idxPath = 'assets/assetpacks/index.json';
  let registered = false;
  if (fs.existsSync(idxPath) && pack) {
    try { registered = readJson(idxPath).packs.some((p) => p.id === pack.id || p.dirName === dirName); } catch { }
  }
  if (pack && !registered) problems.push('assets/assetpacks/index.json 未登记 ' + pack.id);
  // API（服务器在跑才有；不可达不算失败）
  let apiReachable = false, apiHasPack = false;
  if (pack) {
    try {
      const port = process.env.PC_PORT || '8100';
      const r = await fetch(`http://localhost:${port}/api/assetpacks`, { signal: AbortSignal.timeout(5000) });
      const j = await r.json();
      apiReachable = true;
      apiHasPack = (j.packs || []).some((p) => p.id === pack.id);
      if (!apiHasPack) problems.push('serve.cjs /api/assetpacks 未列出 ' + pack.id + '（若刚登记，检查服务器是否现扫磁盘）');
    } catch { }
  }
  console.log(JSON.stringify({
    packId: pack ? pack.id : null, dirName,
    stories: pack ? pack.stories : null,
    storySession: story ? { sessionId: story.sessionId, worldId: story.worldId } : null,
    manifestFiles: mCount, manifestByteErr: mByteErr,
    registered, apiReachable, apiHasPack,
    problems,
  }, null, 1));
  if (problems.length || mByteErr) process.exitCode = 1;
}

// ---------- register ----------
function register() {
  if (!pack) { console.error('缺 pack.json，无法登记'); process.exit(1); }
  const idxPath = 'assets/assetpacks/index.json';
  const j = fs.existsSync(idxPath) ? readJson(idxPath) : { packs: [] };
  j.packs = j.packs || [];
  const hit = j.packs.find((p) => p.id === pack.id);
  const entry = {
    id: pack.id, name: pack.name, dir: pack.id, dirName,
    stories: pack.stories || [], type: pack.type || 'full-asset', version: pack.version || 1,
    notes: pack.notes || '', installedAt: Date.now(), source: 'user',
  };
  if (hit) Object.assign(hit, entry);
  else j.packs.push(entry);
  fs.writeFileSync(idxPath, JSON.stringify(j, null, 1) + '\n', 'utf8');
  console.log((hit ? '已更新' : '已登记') + ' index.json：' + pack.id + ' stories=' + JSON.stringify(entry.stories));
}

// ---------- bind ----------
async function bind(manual) {
  if (!story || !story.sessionId) { console.error('缺 story.json / sessionId，无法绑定'); process.exit(1); }
  const env = {};
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  const BACKEND = String(env.game_app_service_url || '').replace(/\/+$/, '');
  const lr = await fetch(BACKEND + '/other/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: env.user_name, password: env.user_psw }),
  });
  const lj = await lr.json();
  const token = String((lj.data || lj).token || '').replace(/^Bearer\s+/i, '');
  if (!token) { console.error('后端登录失败'); process.exit(1); }
  const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };
  const pluginCall = async (body) => (await (await fetch(BACKEND + '/plugin/data', { method: 'POST', headers: H, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) })).json());

  const value = {
    storyName: story.storyName || (pack && pack.stories || [])[0] || dirName,
    sessionId: story.sessionId,
    manual,
    worldId: story.worldId || 0,
    packId: pack ? pack.id : dirName,
  };
  const set = await pluginCall({ sessionId: value.sessionId, pluginId: 'com.viaco.toon-fighting', op: 'set', dataKey: 'tf_fight_bind', value });
  console.log('set：', JSON.stringify(set).slice(0, 200));
  const get = await pluginCall({ sessionId: value.sessionId, pluginId: 'com.viaco.toon-fighting', op: 'get', dataKey: 'tf_fight_bind' });
  const back = (get && get.data && (get.data.value || get.data)) || get;
  console.log('get：', JSON.stringify(back));
  const okGet = back && back.packId === value.packId && back.sessionId === value.sessionId;
  console.log(okGet ? `绑定 ✓（${manual ? 'manual' : 'auto'}：${manual ? '跨故事保留' : '切故事会被清'}）` : '绑定复核不一致！');
  if (!okGet) process.exitCode = 1;
}

(async () => {
  if (cmd === 'check') { check(); return; }
  if (cmd === 'register') { register(); return; }
  if (cmd === 'bind') { await bind(!process.argv.includes('--auto')); return; }
  console.error('未知子命令：' + cmd);
  process.exit(1);
})();
