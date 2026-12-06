// 发言 agent + 语音（旧 index.html l.6285-6430 平移；2026-12-06 重构）。
//
// 2026-12-06 用户反馈三连（真机 PLU110 实锤）：
//   ① 「选了文字+语音但没有语音」—— 语音原来只在 agentSay 成功路径里调 speechSynthesis；
//      兜底/回合/加载/结算全是纯文字 showSpeech；而且 Android WebView 根本没有 speechSynthesis
//      （window.speechSynthesis === undefined，Chromium issue 40417848）。
//   ② 「回合开始双方都发言，只有 p2 发言」—— 手机版原生 ConnApi 把 /api/conn/agent/* 全回
//      「暂不支持」→ agent 必失败 → 回合开始兜底只给 P2 一条。
//   ③ 「加载中的文案和结算的文案也交给 p1 或者 p2 的角色发言」—— 局级三条改成角色台词
//      （加载=P1 入场 / 揭幕=P2 叫阵 / 结算=胜者感言），带头像名字，带语音。
// 现在的口径：
//   - 提示词在前端（speechPrompts.js 单一源），走通用通道 /api/conn/agent/chat
//     （PC=serve.cjs，APK=原生 ConnApi 透传），改提示词不动 Java、PC 不重启 8100。
//   - 语音统一出口 speakLines：所有气泡/加载台词/结算横幅都经它朗读，串行不抢话。
//     档位 settings.battle.speech：text=只出字；voice=文字+语音朗读；backend=文字+后端音色；off=关。
//     voice 的朗读者：PC 浏览器=speechSynthesis；APK=原生 Tts 插件（系统 TTS 引擎）。
import { useConnStore } from '../stores/conn.js';
import { useSettingsStore } from '../stores/settings.js';
import { useBattleStore } from '../stores/battle.js';
import { useSurvStore } from '../stores/surv.js';
import { shared } from '../state/shared.js';
import { buildSpeechRequest, cleanLine } from './speechPrompts.js';
// 说话人（名字/头像）与头像条同一口径（faceInfo）；battleLayer 对本模块只有动态 import，不成环
import { faceInfo } from './battleLayer.js';
import { hydrateImgSrcs } from './useImgSrc.js';

// ---------------------------------------------------------------- 观测（探针 / 真机 CDP 诊断）
const LOG = [];
function slog(ev, extra) {
  LOG.push(Object.assign({ t: Date.now(), ev }, extra || {}));
  if (LOG.length > 120) LOG.shift();
  window.__tfSpeechLog = LOG;
}

// ---------------------------------------------------------------- 语音状态
const VO = {
  seq: 0,          // 朗读条目自增 id
  queue: [],       // 待读 [{id, side, text}]
  cur: 0,          // 正在读的条目 id（0=空闲）
  gen: 0,          // 代号：每次清队 +1，被清掉的旧朗读回调凭它作废
  ac: null,        // 后端语音进行中的 fetch（清队时 abort）
  audio: null,     // 后端语音 Audio
  utter: null,     // 浏览器朗读 utterance（必须持有引用，Chrome 对被 GC 的不回调）
  timers: new Set(),
  revealed: false, // 揭幕已发生：加载期台词不再补显/补读
  pendingStart: null, // 回合开始台词的等待凭证（回合已结束就作废）
};
let lastCancelAt = 0;   // 浏览器 speechSynthesis 上次 cancel 的时刻
let zhVoice;            // 浏览器中文音色缓存（undefined=未取，null=没有）

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 播放看护定时器（stopSpeech 会统一清掉——被清队的那条朗读不该再靠看护超时收尾） */
function setTimer(fn, ms) {
  const id = setTimeout(() => { VO.timers.delete(id); fn(); }, ms);
  VO.timers.add(id);
  return id;
}
function clearTimers() {
  for (const id of VO.timers) clearTimeout(id);
  VO.timers.clear();
}
/** 等一个 Promise 最多 ms：超时/异常都回 null（不取消底层请求）。
 *  ⚠️ 这里用普通定时器，不能进 VO.timers——清队时会把「等台词」的逻辑定时器一起清掉造成悬挂 */
function within(p, ms) {
  return new Promise((resolve) => {
    let fin = false;
    const end = (v) => { if (fin) return; fin = true; resolve(v == null ? null : v); };
    setTimeout(() => end(null), ms);
    Promise.resolve(p).then(end, () => end(null));
  });
}
function speechMode() {
  try { return useSettingsStore().battle.speech || 'text'; } catch { return 'text'; }
}
function isNative() {
  try {
    const cap = window.Capacitor;
    return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  } catch { return false; }
}
/** 原生 Tts 插件（APK 才有；PC/浏览器回 null） */
function nativeTts() {
  if (!isNative()) return null;
  try { return (window.Capacitor.Plugins && window.Capacitor.Plugins.Tts) || null; } catch { return null; }
}

