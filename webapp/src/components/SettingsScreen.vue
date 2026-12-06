<script setup>
// SettingsScreen：系统设置 6 页签（旧 #settings l.1393-1564 + 接线 l.3229-3405）
// 键位捕获/性能档/音量走 settingsStore（响应式）；id 全保留（probe-story-settings 零改动）
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { useSettingsStore, PERF_PRESETS, RES_CHOICES, KEY_ACTIONS, PAD_ACTIONS, DEFAULT_PAD_MAP } from '../stores/settings.js';
import { useConnStore } from '../stores/conn.js';
import { CODE2INI, tokenLabel } from '../composables/settingsLabels.js';
import {
  gamepadState, startGamepadWatch, stopGamepadWatch, padDisplayName,
  BROWSER_BTN_NAMES, ENGINE_TO_BROWSER_BTN,
} from '../composables/useGamepad.js';
import {
  setFocusables, resetFocusNav, setCancelHandler,
} from '../composables/useFocusNav.js';

const props = defineProps({ on: Boolean });
const emit = defineEmits(['back']);

const st = useSettingsStore();
const conn = useConnStore();
const tab = ref('keys');
const capturing = ref(null); // {player, act}
const serverUrl = ref('');
const serverState = ref({ cls: 'idle', text: '未测试' });

// 版本号（对齐 Toonflow-game-web/SceneSettings.vue 口径）：
//   Web = vite define 从 package.json/.env 内联（VITE_APP_VERSION）
//   App = 运行时从后端取（本项目 /api/conn/status 的 backendVersion，
//         probeConn 已填 conn store——不另发请求，后端离线时留空）
const webVersion = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_APP_VERSION) || '';
const appVersion = computed(() => (conn.on && conn.backendVersion ? conn.backendVersion : ''));

const tabs = [
  ['keys', '键位配置'], ['pad', '手柄'], ['perf', '性能配置'], ['personal', '个性化配置'],
  ['battle', '战斗开场'], ['gameplay', '游戏玩法'], ['account', '账号与服务器'], ['mcp', 'MCP 服务'],
];

// ---- v3.8.1 AI 参数：绝对值语义（各档欲望默认本就不同：14/34/66/86） ----
const AI_AGGR_D = st.AI_AGGR_DEFAULTS;   // {1:14, 3:34, 6:66, 8:86}
const AI_CHEAT_D = st.AI_CHEAT_DEFAULTS; // {1:0.3, 3:1, 6:5, 8:10.7}

function aiCheat(lv) {
  return st.aiProfile[lv] ? st.aiProfile[lv].cheat : AI_CHEAT_D[lv];
}
function aiAggr(lv) {
  return st.aiProfile[lv] ? st.aiProfile[lv].aggr : AI_AGGR_D[lv];
}
function isModified(lv) {
  return !!st.aiProfile[lv];
}
function setCheat(lv, v) {
  const raw = String(v ?? '').trim();
  if (raw === '') return;
  const num = Number(raw);
  if (!Number.isFinite(num)) return;
  const n = Math.max(0, Math.min(100, num));
  const was = st.aiProfile[lv];
  const def = { cheat: AI_CHEAT_D[lv], aggr: AI_AGGR_D[lv] };
  const next = Object.assign({}, was || def, { cheat: n });
  // 与内置完全一致 → 视作未配置（引擎回落内置曲线）
  st.aiProfile[lv] = (next.cheat === AI_CHEAT_D[lv] && next.aggr === AI_AGGR_D[lv]) ? null : next;
  st.save();
}
function setAggr(lv, v) {
  const raw = String(v ?? '').trim();
  if (raw === '') return;
  const num = Number(raw);
  if (!Number.isFinite(num)) return;
  const n = Math.max(0, Math.min(100, num));
  const was = st.aiProfile[lv];
  const def = { cheat: AI_CHEAT_D[lv], aggr: AI_AGGR_D[lv] };
  const next = Object.assign({}, was || def, { aggr: n });
  st.aiProfile[lv] = (next.cheat === AI_CHEAT_D[lv] && next.aggr === AI_AGGR_D[lv]) ? null : next;
  st.save();
}

// ---- 键位捕获（旧 l.3275-3305 原样：Escape 取消，重复键让位交换） ----
function startKeyCapture(player, act) { capturing.value = { player, act }; }

/* ===== 泛技能键位捕获（2026-12-03）===== */
const skillCapturing = ref(null); // { p: 'p1'|'p2', i: 0..3 | -1(换组) }

/** KeyboardEvent.code → 简短显示（'Digit1'→'1'，'KeyQ'→'Q'） */
function codeLabel(code) {
  if (!code) return '—';
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  return code;
}

function startSkillCapture(p, i) { skillCapturing.value = { p, i }; }

function resetSkillKeys() {
  st.skillKeys = { p1: ['Digit1', 'Digit2', 'Digit3', 'Digit4'], p1Next: 'KeyQ',
                   p2: ['Digit7', 'Digit8', 'Digit9', 'Digit0'], p2Next: 'KeyP' };
  st.save();
}

function onSkillKeydown(e) {
  if (!skillCapturing.value) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.code === 'Escape') { skillCapturing.value = null; return; }
  const { p, i } = skillCapturing.value;
  const sk = st.skillKeys;
  if (p === 'p1') {
    if (i < 0) sk.p1Next = e.code;
    else sk.p1[i] = e.code;
  } else {
    if (i < 0) sk.p2Next = e.code;
    else sk.p2[i] = e.code;
  }
  skillCapturing.value = null;
  st.save();
}
function onKeydown(e) {
  // 泛技能键位捕获优先（它的界面更靠后，先响应）
  if (skillCapturing.value) { onSkillKeydown(e); return; }
  if (!capturing.value) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.code === 'Escape') { capturing.value = null; return; }
  const tok = CODE2INI[String(e.code)];
  if (!tok) return;
  const { player, act } = capturing.value;
  const was = st.keys[player][act];
  st.keys[player][act] = tok;
  for (const other of KEY_ACTIONS.map(([a]) => a)) {
    if (other !== act && st.keys[player][other] === tok && was && was !== 'Not used') {
      st.keys[player][other] = was;
    }
  }
  capturing.value = null;
  st.save();
}

/* ================= ★ 手柄配置（系统设置 → 手柄） =================
   浏览器 Gamepad API 是惰性枚举：手柄插着不动时 getGamepads() 全 null，
   动一下摇杆/按任意键才出现（2026-12-03 真机实测）→ 必须提示用户动一下。 */

