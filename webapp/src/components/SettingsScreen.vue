<script setup>
// SettingsScreen：系统设置 6 页签（旧 #settings l.1393-1564 + 接线 l.3229-3405）
// 键位捕获/性能档/音量走 settingsStore（响应式）；id 全保留（probe-story-settings 零改动）
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useSettingsStore, PERF_PRESETS, RES_CHOICES, KEY_ACTIONS } from '../stores/settings.js';
import { useConnStore } from '../stores/conn.js';
import { CODE2INI, tokenLabel } from '../composables/settingsLabels.js';

defineProps({ on: Boolean });
defineEmits(['back']);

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
  ['keys', '键位配置'], ['perf', '性能配置'], ['personal', '个性化配置'],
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
function onKeydown(e) {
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
onMounted(async () => {
  document.addEventListener('keydown', onKeydown, true);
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
            <option value="handwritten">手写文案（配置文件兜底）</option>
            <option value="agent">后端 agent 生成</option>
            <option value="auto">跟随 survival.json 每关配置</option>
          </select></div>
        <div class="setting-line"><label>开场发言</label><span class="hint">agent 流式生成，出错/超时自动跳过</span>
          <select id="st-speech" v-model="st.battle.speech" @change="st.save()">
            <option value="text">文字气泡</option>
            <option value="voice">文字 + 语音朗读</option>
            <option value="backend">文字 + 后端语音</option>
            <option value="off">关闭</option>
          </select></div>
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
          <input type="number" :id="'st-gp-cheat-' + lv" min="0" max="100" step="0.1" style="width:74px"
            :value="aiCheat(lv)"
            @input="setCheat(lv, $event.target.value)"
            @change="setCheat(lv, $event.target.value)">
          <span style="font-size:12px;color:#8a9ab5">欲望</span>
          <input type="number" :id="'st-gp-aggr-' + lv" min="0" max="100" step="1" style="width:74px"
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