/** 语音能力自检（设置页提示 / 探针）：
 *  via=native（APK，系统 TTS 引擎）| browser（speechSynthesis）| none */
export async function ttsStatus() {
  const tts = nativeTts();
  if (tts) {
    try {
      const s = await within(tts.status(), 5000);
      return Object.assign({ via: 'native' }, s || { available: false, error: 'Tts 插件无响应' });
    } catch (e) { return { via: 'native', available: false, error: String((e && e.message) || e) }; }
  }
  try {
    if (window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
      return { via: 'browser', available: true, voices: (window.speechSynthesis.getVoices() || []).length };
    }
  } catch { /* 落到 none */ }
  return { via: 'none', available: false, error: '此环境没有语音合成能力' };
}

/** 浏览器中文音色：getVoices 是异步的（voiceschanged 才有），优先本地音色（网络音色 15s 截断且有 "pause" 怪癖） */
function pickZhVoice() {
  try {
    const syn = window.speechSynthesis;
    if (!syn) return null;
    if (zhVoice === undefined) {
      // voiceschanged 可能不触发：挂一次事件 + 超时后再取，取到就缓存
      const retry = () => { zhVoice = undefined; pickZhVoice(); };
      try { if (!syn.onvoiceschanged) syn.onvoiceschanged = retry; } catch { /* 只读属性 */ }
      if (!VO._voiceTried) { VO._voiceTried = true; setTimeout(retry, 1500); }
      const zh = (syn.getVoices() || []).filter((v) => /^zh\b/i.test(v.lang || ''));
      zhVoice = zh.find((v) => v.localService && /^zh[-_]CN/i.test(v.lang))
        || zh.find((v) => v.localService) || zh[0] || null;
    }
    return zhVoice;
  } catch { return null; }
}

/** 停止朗读并清空待读队列（新对局/新回合/清场时调） */
export function stopSpeech() {
  VO.gen++;
  VO.queue.length = 0;
  VO.cur = 0;
  clearTimers();
  if (VO.ac) { try { VO.ac.abort(); } catch { /* 已完成 */ } VO.ac = null; }
  try { if (VO.audio) VO.audio.pause(); } catch { /* 未播放 */ }
  const tts = nativeTts();
  if (tts) { try { tts.stop(); } catch { /* 插件异常不影响 */ } }
  try {
    if (window.speechSynthesis) { window.speechSynthesis.cancel(); lastCancelAt = Date.now(); }
  } catch { /* 无朗读能力 */ }
  slog('stop', {});
}

/** 朗读入口（唯一）：lines=[{side,text}] 串行朗读。
 *  flush=true（默认）先清掉还没读的（上一场合的台词不该压到这一场）；
 *  flush=false 排在当前朗读后面——积压超过 1 条时直接丢弃（随机台词不抢话）。 */
export function speakLines(lines, opt) {
  const flush = !opt || opt.flush !== false;
  const mode = speechMode();
  const ls = (Array.isArray(lines) ? lines : [lines]).filter((l) => l && l.text);
  if (!ls.length) return;
  if (mode !== 'voice' && mode !== 'backend') return;
  if (!flush && VO.queue.length + (VO.cur ? 1 : 0) > 1) { slog('drop', { side: ls[0].side }); return; }
  if (flush) stopSpeech();
  for (const l of ls) VO.queue.push({ id: ++VO.seq, side: l.side, text: String(l.text).slice(0, 120) });
  pump();
}

async function pump() {
  if (VO.cur) return;
  for (;;) {
    const item = VO.queue.shift();
    if (!item) { VO.cur = 0; return; }
    const gen = VO.gen;
    VO.cur = item.id;
    slog('speak', { side: item.side, text: item.text, mode: speechMode(), via: nativeTts() ? 'native' : 'browser' });
    try {
      if (speechMode() === 'backend') await playBackend(item);
      else await speakLocal(item, gen);
    } catch { /* 单条失败不影响后续 */ }
    // 期间被 stopSpeech 清队：新 pump 已在跑，这条旧流水线直接退
    if (gen !== VO.gen) return;
  }
}

/** 档位 voice：APK=原生 Tts（系统引擎；speak 读完才 resolve）；浏览器=speechSynthesis */
async function speakLocal(item, gen) {
  const tts = nativeTts();
  if (tts) {
    const r = await within(tts.speak({ text: item.text, lang: 'zh-CN', rate: 1.1 }), 25000);
    slog((r && r.ok === false) ? 'tts-err' : 'tts-done', { side: item.side, error: r && r.error });
    return;
  }
  if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
    slog('tts-none', { side: item.side });
    return;
  }
  // Chrome：cancel() 之后立刻 speak() 会被吞（Chromium issue 41436964），隔 90ms
  await sleep(Math.max(0, 90 - (Date.now() - lastCancelAt)));
  if (gen !== VO.gen) return;
  const voice = pickZhVoice();
  await new Promise((resolve) => {
    let fin = false;
    const end = () => { if (fin) return; fin = true; clearTimers(); resolve(); };
    let u;
    try { u = new SpeechSynthesisUtterance(item.text); } catch { end(); return; }
    u.lang = 'zh-CN';
    u.rate = 1.1;
    if (voice) u.voice = voice;
    u.onend = end;
    u.onerror = end;
    VO.utter = u;
    setTimer(end, 25000);
    try { window.speechSynthesis.speak(u); } catch { end(); }
  });
}