// 当前正在录制的目标：{ player: 1|2, act: 'a'|'up'|... }
const padCapturing = ref(null);
// 录制时收到的手柄输入（由 watch 回调写入）
const padCaptureHit = ref(null);

function startPadCapture(player, act) {
  padCapturing.value = { player, act };
  padCaptureHit.value = null;
}

/** 某玩家当前生效的手柄映射（默认 + 用户自定义） */
function padMapOf(player) {
  const custom = player === 1 ? st.gamepad.mapP1 : st.gamepad.mapP2;
  return Object.assign({}, DEFAULT_PAD_MAP, custom || {});
}

/** 按钮名 → 显示文本 */
function padBtnLabel(engineName) {
  if (!engineName) return '未设置';
  const bi = ENGINE_TO_BROWSER_BTN[engineName];
  if (bi !== undefined) return BROWSER_BTN_NAMES[bi] || engineName;
  // 轴当按钮：LS_X- / LS_Y+ / LT / RT …
  const AX = {
    'LS_X-': '左摇杆←', 'LS_X+': '左摇杆→', 'LS_Y-': '左摇杆↑', 'LS_Y+': '左摇杆↓',
    'RS_X-': '右摇杆←', 'RS_X+': '右摇杆→', 'RS_Y-': '右摇杆↑', 'RS_Y+': '右摇杆↓',
    'LT': '左扳机', 'RT': '右扳机',
  };
  return AX[engineName] || engineName;
}

/** 实时按键高亮：某设备当前按下的按钮名集合 */
function padLiveNames(idx) {
  const live = gamepadState.live[idx];
  if (!live) return [];
  const names = [];
  live.buttons.forEach((on, i) => {
    if (on) names.push(BROWSER_BTN_NAMES[i] || ('btn' + i));
  });
  live.axes.forEach((v, i) => {
    if (Math.abs(v) > 0.5) names.push(['左摇杆X', '左摇杆Y', '右摇杆X', '右摇杆Y'][i] || ('轴' + i));
  });
  return names;
}

/** 录制命中回调（watch 每 100ms 调一次） */
function onPadInput(ev) {
  if (!padCapturing.value) return;
  if (!ev || !ev.name) return;
  const { player, act } = padCapturing.value;
  // ★ 泛技能键（act=sk1..sk4/skNext）写 settings.skillKeys 的手柄侧字段，不写 gamepad.mapP*
  if (/^sk/.test(act)) {
    const sk = st.skillKeys;
    if (act === 'skNext') (player === 1 ? sk.p1PadNext = ev.name : sk.p2PadNext = ev.name);
    else (player === 1 ? sk.p1Pad : sk.p2Pad)[Number(act.slice(2)) - 1] = ev.name;
    st.save();
    padCapturing.value = null;
    padCaptureHit.value = { player, act, name: ev.name };
    setTimeout(() => { padCaptureHit.value = null; }, 2000);
    return;
  }
  const g = st.gamepad;
  const key = player === 1 ? 'mapP1' : 'mapP2';
  const m = Object.assign({}, padMapOf(player));
  m[act] = ev.name;
  g[key] = m;
  st.save();
  padCapturing.value = null;
  padCaptureHit.value = { player, act, name: ev.name };
  setTimeout(() => { padCaptureHit.value = null; }, 2000);
}
/** 录制命中提示的标签（14 动作 + 泛技能槽位统一口径） */
function padActLabel(act) {
  const hit = PAD_ACTIONS.find((a) => a[0] === act);
  if (hit) return hit[1];
  const m = /^sk(\d)$/.exec(act);
  if (m) return '技' + m[1];
  if (act === 'skNext') return '换组';
  return act;
}

// watch 回调接线：把「刚按下」的事件喂给录制器
let padWatchTimer = null;
function ensurePadWatch() {
  if (padWatchTimer) return;
  startGamepadWatch();
  padWatchTimer = setInterval(() => {
    if (padCapturing.value && gamepadState.lastInput) onPadInput(gamepadState.lastInput);
  }, 100);
}

/* ===== PS4 式焦点导航（设置页）=====
   方向 = 在当前页签的可操作元素间移动
   左右 = 滑块/数字框调值、下拉切项、checkbox 勾选
   轻腿 = 确定（点按钮）
   重拳 = 取消（关设置页回主界面） */

/** 收集当前页签的可聚焦元素 */
function collectSettingsFocusables() {
  const pane = document.querySelector('#settings .stpane.on');
  if (!pane) return [];
  const items = [];
  // ★ 2026-12-05 用户需求：顶部区域（返回链接 + 页签行）也接入手柄/键盘焦点导航——
  //   方向键/摇杆可聚焦，A 点击（页签按 A 即切换，watch(tab) 会自动重建网格）；
  //   LB/RB 快捷切页签保持可用。
  const backEl = document.getElementById('st-back');
  if (backEl) items.push({ el: backEl, group: 'head', row: 0, col: 0 });
  [...document.querySelectorAll('#st-tabs button')].forEach((el, i) => {
    items.push({ el, group: 'head', row: 1, col: i });
  });
  let row = 2;
  pane.querySelectorAll('.setting-line, .keygrid, .btns, #pad-devices').forEach((block) => {
    const group = 'g' + row;
    let col = 0;
    block.querySelectorAll('select, input, button').forEach((el) => {
      if (el.disabled) return;
      const tag = el.tagName.toLowerCase();
      let adjust = null;
      if (tag === 'input') {
        const ty = (el.getAttribute('type') || 'text').toLowerCase();
        if (ty === 'range') {
          adjust = {
            kind: 'range', min: Number(el.min || 0), max: Number(el.max || 100),
            step: Number(el.step || 1),
            get: () => Number(el.value),
            set: (v) => {
              el.value = String(v);
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            },
          };
        } else if (ty === 'number') {
          adjust = {
            kind: 'number', min: Number(el.min || 0), max: Number(el.max || 100),
            step: Number(el.step || 1),
            get: () => Number(el.value),
            set: (v) => {
              el.value = String(v);
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            },
          };
        } else if (ty === 'checkbox') {
          adjust = {
            kind: 'checkbox',
            get: () => el.checked,
            set: (v) => { el.checked = !!v; el.dispatchEvent(new Event('change', { bubbles: true })); },
          };
        }
      } else if (tag === 'select') {
        adjust = {
          kind: 'select',
          options: Array.from(el.options).map((o) => o.value),
          get: () => el.value,
          set: (v) => { el.value = String(v); el.dispatchEvent(new Event('change', { bubbles: true })); },
        };
      }
      items.push({ el, group, row, col: col++, adjust });
    });
    row++;
  });
  return items;
}