/** 档位 backend：后端按角色音色合成（/api/conn/agent/tts → /game/streamvoice）。
 *  返回 {ok, error?, bytes?}：对局 pump 忽略返回值（失败静默），设置页测试要如实报错。
 *  item.charId 可选直通（设置页测试没开打、battle.curP1 为空时用它指定角色）。 */
async function playBackend(item) {
  const conn = useConnStore();
  const battle = useBattleStore();
  const charId = item.charId || (item.side === 'p1' ? (battle.curP1 || '') : (battle.curP2 || ''));
  const c = (((conn.roster && conn.roster.storyChars) || []).find((x) => x.charId === charId)) || null;
  if (!c) return { ok: false, error: '没有该侧的开打角色' };
  const push = (x) => {
    (window.__tfVoiceLog = window.__tfVoiceLog || []).push(Object.assign({ side: item.side, t: Date.now() }, x));
  };
  const roleMeta = conn.storyRoles.find((r) => r.name === c.name) || {};
  const v = roleMeta.voice || {};
  if (!v || (!v.mode && !v.referenceAudioPath)) { push({ ev: 'novoice' }); slog('backend-novoice', { side: item.side }); return { ok: false, error: '该角色没配置后端音色（会话角色的 voice 字段为空），后端合成不了' }; }
  // ★ 2026-12-06 后端实测：mode=text + voicePresetId（story_std_male 之类）后端一律 400
  //   「Param Incorrect」；**只有带 referenceAudioPath 的 clone 方式能合成成功**。
  //   而后端存的 voiceMode 常与实际可用形态对不上（林羽/许飞都是 mode=text 却带参考音频）。
  //   所以：只要有参考音频就走 clone，没有才按 mode 走（preset/mix/prompt_voice）。
  const refPath = String(v.referenceAudioPath || '').trim();
  const effMode = refPath ? 'clone' : (v.mode || 'clone');
  const ac = new AbortController();
  VO.ac = ac;
  let r;
  try {
    r = await fetch('/api/conn/agent/tts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ac.signal,
      body: JSON.stringify({
        text: item.text, speed: 1.1,
        voice: {
          mode: effMode,
          presetId: v.presetId || '',
          referenceAudioPath: refPath,
          referenceText: v.referenceText || '',
          promptText: v.promptText || '',
          mixVoices: v.mixVoices || [],
        },
      }),
    });
  } catch (e) { push({ ev: 'exc', error: e && e.message }); slog('backend-err', { side: item.side, error: e && e.message }); return { ok: false, error: '语音请求失败：' + ((e && e.message) || e) }; }
  if (VO.ac === ac) VO.ac = null;
  if (!r.ok) { push({ ev: 'http' + r.status }); slog('backend-err', { side: item.side, error: 'http' + r.status }); return { ok: false, error: '语音接口 HTTP ' + r.status }; }
  const ct = r.headers.get('content-type') || '';
  if (!/^audio\//.test(ct)) {
    const j = await r.json().catch(() => null);
    push({ ev: 'err', error: j && j.error });
    slog('backend-err', { side: item.side, error: (j && j.error) || 'no-audio' });
    return { ok: false, error: (j && j.error) || '后端没返回音频流' };
  }
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  await new Promise((resolve) => {
    try { if (VO.audio) VO.audio.pause(); } catch { /* 未播放 */ }
    let fin = false;
    const end = () => { if (fin) return; fin = true; URL.revokeObjectURL(url); resolve(); };
    const a = new Audio(url);
    a.volume = 1;
    VO.audio = a;
    a.onended = end;
    a.onerror = end;
    a.play().then(() => push({ ev: 'play', bytes: blob.size, ct })).catch((e) => { push({ ev: 'playfail', error: e && e.message }); end(); });
    // pause 只会来自 stopSpeech（清队）；音频时长未知：60s 硬上限
    a.addEventListener('pause', end);
    setTimeout(end, 60000);
  });
  return { ok: true, bytes: blob.size };
}