async function refreshSettingsFocus() {
  await nextTick();
  // 再等一帧：页签切换时 .stpane.on 的 class 绑定是异步的
  await new Promise((r) => setTimeout(r, 30));
  setFocusables('settings', collectSettingsFocusables(), true);
}

// 页签切换 → 焦点网格重建
// ★watch(() => tab) 不会触发：getter 返回的是 ref 对象，Vue 不自动解包 → 必须 watch(tab, ...)
// ★flush:'post' —— 必须等 DOM 更新完再收集：默认 pre-flush 时 .stpane.on 的
//   class 还是旧页签的（实测收集到键位配置页的 26 项而不是个性化页的项）
watch(tab, async () => { await refreshSettingsFocus(); }, { flush: 'post' });
// 设置页显示 → 重建
watch(() => props.on, async (v) => { if (v) { await nextTick(); refreshSettingsFocus(); } }, { flush: 'post' });

// 重拳 = 取消 → 关设置页回主界面
setCancelHandler(() => {
  const el = document.getElementById('settings');
  if (el && el.classList.contains('on')) {
    emit('back');
    return true;
  }
  return false;
}, 'settings');
onMounted(async () => {
  document.addEventListener('keydown', onKeydown, true);
  ensurePadWatch();
  try { serverUrl.value = localStorage.getItem('toonfight:server-v1') || ''; } catch (e) { /* 私密模式 */ }
  // 原生 APK：若本地未存但原生 MCP 配置里已有 backendUrl，回填到输入框
  try {
    const mcp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Mcp;
    if (mcp && typeof mcp.getStatus === 'function') {
      const s = await mcp.getStatus();
      if (s && s.backendUrl && !serverUrl.value) serverUrl.value = s.backendUrl;
    }
  } catch (e) { /* 非原生或读取失败忽略 */ }
});
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown, true));

function dupToken(player, act) {
  const seen = {};
  for (const p of ['p1', 'p2']) {
    for (const a of Object.keys(st.keys[p])) {
      const tok = st.keys[p][a];
      if (!tok || tok === 'Not used') continue;
      seen[tok] = (seen[tok] || 0) + (p === player && a === act ? 0 : 1);
    }
  }
  return seen[st.keys[player][act]] > 0;
}

// ---- 性能档（旧 l.3315-3320 口径：preset 带动 resMode=auto + filter 联动） ----
function pickPreset(id) {
  st.perf = id; st.resMode = 'auto'; st.filter = PERF_PRESETS[id].filter;
  st.save();
}

// ---- 服务器（保存同时同步到原生 MCP 配置，避免 APK 报「未配置后端地址」） ----
async function saveServer() {
  const u = serverUrl.value.trim();
  try { localStorage.setItem('toonfight:server-v1', u); } catch (e) { /* 私密模式 */ }
  try {
    const mcp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Mcp;
    if (mcp && typeof mcp.setBackendUrl === 'function') await mcp.setBackendUrl({ backendUrl: u });
  } catch (e) { /* 非原生环境忽略 */ }
  serverState.value = { cls: 'ok', text: u ? '已保存后端地址' : '已清空后端地址' };
}
async function testServer() {
  try {
    await saveServer();
    const r = await fetch('/api/conn/status', { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    serverState.value = j && j.ok
      ? { cls: 'ok', text: '已连接 · 后端 v' + (j.backendVersion || j.version || '?') + (j.user ? ' · ' + j.user.name : '') }
      : { cls: 'err', text: '后端应答异常' };
  } catch (e) {
    serverState.value = { cls: 'err', text: '连不上：' + (e && e.message || e) };
  }
}

// ---- 账号登录/注册（旧 l.3446-3491 平移：tab2 切换 + authAction 走本地代理） ----
const authMode = ref('login'); // login | register
const stUser = ref('');
const stPass = ref('');
const authMsg = ref({ cls: '', text: '' });
// 语音能力自检（2026-12-06）：Android WebView 没有 speechSynthesis、APK 走原生系统 TTS；
// 选了「文字+语音朗读」但本机没有可用引擎时要如实提示（不再无声装有声）。
// hint 按当前档位给不同的话——backend 档要联网（合成也在后端），别再拿「系统 TTS 不用联网」误导。
const ttsInfo = ref(null);
const speechHint = computed(() => {
  const m = st.battle.speech;
  if (m === 'off') return '关闭：不出字也不出声';
  if (m === 'text') return '只显示文字气泡，不朗读';
  const t = ttsInfo.value;
  if (m === 'backend') {
    const local = (t && t.available) ? '本机朗读可用（后端音色失败时兜底）' : '本机没有可用朗读，后端音色失败会无声';
    return '台词后端生成 + 后端音色合成（要联网）；' + local;
  }
  if (t && t.via === 'native') {
    return t.available
      ? ('系统 TTS 引擎：' + (t.engine || '内置') + '，读台词不用联网')
      : '本机没有可用的语音引擎，「语音朗读」不会出声';
  }
  if (t && t.via === 'none') return '本环境没有语音合成能力，「语音朗读」不会出声';
  return '台词气泡 + 朗读，agent 生成失败自动跳过';
});
onMounted(async () => {
  try { ttsInfo.value = await (await import('../composables/useSpeech.js')).ttsStatus(); }
  catch (e) { /* 检测失败保留空信息 */ }
});

// ---- 语音链路测试（2026-12-06 用户需求：真实走一遍 台词→显示→播放，有错报错、等待计时） ----
const spTest = ref({ running: false, cls: '', msg: '' });
const spChar = ref('');   // 测试角色（conn.roster.storyChars 的 charId；''=自动：本局 P1 → 名册第一个）
const testChars = computed(() => ((conn.roster && conn.roster.storyChars) || []));
const fmtS = (ms) => (ms / 1000).toFixed(1) + 's';
async function runSpeechTest() {
  if (spTest.value.running) return;
  spTest.value = { running: true, cls: '', msg: '正在请求后端台词… 0.0s' };
  let mod;
  try { mod = await import('../composables/useSpeech.js'); }
  catch (e) { spTest.value = { running: false, cls: 'err', msg: '加载语音模块失败：' + ((e && e.message) || e) }; return; }
  const limitS = Math.round((mod.ROUND_SPEECH_LIMIT_MS || 8000) / 1000);
  let r;
  try {
    r = await mod.testBackendSpeech((p) => {
      if (p.phase === 'waiting') spTest.value.msg = '正在请求后端台词… ' + p.waitSec.toFixed(1) + 's';
      else if (p.phase === 'text') spTest.value.msg = '台词 ' + p.waitSec.toFixed(1) + 's：「' + p.text + '」\n正在播放语音…';
    }, spChar.value || undefined);
  } catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
  // 连台词都没拿到 = 整体失败，只报错
  if (!r.text) {
    spTest.value = { running: false, cls: 'err', msg: '✗ ' + (r.error || '测试失败') };
    return;
  }
  let head = (r.slow ? '⚠' : '✓') + ' [' + (r.role || '?') + '] 台词 ' + fmtS(r.agentMs) + '：「' + r.text + '」';
  if (r.slow) head += '\n⚠ 超过回合内能正常语音的时限（约 ' + limitS + ' 秒）：实战中这句等不到，会直接用兜底文案；现在仍播放给你听';
  let cls = 'ok';
  let tail;
  if (r.playError) {
    cls = 'err';
    tail = '✗ 语音没播出来：' + r.playError + (r.fellBackLocal ? '（已改用本机朗读播出）' : '');
  } else {
    tail = '✓ 语音播放完成（' + fmtS(r.playMs) + '）' + (r.fellBackLocal ? '·后端音色不可用，本机朗读兜底' : '');
  }
  spTest.value = { running: false, cls, msg: head + '\n' + tail };
}
function switchAuthMode(m) {
  authMode.value = m;
  stPass.value = '';
}
async function authAction(kind) {
  const user = stUser.value.trim();
  const pass = stPass.value;
  if (!user || !pass) { authMsg.value = { cls: 'err', text: '请填写账号与密码' }; return; }
  authMsg.value = { cls: '', text: kind === 'login' ? '登录中…' : '注册中…' };
  try {
    const r = await fetch('/api/conn/' + kind, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: user, password: pass }),
    }).then((x) => x.json());
    if (!r || !r.ok) {
      authMsg.value = { cls: 'err', text: (kind === 'login' ? '登录失败：' : '注册失败：') + ((r && r.error) || '未知错误') };
      return;
    }
    authMsg.value = { cls: 'ok', text: (kind === 'login' ? '登录成功：' : '注册成功：') + (r.user && r.user.name || user) };
    stPass.value = '';
    // 重新探测联动状态（conn.user 已变）
    const { probeConn } = await import('../composables/useConn.js');
    if (typeof probeConn === 'function') await probeConn();
    else await testServer();
  } catch (e) {
    authMsg.value = { cls: 'err', text: '请求失败：' + String((e && e.message) || e) };
  }
}
function logoutHint() {
  authMsg.value = { cls: '', text: '要退出登录，请清除本站的 Cookie（浏览器设置 → 站点数据）。' };
}
</script>