// ---------------------------------------------------------------- 说话人
/** 该侧实际开打的 story 角色（按 battle.curP1/curP2 反查，与头像条同口径） */
function roleOf(side) {
  const conn = useConnStore();
  const battle = useBattleStore();
  const charId = side === 'p1' ? (battle.curP1 || '') : (battle.curP2 || '');
  return (((conn.roster && conn.roster.storyChars) || []).find((x) => x.charId === charId)) || null;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) =>
  ({ '&': '&amp;', '<': '&lt;', '"': '&quot;', "'": '&#39;' }[ch]));

/** 说话人行（头像 + 名字 + 台词）：el 下生成 .spk（.av 头像格 + b 名字）+ .t 台词。
 *  头像源同头像条（故事头像 → 无则首字）；原生 APK 由 hydrateImgSrcs 换 blob URL。 */
export function renderSpeakerLine(el, side, text) {
  if (!el) return;
  let f = { glyph: '?', name: side === 'p1' ? 'P1' : 'P2' };
  try { f = faceInfo(side); } catch { /* store 未就绪用占位 */ }
  el.classList.toggle('p2', side === 'p2');
  el.innerHTML = '<span class="spk"><span class="av">' + f.glyph + '</span><b>' + esc(f.name) + '</b></span>' +
    '<span class="t">' + esc(text) + '</span>';
  try { hydrateImgSrcs(el); } catch { /* 图片解析失败保留首字 */ }
}

// ---------------------------------------------------------------- 打字机气泡
/** 打字机气泡（旧 showSpeech 口径：line + <b>名</b><span>文</span>，55ms/字，最多 2 条）。
 *  opts.flush=false 朗读不插队（排在当前朗读后面）；opts.mute=true 只出字不读。 */
export function showSpeech(side, text, stream, opts) {
  const speechEl = document.getElementById('speech');
  if (!speechEl || !text) return;
  const line = document.createElement('div');
  line.className = 'line ' + side;
  const b = document.createElement('b');
  b.textContent = faceInfo(side).name;
  const span = document.createElement('span');
  line.appendChild(b);
  line.appendChild(span);
  speechEl.classList.add('on');
  speechEl.appendChild(line);
  while (speechEl.children.length > 2) {
    const old = speechEl.firstChild;
    if (old && old._tw) clearInterval(old._tw);
    speechEl.removeChild(old);
  }
  const done = () => setTimeout(() => {
    line.remove();
    if (!speechEl.children.length) speechEl.classList.remove('on');
  }, 6000);
  if (stream) {
    let i = 0;
    const t = setInterval(() => {
      i += 1;
      span.textContent = String(text).slice(0, i);
      if (i >= String(text).length) { clearInterval(t); done(); }
    }, 55);
    line._tw = t;
  } else {
    span.textContent = text;
    done();
  }
  slog('bubble', { side, text: String(text).slice(0, 60) });
  if (!(opts && opts.mute)) speakLines([{ side, text }], { flush: !(opts && opts.flush === false) });
}

// ---------------------------------------------------------------- agent 通道
/** 世界观上下文（发言 agent 的「# 世界观」一节） */
function worldText() {
  const conn = useConnStore();
  const parts = [];
  if (conn.storyName) parts.push('故事：《' + conn.storyName + '》');
  if (conn.storyIntro) parts.push(String(conn.storyIntro).slice(0, 600));
  const cs = (conn.roster && conn.roster.storyChars) || [];
  if (cs.length) {
    parts.push('登场角色：' + cs.slice(0, 8)
      .map((x) => x.name + (x.profession ? '（' + x.profession + '）' : '')).join('、'));
  }
  return parts.join('\n');
}

/** agent 生成一句台词（提示词前端构造 → /api/conn/agent/chat → 后端 plugin-llm）。
 *  任何一步失败/超时都回 null（调用方走兜底），绝不抛。没有故事人设（纯本地 MUGEN 对战）直接 null。 */
async function requestSpeech(o) {
  try {
    const conn = useConnStore();
    if (!conn.on || !conn.roster) return null;
    const c = roleOf(o.side);
    if (!c) return null;
    const roleMeta = conn.storyRoles.find((r) => r.name === c.name) || {};
    const req0 = buildSpeechRequest({
      side: o.side, kind: o.kind, storyName: conn.storyName,
      worldText: worldText(), extraContext: o.extraContext,
      role: {
        name: c.name,
        profession: c.profession || roleMeta.profession || '',
        description: c.description || roleMeta.description || '',
        roleType: c.roleType || roleMeta.roleType || 'npc',
        skills: roleMeta.skills || [],
      },
    });
    const r = await fetch('/api/conn/agent/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(o.timeoutMs || 15000),
      body: JSON.stringify({
        systemPrompt: req0.input.systemPrompt,
        userPrompt: req0.input.userPrompt,
        aiConfigKey: req0.aiConfigKey,
      }),
    }).then((x) => x.json());
    const text = (r && r.ok) ? cleanLine(r.text) : '';
    slog(text ? 'agent-ok' : 'agent-fail', { side: o.side, kind: o.kind, text: (text || '').slice(0, 40), error: (r && !r.ok && r.error) || undefined });
    return text ? text.slice(0, 120) : null;
  } catch (e) {
    slog('agent-fail', { side: o.side, kind: o.kind, error: (e && e.name) || 'error' });
    return null;
  }
}

/** 过程台词（开场随机发言等）：agent 生成 → 气泡。随机台词朗读不插队。 */
export async function agentSay(side, kind) {
  try {
    const st = useSettingsStore();
    if (st.battle.speech === 'off') return;
    const text = await requestSpeech({ side, kind, timeoutMs: 15000 });
    if (text) showSpeech(side, text, kind !== 'random', { flush: kind !== 'random' });
  } catch { /* 任何异常直接跳过 */ }
}

// ---------------------------------------------------------------- 局级台词（加载 / 揭幕 / 结算）
/** 本局旁白文案源是否走 agent（四态：handwritten / agent / auto / smart，口径同设置页） */
export function narrUseAgent() {
  const src = speechNarrSource();
  if (src === 'agent') return true;
  if (src === 'smart') return shared.MODE !== 'survival' || stageNarrSource() === 'agent';
  if (src === 'auto') return shared.MODE === 'survival' && stageNarrSource() === 'agent';
  return false;
}
function speechNarrSource() {
  try { return useSettingsStore().battle.narrSource || 'handwritten'; } catch { return 'handwritten'; }
}

/** 开打入口（beginMatch 调）：清上一局的朗读/台词 → 后台预生成本局四句
 *  （加载 P1 入场 / 揭幕 P2 叫阵 / 结算 P1 胜 / 结算 P2 胜，仅 agent 档）→ 加载画面显示第一句。 */
export function startMatchSpeech() {
  try {
    stopSpeech();
    clearInterval(battleIntro._t);
    battleIntro._t = 0;
    VO.revealed = false;
    VO.pendingStart = null;
    const el = document.getElementById('loadnarr');
    if (el) { el.innerHTML = ''; el.classList.remove('on', 'p2'); }
    window.__tfIntroPair = null;
    window.__tfRoundSpeech = null;
    window.__tfMatchEndLine = null;
    const mn = { intro: null, face: null, winP1: null, winP2: null };
    if (narrUseAgent()) {
      mn.intro = requestSpeech({ side: 'p1', kind: 'intro', timeoutMs: 25000 });
      mn.face = requestSpeech({ side: 'p2', kind: 'face', timeoutMs: 25000 });
      mn.winP1 = requestSpeech({ side: 'p1', kind: 'win', timeoutMs: 25000 });
      mn.winP2 = requestSpeech({ side: 'p2', kind: 'win', timeoutMs: 25000 });
    }
    window.__tfMatchNarr = mn;
    showLoadingNarr();
    return mn;
  } catch { return null; }
}

/** 【需求①】两条不同的手写 intro（加载期第 1 条 + 揭幕第 2 条）。
 *  一次洗牌缓存 window.__tfIntroPair——两次调用不会重复同一条；池不足 2 条时 b=null
 *  （揭幕不再重复显示加载期那条）。 */
async function prepareIntroPair() {
  if (window.__tfIntroPair) return window.__tfIntroPair;
  const { matchNarrPool } = await import('./survival.js');
  const list = matchNarrPool('intro').slice();
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  window.__tfIntroPair = [list[0] || null, list.length > 1 ? list[1] : null];
  return window.__tfIntroPair;
}

/** 【需求①】加载中（#ready 遮罩 #loadnarr）就由 P1 说本局第一句：
 *  agent 档等预生成的 intro（最多 8s，加载画面反正要挂几秒），没有/超时回落手写第 1 条。 */
export function showLoadingNarr() {
  try {
    const el = document.getElementById('loadnarr');
    if (!el) return;
    const mn = window.__tfMatchNarr || {};
    const pick = narrUseAgent() ? within(Promise.resolve(mn.intro), 8000) : Promise.resolve(null);
    pick.then((t) => (t ? t : prepareIntroPair().then(([a]) => a)))
      .then((t) => {
        if (!t || VO.revealed) return;   // 揭幕已发生：加载画面撤了，不补显也不补读
        renderSpeakerLine(el, 'p1', t);
        el.classList.add('on');
        slog('loading-line', { side: 'p1', text: t.slice(0, 40) });
        speakLines([{ side: 'p1', text: t }]);
      })
      .catch(() => { });
  } catch { /* 加载期台词失败不影响开打 */ }
}

/** 整局结算台词（胜者说）：agent 档取预生成缓存（最多再等 waitMs），否则手写 win/lose 池。
 *  结果缓存 window.__tfMatchEndLine（横幅与结算面板共用同一句）。 */