<template>
  <div id="settings" :class="{ on }">
    <div class="wrap">
      <div class="crumb"><a id="st-back" @click="$emit('back')">← 返回主界面</a> · 系统设置</div>
      <h1>系统设置</h1>
      <div class="sub">所有设置自动保存到浏览器（toonfight:settings-v1），下次进来不用再调 · 经 save/user-config.ini 注入引擎</div>
      <div id="st-tabs">
        <button v-for="[id, label] in tabs" :key="id" :data-pane="id" :class="{ on: tab === id }" @click="tab = id">{{ label }}</button>
      </div>

      <div class="stpane" :class="{ on: tab === 'keys' }" id="pane-keys">
        <!-- ★ 泛技能键位（2026-12-03） -->
        <div class="pane-title">泛技能键位</div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin:0 0 8px">
          战斗中按「技能 1~4」触发技能条对应技能的指令；「换组」切换技能页。
          默认：P1 = 1 / 2 / 3 / 4 + q(换组)，P2 = 7 / 8 / 9 / 0 + p(换组)。
          实体手柄：<b>右摇杆上下左右</b>选槽位并触发、<b>R3</b>（右摇杆按下）换组。</div>
        <div class="keygrid" id="skillgrid-p1">
          <div v-for="(k, i) in st.skillKeys.p1" :key="'sk1' + i" class="krow">
            <span>P1 技能 {{ i + 1 }}</span>
            <button :class="{ listen: skillCapturing && skillCapturing.p === 'p1' && skillCapturing.i === i }"
              @click="startSkillCapture('p1', i)">
              {{ skillCapturing && skillCapturing.p === 'p1' && skillCapturing.i === i ? '按任意键…' : codeLabel(k) }}</button>
          </div>
          <div class="krow">
            <span>P1 换组</span>
            <button :class="{ listen: skillCapturing && skillCapturing.p === 'p1' && skillCapturing.i === -1 }"
              @click="startSkillCapture('p1', -1)">
              {{ skillCapturing && skillCapturing.p === 'p1' && skillCapturing.i === -1 ? '按任意键…' : codeLabel(st.skillKeys.p1Next) }}</button>
          </div>
        </div>
        <div class="keygrid" id="skillgrid-p2" style="margin-top:10px">
          <div v-for="(k, i) in st.skillKeys.p2" :key="'sk2' + i" class="krow">
            <span>P2 技能 {{ i + 1 }}</span>
            <button :class="{ listen: skillCapturing && skillCapturing.p === 'p2' && skillCapturing.i === i }"
              @click="startSkillCapture('p2', i)">
              {{ skillCapturing && skillCapturing.p === 'p2' && skillCapturing.i === i ? '按任意键…' : codeLabel(k) }}</button>
          </div>
          <div class="krow">
            <span>P2 换组</span>
            <button :class="{ listen: skillCapturing && skillCapturing.p === 'p2' && skillCapturing.i === -1 }"
              @click="startSkillCapture('p2', -1)">
              {{ skillCapturing && skillCapturing.p === 'p2' && skillCapturing.i === -1 ? '按任意键…' : codeLabel(st.skillKeys.p2Next) }}</button>
          </div>
        </div>
        <div class="btns" style="display:flex;gap:10px;margin-top:12px">
          <button id="st-skreset" class="primary" style="flex:1;padding:10px 0;font-weight:900"
            @click="resetSkillKeys">恢复默认键位</button>
        </div>
        <div class="pane-title">玩家 1（P1）</div>
        <div class="keygrid" id="keygrid-p1">
          <div v-for="[act, label] in KEY_ACTIONS" :key="'p1' + act" class="krow">
            <span>P1 {{ label }}</span>
            <button :class="{ dup: dupToken('p1', act), listen: capturing && capturing.player === 'p1' && capturing.act === act }"
              @click="startKeyCapture('p1', act)">{{ capturing && capturing.player === 'p1' && capturing.act === act ? '按任意键…' : tokenLabel(st.keys.p1[act]) }}</button>
          </div>
        </div>
        <div class="pane-title" style="margin-top:16px">玩家 2（P2 · 本地双人时使用）</div>
        <div class="keygrid" id="keygrid-p2">
          <div v-for="[act, label] in KEY_ACTIONS" :key="'p2' + act" class="krow">
            <span>P2 {{ label }}</span>
            <button :class="{ dup: dupToken('p2', act), listen: capturing && capturing.player === 'p2' && capturing.act === act }"
              @click="startKeyCapture('p2', act)">{{ capturing && capturing.player === 'p2' && capturing.act === act ? '按任意键…' : tokenLabel(st.keys.p2[act]) }}</button>
          </div>
        </div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin-top:12px">
          点一下按键框，再按你想要的键即可改绑。<span style="color:#ffb4ad">红色</span>表示这个键被两个动作同时占用，请改开。
          键名枚举见引擎 KeyToStringLUT（UP/DOWN/LEFT/RIGHT/RETURN/RSHIFT 等）。</div>

      </div>

      <div class="stpane" :class="{ on: tab === 'perf' }" id="pane-perf">
        <div class="pane-title">性能 ↔ 质量（默认最佳性能）</div>
        <div class="presetrow" id="presetrow">
          <button v-for="(p, id) in PERF_PRESETS" :key="id" class="preset" :class="{ on: st.perf === id }" @click="pickPreset(id)">
            <b>{{ p.name }}</b><small v-html="p.desc"></small>
          </button>
        </div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin-top:12px">
          渲染分辨率越低，同一台机器帧率越高。默认按「最佳性能」启动：640×480 + 像素锐利渲染，
          老机器 / 内嵌浏览器也能跑满帧。画质档适合独显 + 独立浏览器全屏。</div>
      </div>

      <div class="stpane" :class="{ on: tab === 'pad' }" id="pane-pad">
        <div class="pane-title">已连接的手柄</div>
        <div class="setting-line" style="align-items:center">
          <label style="min-width:96px">启用手柄</label>
          <input type="checkbox" id="st-padon" style="width:18px;height:18px;accent-color:#ffc233"
            :checked="st.gamepad.on" @change="st.gamepad.on = $event.target.checked; st.save()">
          <span class="hint" style="flex:1">关闭后手柄输入被忽略（只用键盘）。开启后需要手柄已连接并在下方指定归属</span>
        </div>
        <div id="pad-devices">
          <div v-if="!gamepadState.devices.length" class="pad-dev-empty">
            <div class="t">未检测到手柄</div>
            <div class="d" v-if="!gamepadState.everSeen">
              请确认手柄已插好；<b>然后动一下摇杆或按任意按键</b>（浏览器对手柄是「惰性枚举」，
              不操作就检测不到，这是浏览器的机制不是故障）。<br>
              若仍检测不到：Windows 需 GameInput 服务运行（管理员 PowerShell 执行
              <code>Start-Service GameInputSvc</code>）。
            </div>
            <div class="d" v-else>手柄曾被检测到但现在不可见 —— 可能被拔掉，或被别的程序独占。</div>
          </div>
          <div v-for="d in gamepadState.devices" :key="d.index" class="pad-dev">
            <div class="hd">
              <b>{{ padDisplayName(d) }}</b>
              <span class="tag" :class="{ std: d.mapping === 'standard' }">{{ d.mapping === 'standard' ? '标准映射' : '非标准映射' }}</span>
              <span class="tag">槽位 {{ d.index }}</span>
              <span class="tag">{{ d.buttonCount }} 键 / {{ d.axisCount }} 轴</span>
              <span class="tag" v-if="d.hasRumble">支持震动</span>
            </div>
            <div class="live">
              <span class="lb">实时输入</span>
              <span v-if="!padLiveNames(d.index).length" class="lv none">（无 —— 动一下手柄）</span>
              <span v-for="n in padLiveNames(d.index)" :key="n" class="lv on">{{ n }}</span>
            </div>
          </div>
        </div>

        <div class="pane-title" style="margin-top:16px">玩家归属</div>
        <div class="setting-line"><label>P1 使用</label>
          <select id="st-p1pad" :value="String(st.gamepad.p1Slot)"
            @change="st.gamepad.p1Slot = Number($event.target.value); st.save()">
            <option value="-1">不用手柄（键盘 P1）</option>
            <option v-for="d in gamepadState.devices" :key="'p1' + d.index" :value="String(d.index)">
              {{ padDisplayName(d) }}（槽位 {{ d.index }}）</option>
          </select></div>
        <div class="setting-line"><label>P2 使用</label>
          <select id="st-p2pad" :value="String(st.gamepad.p2Slot)"
            @change="st.gamepad.p2Slot = Number($event.target.value); st.save()">
            <option value="-1">不用手柄（键盘 P2）</option>
            <option v-for="d in gamepadState.devices" :key="'p2' + d.index" :value="String(d.index)">
              {{ padDisplayName(d) }}（槽位 {{ d.index }}）</option>
          </select></div>

        <div class="pane-title" style="margin-top:16px">按键映射</div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin:0 0 8px">
          点「录制」再按手柄上的键即可改绑；方向默认用左摇杆，拳默认用面键，攻击默认用肩键。
          <b>改完在下一局生效</b>（手柄配置在开打时写入引擎配置）。</div>
        <div class="pane-title" style="font-size:13px;margin:10px 0 6px">P1</div>
        <div class="keygrid" id="padgrid-p1">
          <div v-for="[act, label] in PAD_ACTIONS" :key="'p1' + act" class="krow">
            <span>P1 {{ label }}</span>
            <button :class="{ listen: padCapturing && padCapturing.player === 1 && padCapturing.act === act }"
              @click="startPadCapture(1, act)">
              {{ padCapturing && padCapturing.player === 1 && padCapturing.act === act ? '按手柄键…' : padBtnLabel(padMapOf(1)[act]) }}</button>
          </div>
        </div>
        <div class="pane-title" style="font-size:13px;margin:14px 0 6px">P2</div>
        <div class="keygrid" id="padgrid-p2">
          <div v-for="[act, label] in PAD_ACTIONS" :key="'p2' + act" class="krow">
            <span>P2 {{ label }}</span>
            <button :class="{ listen: padCapturing && padCapturing.player === 2 && padCapturing.act === act }"
              @click="startPadCapture(2, act)">
              {{ padCapturing && padCapturing.player === 2 && padCapturing.act === act ? '按手柄键…' : padBtnLabel(padMapOf(2)[act]) }}</button>
          </div>
        </div>
        <div class="pane-title" style="font-size:13px;margin:16px 0 6px">泛技能键（战斗中触发技能条）</div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin:0 0 8px">
          4 个槽位各绑一个手柄输入，按下即放对应泛技能；「换组」= 技能条翻页。
          默认右摇杆 ↑↓←→ = 技1-4、R3 = 换组。<b>改完立即生效</b>（战斗中的监听器每帧读设置）。</div>
        <div class="keygrid" id="padgrid-sk1">
          <div v-for="i in [1, 2, 3, 4]" :key="'sk1' + i" class="krow">
            <span>P1 技{{ i }}</span>
            <button :class="{ listen: padCapturing && padCapturing.player === 1 && padCapturing.act === 'sk' + i }"
              @click="startPadCapture(1, 'sk' + i)">
              {{ padCapturing && padCapturing.player === 1 && padCapturing.act === 'sk' + i ? '按手柄键…' : padBtnLabel(st.skillKeys.p1Pad[i - 1]) }}</button>
          </div>
          <div class="krow">
            <span>P1 换组</span>
            <button :class="{ listen: padCapturing && padCapturing.player === 1 && padCapturing.act === 'skNext' }"
              @click="startPadCapture(1, 'skNext')">
              {{ padCapturing && padCapturing.player === 1 && padCapturing.act === 'skNext' ? '按手柄键…' : padBtnLabel(st.skillKeys.p1PadNext) }}</button>
          </div>
        </div>
        <div class="keygrid" id="padgrid-sk2" style="margin-top:8px">
          <div v-for="i in [1, 2, 3, 4]" :key="'sk2' + i" class="krow">
            <span>P2 技{{ i }}</span>
            <button :class="{ listen: padCapturing && padCapturing.player === 2 && padCapturing.act === 'sk' + i }"
              @click="startPadCapture(2, 'sk' + i)">
              {{ padCapturing && padCapturing.player === 2 && padCapturing.act === 'sk' + i ? '按手柄键…' : padBtnLabel(st.skillKeys.p2Pad[i - 1]) }}</button>
          </div>
          <div class="krow">
            <span>P2 换组</span>
            <button :class="{ listen: padCapturing && padCapturing.player === 2 && padCapturing.act === 'skNext' }"
              @click="startPadCapture(2, 'skNext')">
              {{ padCapturing && padCapturing.player === 2 && padCapturing.act === 'skNext' ? '按手柄键…' : padBtnLabel(st.skillKeys.p2PadNext) }}</button>
          </div>
        </div>
        <div class="btns" style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
          <button id="st-pad-reset1" class="primary" style="flex:1;padding:10px 0;font-weight:900"
            @click="st.resetPadMap(1)">恢复 P1 默认</button>
          <button id="st-pad-reset2" class="primary" style="flex:1;padding:10px 0;font-weight:900"
            @click="st.resetPadMap(2)">恢复 P2 默认</button>
          <button id="st-pad-resetall" class="primary" style="flex:1;padding:10px 0;font-weight:900"
            @click="st.resetPadMap()">全部恢复默认</button>
        </div>
        <div v-if="padCaptureHit" class="hint" style="font-size:12px;color:var(--gold);margin-top:10px">
          ✓ 已把 P{{ padCaptureHit.player }} 的「{{ padActLabel(padCaptureHit.act) }}」
          设为 {{ padBtnLabel(padCaptureHit.name) }}</div>
      </div>

      <div class="stpane" :class="{ on: tab === 'personal' }" id="pane-personal">
        <div class="pane-title">画面与声音</div>
        <div class="setting-line"><label>渲染分辨率</label><span class="hint">[Video] GameWidth / GameHeight</span>
          <select id="st-res" v-model="st.resMode" @change="st.save()">
            <option v-for="[v, label] in RES_CHOICES" :key="v" :value="v">{{ label }}</option>
          </select></div>
        <div class="setting-line"><label>画面滤镜</label><span class="hint">立即生效</span>
          <select id="st-filter" v-model="st.filter" @change="st.save()">
            <option value="pixelated">锐利像素（放大不糊，性能更好）</option>
            <option value="smooth">平滑缩放（观感柔和，稍吃性能）</option>
          </select></div>
        <div class="setting-line" style="align-items:center">
          <label style="min-width:96px">精灵平滑</label>
          <input type="checkbox" id="st-videosmooth" style="width:18px;height:18px;accent-color:#ffc233"
            :checked="st.videoSmooth"
            @change="st.videoSmooth = $event.target.checked; st.save()">
          <span class="hint" style="flex:1">引擎渲染层精灵双线性过滤。关（默认）= 硬像素，像素风锐利；开 = 平滑插值，观感柔和。下一局生效</span>
        </div>
        <div class="setting-line"><label>虚拟手柄</label><span class="hint">默认显示 · auto=仅触屏显示</span>
          <select id="st-pad" v-model="st.pad" @change="st.save()">
            <option value="auto">跟随设备（触屏显示，桌面隐藏）</option>
            <option value="show">始终显示</option>
            <option value="hide">始终隐藏</option>
          </select></div>
        <div class="setting-line" style="align-items:center">
          <label style="min-width:96px">帧数显示</label>
          <input type="checkbox" id="st-fpsshow" style="width:18px;height:18px;accent-color:#ffc233"
            :checked="st.fpsShow"
            @change="st.fpsShow = $event.target.checked; st.save()">
          <span class="hint" style="flex:1">勾选后显示浮动帧数条（可拖动、位置记忆）。逻辑=引擎 tick 率（战斗期数据，游戏快慢的真相）；画面=呈现率。调试性能用，平时不必开，立即生效</span>
        </div>
        <div class="setting-line"><label>主音量</label><span class="hint">MasterVolume</span>
          <input type="range" id="st-vol-master" min="0" max="100" step="1" v-model.number="st.volume.master" @change="st.save()"><span class="val" id="st-vol-master-v">{{ st.volume.master }}%</span></div>
        <div class="setting-line"><label>音效音量</label><span class="hint">WavVolume</span>
          <input type="range" id="st-vol-wav" min="0" max="100" step="1" v-model.number="st.volume.wav" @change="st.save()"><span class="val" id="st-vol-wav-v">{{ st.volume.wav }}%</span></div>
        <div class="setting-line"><label>音乐音量</label><span class="hint">BGMVolume</span>
          <input type="range" id="st-vol-bgm" min="0" max="100" step="1" v-model.number="st.volume.bgm" @change="st.save()"><span class="val" id="st-vol-bgm-v">{{ st.volume.bgm }}%</span></div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin-top:12px">
          键位 / 分辨率 / 音量在<b style="color:var(--gold)">下一次开打</b>时生效（重开一局即可）；滤镜立即生效。</div>
      </div>

      <div class="stpane" :class="{ on: tab === 'battle' }" id="pane-battle">
        <div class="pane-title">战斗开场与发言</div>
        <div class="setting-line"><label>旁白文案源</label><span class="hint">过场/结算的旁白文字来源</span>
          <select id="st-narrsource" v-model="st.battle.narrSource" @change="st.save()">
            <option value="handwritten">手写文案（配置文件兜底）[handwritten]</option>
            <option value="agent">后端 agent 生成[agent]</option>
            <option value="auto">跟随 survival.json 每关配置[auto]</option>
            <option value="smart">智能：生存跟配置，对战用 agent[smart]</option>
          </select></div>
        <div class="setting-line"><label>开场发言</label><span class="hint">{{ speechHint }}</span>
          <select id="st-speech" v-model="st.battle.speech" @change="st.save()">
            <option value="text">文字气泡</option>
            <option value="voice">文字 + 语音朗读</option>
            <option value="backend">文字 + 后端语音</option>
            <option value="off">关闭</option>
          </select></div>
        <div id="st-speechtest" style="margin:4px 0 12px;display:flex;flex-direction:column;gap:8px;align-items:flex-start">
          <div style="display:flex;gap:8px;width:100%;align-items:center">
            <select id="st-speech-char" v-model="spChar"
              style="flex:1;min-width:0;padding:8px 10px;font-size:13px;background:#1c2433;border:1px solid #2e3a4e;border-radius:8px;color:#dfe6f2">
              <option value="">自动选角色（本局 P1 / 名册第一个）</option>
              <option v-if="!testChars.length" value="" disabled>（未绑定故事会话）</option>
              <option v-for="r in testChars" :key="r.charId" :value="r.charId">{{ r.name }}{{ r.profession ? ' · ' + r.profession : '' }}</option>
            </select>
            <button id="st-speech-test" :disabled="spTest.running" style="flex:none;cursor:pointer;font-family:inherit;font-size:13px;font-weight:700;padding:8px 16px;background:rgba(28,36,51,.6);border:1px solid #2e3a4e;border-radius:8px;color:#dfe6f2"
              @click="runSpeechTest">{{ spTest.running ? '测试中…' : '▶ 测试语音' }}</button>
          </div>
          <div v-if="spTest.msg" class="connstate" :class="spTest.cls" id="st-speech-test-msg"
            style="white-space:pre-line;line-height:1.8;font-size:12px;max-width:100%">{{ spTest.msg }}</div>
        </div>
        <div class="setting-line"><label>3 秒倒计时</label><span class="hint">开场 3-2-1</span>
          <select id="st-countdown" v-model="st.battle.countdown" @change="st.save()">
            <option value="on">开（开场 3-2-1）</option>
            <option value="off">关（直接开打）</option>
          </select></div>
        <div class="setting-line"><label>头顶悬浮头像</label><span class="hint">TF_HEAD 坐标包驱动</span>
          <select id="st-headavatar" :value="st.battle.headAvatar ? 'on' : 'off'"
            @change="st.battle.headAvatar = $event.target.value !== 'off'; st.save()">
            <option value="on">显示（实体头顶挂头像）</option>
            <option value="off">隐藏</option>
          </select></div>
        <div class="setting-line"><label>游戏难度</label><span class="hint">AI 对手强度 · 选人屏可单局临时改</span>
          <select id="st-difficulty" :value="String(st.battle.difficulty)"
            @change="st.battle.difficulty = Number($event.target.value); st.save()">
            <option value="1">简单(1)</option>
            <option value="3">一般(3)</option>
            <option value="6">困难(6)</option>
            <option value="8">地狱(8)</option>
          </select></div>
        <div class="setting-line"><label>快速开战</label><span class="hint">跳过入场动画</span>
          <input type="checkbox" id="st-fastintro" style="width:18px;height:18px;accent-color:#ffc233"
            :checked="st.battle.fastIntro"
            @change="st.battle.fastIntro = $event.target.checked; st.save()">
          <span class="hint" style="flex:1">跳过开场入场动画与等待（真机约省 5 秒），不影响站位与判定</span></div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin-top:12px">
          发言 agent 在本页内实现、调用后端大模型接口生成符合角色人设与故事世界观的台词；
          接口出错 / 超时会自动跳过，不影响战斗。发言按角色绑定与职业信息构造提示词。</div>
      </div>

      <div class="stpane" :class="{ on: tab === 'gameplay' }" id="pane-gameplay">
        <div class="pane-title">生存 AI 闯关</div>
        <div class="setting-line" style="align-items:center">
          <label style="min-width:96px">P1 自动闯关</label>
          <input type="checkbox" id="st-aisurv" style="width:18px;height:18px;accent-color:#ffc233"
            :checked="st.aiSurvival.on"
            @change="st.aiSurvival.on = $event.target.checked; st.save()">
          <span class="hint" style="flex:1">打勾后进入生存模式，P1 由 AI 接管自动闯关：赢一局后倒数 5 秒无操作自动继续，直到输了或通关</span>
        </div>
        <div class="setting-line" style="align-items:center">
          <label style="min-width:96px">闯关智能</label>
          <select id="st-aisurv-level" :value="String(st.aiSurvival.level)"
            @change="st.aiSurvival.level = Number($event.target.value); st.save()">
            <option value="1">简单(1)</option>
            <option value="3">一般(3)</option>
            <option value="6">困难(6)</option>
            <option value="8">地狱(8)</option>
          </select>
          <span class="hint" style="flex:1">闯关方 P1 的 AI 难度（对手难度仍按「生存难度=关卡×困难系数」计算）</span>
        </div>
        <div class="hint" style="font-size:11.5px;color:#5d687a;line-height:1.7;margin:10px 0 16px">
          入口照旧：主界面「生存」→选人（P1 选人后不用管，AI 自己打）→开始。闯关进度照常存档。</div>
        <div class="pane-title" style="margin-top:8px">角色自带 AI</div>
        <div class="setting-line" style="align-items:center">
          <label style="min-width:96px">职业级野 AI</label>
          <input type="checkbox" id="st-prowildai" style="width:18px;height:18px;accent-color:#ffc233"
            :checked="st.proWildAI"
            @change="st.proWildAI = $event.target.checked; st.save()">
          <span class="hint" style="flex:1">默认不勾选（屏蔽角色包自带隐藏 AI，完全由下方难度曲线控制）；勾选后放开角色自带职业级野 AI，且其出招触发率按当前档位「攻击欲望」缩放（如 99%=1% 概率不触发、100%=纯血原版、0%=不出手），下一局生效</span>
        </div>
        <div class="pane-title" style="margin-top:16px">AI 难度参数（高级）</div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.7;margin:6px 0 14px">
          每档可单独配置 <b>作弊率</b>（AI 直接执行招式指令的概率，%每帧，0%=禁用作弊）与
          <b>攻击欲望</b>（出招频率/接近意愿，0~100% 绝对值，0%=不主动进攻）。改完即时保存，<b>下一局生效</b>。</div>
        <div v-for="lv in [1, 3, 6, 8]" :key="'gp' + lv" class="setting-line" style="align-items:center">
          <label style="min-width:96px">{{ {1:'简单(1)',3:'一般(3)',6:'困难(6)',8:'地狱(8)'}[lv] }}</label>
          <span style="font-size:12px;color:#8a9ab5">作弊</span>
          <input type="text" inputmode="decimal" :id="'st-gp-cheat-' + lv" style="width:74px"
            :value="aiCheat(lv)"
            @input="setCheat(lv, $event.target.value)"
            @change="setCheat(lv, $event.target.value)">
          <span style="font-size:12px;color:#8a9ab5">欲望</span>
          <input type="text" inputmode="numeric" :id="'st-gp-aggr-' + lv" style="width:74px"
            :value="aiAggr(lv)"
            @input="setAggr(lv, $event.target.value)"
            @change="setAggr(lv, $event.target.value)">
          <span style="font-size:11px;color:#5d687a">%</span>
          <span v-if="isModified(lv)" style="font-size:11px;color:#ffc233">已改</span>
        </div>
        <div class="btns" style="display:flex;gap:10px;margin-top:16px">
          <button id="st-gp-reset" class="primary" style="flex:1;padding:10px 0;font-weight:900;letter-spacing:.14em"
            @click="st.resetAiProfile()">恢复全部默认</button>
        </div>
        <div class="hint" style="font-size:11.5px;color:#5d687a;margin-top:12px">
          「恢复全部默认」= 四档填回内置值（作弊 0.3%/1%/5%/10.7%，欲望 14/34/66/86 —— 各档本就不同）。</div>
      </div>

      <div class="stpane" :class="{ on: tab === 'account' }" id="pane-account">
        <div class="pane-title">后端服务连接</div>
        <div class="connbox">
          <div class="connrow">
            <input type="text" id="st-server" placeholder="后端服务地址，例如 http://127.0.0.1:60002" v-model="serverUrl">
            <button id="st-server-save" @click="saveServer">保存</button>
            <button id="st-server-test" @click="testServer">测试连接</button>
          </div>
          <div><span class="connstate" :class="serverState.cls" id="st-server-state">{{ serverState.text }}</span></div>
        </div>
        <div class="setting-line tf-version-row" id="st-version">
          <span>App:<span v-if="appVersion">&nbsp;v{{ appVersion }}</span></span>
          <span class="vsep">|</span>
          <span>Web:<span v-if="webVersion">&nbsp;v{{ webVersion }}</span></span>
        </div>
        <div class="pane-title" style="margin-top:18px">账号</div>
        <div class="tab2" id="st-auth-tabs">
          <button id="st-tab-login" :class="{ on: authMode === 'login' }" @click="switchAuthMode('login')">登录</button>
          <button id="st-tab-register" :class="{ on: authMode === 'register' }" @click="switchAuthMode('register')">注册</button>
        </div>
        <div class="connbox">
          <div class="connrow">
            <input type="text" id="st-user" placeholder="账号（2–32 个字符）" autocomplete="username" v-model="stUser">
            <input type="password" id="st-pass" placeholder="密码（6–64 个字符）" :autocomplete="authMode === 'login' ? 'current-password' : 'new-password'" v-model="stPass">
          </div>
          <div class="connrow">
            <button class="primary" id="st-login" @click="authAction('login')">登 录</button>
            <button class="primary" id="st-register" @click="authAction('register')">注 册</button>
            <button id="st-logout" @click="logoutHint">退出登录</button>
          </div>
          <div class="formmsg" :class="authMsg.cls" id="st-auth-msg">{{ authMsg.text }}</div>
        </div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin-top:12px">
          账号用于拉取你的故事会话与角色。密码只在本机提交给本页的本地代理，
          由代理转交后端——页面与浏览器存储都不会留下后端 token。</div>
      </div>

      <div class="stpane" :class="{ on: tab === 'mcp' }" id="pane-mcp">
        <div class="pane-title">MCP 服务（AI 助手接入）</div>
        <div class="hint" style="font-size:12px;color:#6f7b8d;line-height:1.8;margin-bottom:12px">
          MCP 让外部 AI 助手（Claude Code 等）操作这个游戏：按资产集切换角色、绑定故事会话。
          服务跑在<b>本机（手机）</b>，同一 WiFi 下的助手可用 <code id="mcp-addr">—</code> 连接。
          PC 浏览器里没有原生服务，这一页会提示不可用。</div>
        <div class="connbox">
          <div><span class="connstate idle" id="mcp-state">PC 环境不可用（手机 APK 内有效）</span></div>
        </div>
      </div>

      <div class="stfoot">
        <button id="st-reset">恢复默认</button>
        <button class="primary" id="st-done" @click="$emit('back')">完成，返回主界面</button>
      </div>
    </div>
  </div>
</template>