export async function matchEndLine(winner, waitMs = 4000) {
  const side = winner === 1 ? 'p1' : 'p2';
  if (window.__tfMatchEndLine && window.__tfMatchEndLine.side === side) return window.__tfMatchEndLine;
  let text = '';
  if (narrUseAgent()) {
    const mn = window.__tfMatchNarr || {};
    text = await within(Promise.resolve(winner === 1 ? mn.winP1 : mn.winP2), waitMs);
  }
  if (!text) {
    try { text = (await import('./survival.js')).matchNarr(winner === 1 ? 'win' : 'lose') || ''; } catch { /* 无配置 */ }
  }
  if (!text) return { side, text: '' };
  // 面板稍后（waitMs=0）再来取：没等到 agent 时保留这次的手写结果
  if (waitMs > 0) window.__tfMatchEndLine = { side, text };
  return { side, text };
}

// ---------------------------------------------------------------- 回合台词
/** 回合开始台词等 agent 的上限：TF_ROUND 在回合宣告（roundstate 1）时就发，
 *  引擎的 ROUND N / FIGHT 宣告约 2s，再给 6s 足够；超时双方各走一条兜底。 */
const ROUND_START_WAIT = 8000;
/** 设置页「测试语音」的同口径提示：实战中回合开始台词最多等这么久，超过就走兜底文案 */
export const ROUND_SPEECH_LIMIT_MS = ROUND_START_WAIT;
/** 回合结束台词在 TF_OVER 之后最多再等这么久（预生成请求本身最多 25s） */
const ROUND_END_WAIT = 4000;

// 回合台词兜底池（agent 不可用 / 超时 / 没有故事人设）：配置可覆盖——
// survival.json / mapping.versus 里写 roundStart / roundEnd 数组即优先生效。
const FALLBACK_LINES = {
  roundStart: [
    '来吧，这一回合我不会留手。',
    '重新摆好架势——上了！',
    '还没完，再来一回合！',
    '站稳了，我要进攻了。',
    '分个高下吧，就现在。',
    '这一回合，换个打法。',
  ],
  roundEnd: [
    '这一回合，是我赢了。',
    '起来，我们还没打完。',
    '就这点本事吗？',
    '下一回合也一样。',
    '站好，别倒下。',
  ],
};
async function pickFallback(kind, exclude) {
  let pool = [];
  try { pool = (await import('./survival.js')).matchNarrPool(kind) || []; } catch { /* 无配置 */ }
  if (!pool.length) pool = FALLBACK_LINES[kind] || [];
  const c = pool.filter((x) => x && x !== exclude);
  const list = c.length ? c : pool;
  return list.length ? list[Math.floor(Math.random() * list.length)] : '';
}

/** 【需求③】回合发言预生成（TF_ROUND 时后台）：roundStart / roundEnd × 双方视角共 4 份并发，
 *  缓存 window.__tfRoundSpeech。speech=off / 无联动只回空壳（showRoundStart 不出字）。 */
export function prefetchRoundSpeech() {
  try {
    const conn = useConnStore();
    const st = useSettingsStore();
    const on = conn.on && st.battle.speech !== 'off' && !!conn.roster;
    const req = (side, kind, ms) => (on ? requestSpeech({ side, kind, timeoutMs: ms }) : Promise.resolve(null));
    const rs = {
      startP1: req('p1', 'roundStart', ROUND_START_WAIT),
      startP2: req('p2', 'roundStart', ROUND_START_WAIT),
      endP1: req('p1', 'roundEnd', 25000),
      endP2: req('p2', 'roundEnd', 25000),
    };
    window.__tfRoundSpeech = rs;
    return rs;
  } catch { return {}; }
}

/** 【需求③】回合开始发言——双方各一句（用户拍板「回合开始是双方都发言」）：
 *  agent 回来的用 agent；没回来/失败的这一侧走兜底，保证两侧都开口、两条不重复。 */
export async function showRoundStart() {
  const token = {};
  VO.pendingStart = token;
  try {
    const st = useSettingsStore();
    if (st.battle.speech === 'off') return;
    const rs = window.__tfRoundSpeech || prefetchRoundSpeech() || {};
    const [t1, t2] = await Promise.all([Promise.resolve(rs.startP1), Promise.resolve(rs.startP2)]);
    if (VO.pendingStart !== token) return;   // 等待期间回合已结束：开场白作废
    VO.pendingStart = null;
    const a = t1 || await pickFallback('roundStart');
    const b = t2 || await pickFallback('roundStart', a);
    slog('roundStart', { p1: (a || '').slice(0, 20), p2: (b || '').slice(0, 20) });
    if (a) showSpeech('p1', a, true);
    if (b) showSpeech('p2', b, true, { flush: false });
  } catch (e) { slog('roundStart-err', { error: e && e.message }); }
}

/** 【需求③】回合结束发言——胜方一句（w=1→P1 赢；w=2→P2 赢）：预生成缓存，没到就走兜底 */
export async function showRoundEnd(winner) {
  VO.pendingStart = null;
  try {
    const st = useSettingsStore();
    if (st.battle.speech === 'off') { slog('roundEnd-skip', { why: 'off' }); return; }
    const side = winner === 1 ? 'p1' : 'p2';
    const rs = window.__tfRoundSpeech || {};
    const t = await within(Promise.resolve(winner === 1 ? rs.endP1 : rs.endP2), ROUND_END_WAIT);
    const text = t || await pickFallback('roundEnd');
    slog('roundEnd', { side, text: (text || '').slice(0, 20), agent: !!t });
    if (text) showSpeech(side, text, true);
  } catch (e) { slog('roundEnd-err', { error: e && e.message }); }
}

/** 揭幕链：P2 亮相互怼 + 随机发言轮询（旧 battleIntro 口径）。
 *  首回合不发 TF_ROUND（combatfx.lua）——首回合的「双方发言」= 加载期 P1 入场 + 揭幕 P2 叫阵。 */
export function battleIntro() {
  const st = useSettingsStore();
  const auto = new URLSearchParams(location.search).get('auto') === '1';
  if (st.battle.countdown === 'on') runCountdown();
  VO.revealed = true;
  if (auto) return;   // 自动化验证不打断：跳过语音/旁白
  // 揭幕（第 2 条 intro，文案与加载期不同）：agent 档=预生成的 P2 叫阵（最多再等 6s），否则手写第 2 条
  const useAgent = narrUseAgent();
  const mn = window.__tfMatchNarr || {};
  const pick = useAgent ? within(Promise.resolve(mn.face), 6000) : Promise.resolve(null);
  pick.then((t) => (t ? t : prepareIntroPair().then(([, b]) => b)))
    .then((t) => { if (t) showSpeech('p2', t, true, { flush: false }); })
    .catch(() => { });
  clearInterval(battleIntro._t);
  battleIntro._t = 0;
  // ★ 2026-12-05 需求②：随机发言 5s 间隔 / 30% 概率，且仅在 agent 档开启（手写档没有随机文案源）
  if (useAgent) {
    battleIntro._t = setInterval(() => {
      if (window.__tfMatchSettled || Math.random() >= 0.3) return;
      agentSay(Math.random() < 0.5 ? 'p1' : 'p2', 'random');
    }, 5000);
  }
}

/** survival.json 每关的 narrSource（stages.N.narrSource / bosses.*.narrSource；缺省 null=跟随系统） */
function stageNarrSource() {
  try {
    const surv = useSurvStore();
    if (!surv || !surv.cfg) return null;
    const stage = Number(new URLSearchParams(location.search).get('stage') || 1);
    const bosses = surv.cfg.bosses || {};
    for (const k of ['mini', 'mid', 'final']) {
      const b = bosses[k];
      if (b && Number(b.stage) === stage && b.narrSource) return b.narrSource;
    }
    const stg = surv.cfg.stages && surv.cfg.stages[String(stage)];
    if (stg && stg.narrSource) return stg.narrSource;
  } catch { /* 无配置 */ }
  return null;
}

/** 开场 3-2-1（CSS 动画驱动——主线程被 wasm 卡住也按墙钟走完） */
export function runCountdown(phase) {
  const cdEl = document.getElementById('countdown');
  const numEl = document.getElementById('cd-num');
  if (!cdEl || !numEl) return;
  if (phase === 'load') {
    numEl.innerHTML = '<i class="ld">载入中…</i>';
    cdEl.classList.add('on');
    (window.__cdSteps = window.__cdSteps || []).push({ t: 'load', at: 0 });
    battleIntro._cd = () => { cdEl.classList.remove('on'); };
    return;
  }
  numEl.innerHTML = '<i class="s3">3</i><i class="s2">2</i><i class="s1">1</i><i class="go">开打！</i>';
  cdEl.classList.add('on');
  const done = () => {
    cdEl.classList.remove('on');
    const el = document.getElementById('cd-num');
    if (el) el.innerHTML = '<i class="s3">3</i>';
  };
  let timer = setTimeout(done, 4200);
  const goEl = numEl.querySelector('i.go');
  if (goEl) {
    goEl.addEventListener('animationend', () => { clearTimeout(timer); done(); }, { once: true });
  }
}

/** 观测点（探针/设置页）：__tfAgentSay / __tfShowSpeech 沿用旧名；__tfTts 语音自检 */
export function installSpeechHooks() {
  window.__tfAgentSay = agentSay;
  window.__tfShowSpeech = showSpeech;
  window.__tfTts = { speakLines, stopSpeech, status: ttsStatus };
}

// ---------------------------------------------------------------- 设置页「测试语音」
/** 真实走一遍发言链路：后端生成台词（实时等待计时）→ 显示文字 → 按当前档位播放。
 *  对局里这条链任何失败都是静默跳过的，这里每一步都要如实报错。
 *  台词耗时超过 ROUND_SPEECH_LIMIT_MS 时标记 slow（实战会改用兜底文案），但仍然播放。
 *  onProgress：{phase:'waiting',waitSec} 每 0.2s 一次 → {phase:'text',waitSec,text} → 结束。
 *  charId 可选：指定测试角色（设置页下拉选当前故事的角色）；缺省=本局 P1 → 名册第一个。
 *  返回 { ok, agentMs, playMs, text, slow, playError, fellBackLocal, error }。 */
export async function testBackendSpeech(onProgress, charId) {
  const prog = (x) => { try { onProgress && onProgress(x); } catch { /* UI 回调异常不影响 */ } };
  const fail = (error, extra) => { const r = Object.assign({ ok: false, error }, extra || {}); prog({ phase: 'error', error }); return r; };
  const st = useSettingsStore();
  const conn = useConnStore();
  const battle = useBattleStore();
  if (st.battle.speech === 'off') return fail('当前「开场发言」是关闭档：不出字也不出声，先选一个发言档位');
  if (!conn.on || !conn.roster) return fail('未连接故事会话：后端台词要联动会话才可用（主界面 → 故事，登录并选会话）');
  const chars = (conn.roster && conn.roster.storyChars) || [];
  // 指定角色优先（设置页下拉）；没指定=本局 P1 → 名册第一个
  const c = (charId && chars.find((x) => x.charId === charId))
    || chars.find((x) => x.charId === (battle.curP1 || ''))
    || chars[0];
  if (!c) return fail('会话名册里没有角色：先在实体绑定里保存角色');
  const roleMeta = conn.storyRoles.find((r) => r.name === c.name) || {};
  const req0 = buildSpeechRequest({
    side: 'p1', kind: 'roundStart', storyName: conn.storyName,
    worldText: worldText(),
    role: {
      name: c.name,
      profession: c.profession || roleMeta.profession || '',
      description: c.description || roleMeta.description || '',
      roleType: c.roleType || roleMeta.roleType || 'npc',
      skills: roleMeta.skills || [],
    },
  });
  // ---- ① 后端生成台词（与对局同一通道 /api/conn/agent/chat，25s 上限同预生成请求） ----
  const t0 = Date.now();
  const tick = setInterval(() => prog({ phase: 'waiting', waitSec: (Date.now() - t0) / 1000 }), 200);
  let r;
  try {
    r = await fetch('/api/conn/agent/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        systemPrompt: req0.input.systemPrompt,
        userPrompt: req0.input.userPrompt,
        aiConfigKey: req0.aiConfigKey,
      }),
    }).then((x) => x.json());
  } catch (e) {
    clearInterval(tick);
    const msg = (e && e.name === 'TimeoutError') ? '台词请求超时（25 秒无响应）' : '台词请求失败：' + ((e && e.message) || e);
    return fail(msg, { agentMs: Date.now() - t0 });
  }
  clearInterval(tick);
  const agentMs = Date.now() - t0;
  if (!r || !r.ok) return fail('后端返回错误：' + ((r && r.error) || '未知'), { agentMs });
  const text = cleanLine(r.text || '');
  if (!text) return fail('后端返回了空台词', { agentMs });
  prog({ phase: 'text', waitSec: agentMs / 1000, text });
  slog('test-text', { ms: agentMs, text: text.slice(0, 40) });
  // ---- ② 播放（超时也要播：backend 失败自动回落本地朗读） ----
  const slow = agentMs > ROUND_START_WAIT;
  const t1 = Date.now();
  let playError = null;
  let fellBackLocal = false;
  const mode = speechMode();
  if (mode === 'backend') {
    const pr = await playBackend({ side: 'p1', text, charId: c.charId });
    if (pr && pr.ok === false) {
      playError = pr.error || '后端语音失败';
      const tts = nativeTts();
      if (tts) { fellBackLocal = true; try { await tts.speak({ text, lang: 'zh-CN', rate: 1.1 }); } catch { /* 主错误已报 */ } }
      else if (window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') { fellBackLocal = true; await speakLocal({ side: 'p1', text }, VO.gen); }
    }
  } else {
    const tts = nativeTts();
    try {
      if (tts) await tts.speak({ text, lang: 'zh-CN', rate: 1.1 });
      else if (window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') await speakLocal({ side: 'p1', text }, VO.gen);
      else playError = '此环境没有语音合成能力';
    } catch (e) { playError = (e && e.message) || '本地朗读失败'; }
  }
  const playMs = Date.now() - t1;
  slog('test-play', { ms: playMs, mode, error: playError || undefined, fellBackLocal });
  const res = { ok: !playError, agentMs, playMs, text, slow, playError, fellBackLocal, role: c.name };
  prog(Object.assign({ phase: 'done' }, res));
  return res;
}
