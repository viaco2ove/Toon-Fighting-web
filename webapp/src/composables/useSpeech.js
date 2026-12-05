// 发言 agent（旧 index.html l.6285-6430 平移）：
// 开场/胜负/随机发言走后端 speech agent；TTS 双档（后端音色 / 浏览器朗读）
import { useConnStore } from '../stores/conn.js';
import { useSettingsStore } from '../stores/settings.js';
import { useBattleStore } from '../stores/battle.js';
import { usePackStore } from '../stores/pack.js';
import { useSurvStore } from '../stores/surv.js';
import { shared } from '../state/shared.js';

const TF_VOICE = { p1: null, p2: null };

/** 打字机气泡（旧 showSpeech 口径：line + <b>名</b><span>文</span>，55ms/字，最多 2 条） */
export function showSpeech(side, text, stream) {
  const speechEl = document.getElementById('speech');
  if (!speechEl || !text) return;
  const line = document.createElement('div');
  line.className = 'line ' + side;
  const conn = useConnStore();
  const battle = useBattleStore();
  const pack = usePackStore();
  // ★ 2026-12-01：按【实际开打的 charId】反查名字，不再按 roster 的 side 查
  //   （选人屏选的 P2 与故事预设的 P2 可能不是同一个角色）
  const charId = side === 'p1' ? (battle.curP1 || '') : (battle.curP2 || '');
  const storyChars = (conn.roster && conn.roster.storyChars) || [];
  const c = storyChars.find((x) => x.charId === charId) || null;
  const meta = pack.charMeta && charId ? pack.charMeta[charId] : null;
  const b = document.createElement('b');
  b.textContent = c ? c.name
    : (meta && meta.displayName) ? meta.displayName
      : (side === 'p1' ? 'P1' : 'P2');
  const span = document.createElement('span');
  line.appendChild(b); line.appendChild(span);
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
      i += 1; span.textContent = String(text).slice(0, i);
      if (i >= String(text).length) { clearInterval(t); done(); }
    }, 55);
    line._tw = t;
  } else {
    span.textContent = text;
    done();
  }
}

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

/** 发言请求（fire-and-forget，15s 超时跳过——对局红线口径） */
export async function agentSay(side, kind) {
  try {
    const conn = useConnStore();
    const st = useSettingsStore();
    if (!conn.on || st.battle.speech === 'off' || !conn.roster) return;
    // ★ 2026-12-01：同样按【实际开打的 charId】反查（与 showSpeech 同一口径）
    const battle = useBattleStore();
    const charId = side === 'p1' ? (battle.curP1 || '') : (battle.curP2 || '');
    const storyChars = (conn.roster && conn.roster.storyChars) || [];
    const c = storyChars.find((x) => x.charId === charId) || null;
    if (!c) return;
    const roleMeta = conn.storyRoles.find((r) => r.name === c.name) || {};
    const r = await fetch('/api/conn/agent/speech', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        side, kind,
        storyName: conn.storyName,
        worldText: worldText(),
        role: {
          name: c.name,
          profession: c.profession || roleMeta.profession || '',
          description: c.description || roleMeta.description || '',
          roleType: c.roleType || roleMeta.roleType || 'npc',
          skills: roleMeta.skills || [],
        },
      }),
    }).then((x) => x.json());
    if (r && r.ok && r.text) {
      showSpeech(side, String(r.text).slice(0, 120), kind !== 'random');
      if (st.battle.speech === 'backend') {
        speakBackend(side, c, String(r.text).slice(0, 120));
      } else if (st.battle.speech === 'voice' && window.speechSynthesis) {
        try {
          const u = new SpeechSynthesisUtterance(String(r.text).slice(0, 120));
          u.lang = 'zh-CN'; u.rate = 1.1;
          speechSynthesis.speak(u);
        } catch { /* 语音失败不影响 */ }
      }
    }
  } catch { /* 任何异常直接跳过 */ }
}

/** 后端 TTS（该角色世界档案音色；失败静默，__tfVoiceLog 供探针） */
async function speakBackend(side, c, text) {
  try {
    const conn = useConnStore();
    const roleMeta = conn.storyRoles.find((r) => r.name === c.name) || {};
    const v = roleMeta.voice || {};
    if (!v || (!v.mode && !v.referenceAudioPath)) return;
    const r = await fetch('/api/conn/agent/tts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        text, speed: 1.1,
        voice: {
          mode: v.mode || 'clone',
          presetId: v.presetId || '',
          referenceAudioPath: v.referenceAudioPath || '',
          referenceText: v.referenceText || '',
          promptText: v.promptText || '',
          mixVoices: v.mixVoices || [],
        },
      }),
    });
    if (!r.ok) { (window.__tfVoiceLog = window.__tfVoiceLog || []).push({ side, ev: 'http' + r.status, t: Date.now() }); return; }
    const ct = r.headers.get('content-type') || '';
    if (!/^audio\//.test(ct)) {
      const j = await r.json().catch(() => null);
      (window.__tfVoiceLog = window.__tfVoiceLog || []).push({ side, ev: 'err', error: j && j.error, t: Date.now() });
      return;
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    try { if (TF_VOICE[side]) { TF_VOICE[side].pause(); TF_VOICE[side].src = ''; } } catch { /* ignore */ }
    const a = new Audio(url);
    a.volume = 1;
    TF_VOICE[side] = a;
    a.play().then(() => { (window.__tfVoiceLog = window.__tfVoiceLog || []).push({ side, ev: 'play', bytes: blob.size, ct, t: Date.now() }); })
      .catch((e) => { (window.__tfVoiceLog = window.__tfVoiceLog || []).push({ side, ev: 'playfail', error: e && e.message, t: Date.now() }); });
    a.onended = () => { URL.revokeObjectURL(url); };
  } catch (e) {
    (window.__tfVoiceLog = window.__tfVoiceLog || []).push({ side, ev: 'exc', error: e && e.message, t: Date.now() });
  }
}

/** 对战「局」级旁白预生成（2026-12-05 用户拍板：加载时后台生成，显示在结算过场/揭幕）：
 *  beginMatch 阶段并发 narrIntro/narrWin/narrLose 三请求（speech-agent.cjs 旁白 kind，
 *  第三人称解说、不扮演角色），结果缓存 window.__tfMatchNarr.{intro,win,lose}（Promise）。
 *  揭幕 intro / 结算 win/lose 直接取缓存；agent 失败 → null → intro 回落手写 vsNarr、
 *  win/lose 落结算面板默认文案。仅对战/练习 + agent/smart 档预生成（handwritten/auto 无需求）。
 *  ⚠️ 不依赖 conn.roster（旁白是解说不是角色台词，本地 MUGEN 对战也要能出）。 */
export function prefetchMatchNarr() {
  if (shared.MODE === 'survival') return null;
  try {
    const st = useSettingsStore();
    const src = st.battle.narrSource || 'handwritten';
    if (src !== 'agent' && src !== 'smart') return null;
    const battle = useBattleStore();
    const conn = useConnStore();
    // 本局信息：双方角色（故事角色带职业，本地实体用 id）
    const nm = (id) => {
      if (!id) return '';
      const c = ((conn.roster && conn.roster.storyChars) || []).find((x) => x.charId === id);
      return id + (c ? '（' + c.name + (c.profession ? '·' + c.profession : '') + '）' : '');
    };
    const ctx = '【我方】' + nm(battle.curP1) + '\n【对手】' + nm(battle.curP2);
    const run = async (kind) => {
      try {
        const r = await fetch('/api/conn/agent/speech', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify({ side: 'p1', kind, storyName: conn.storyName, worldText: worldText(), extraContext: ctx }),
        }).then((x) => x.json());
        return r && r.ok ? String(r.text).slice(0, 80) : null;
      } catch { return null; }
    };
    const mn = { intro: run('narrIntro'), win: run('narrWin'), lose: run('narrLose') };
    window.__tfMatchNarr = mn;
    return mn;
  } catch { return null; }
}

/** 【需求① 2026-12-05】两条不同的手写 intro（加载期第 1 条 + 揭幕第 2 条）。
 *  一次洗牌缓存 window.__tfIntroPair——两次调用不会重复同一条；池不足 2 条时 b=null
 *  （揭幕不再重复显示加载期那条）。 */
async function prepareIntroPair() {
  if (window.__tfIntroPair) return window.__tfIntroPair;
  const { survNarrPool, vsNarrPool } = await import('./survival.js');
  const list = (shared.MODE === 'survival' ? survNarrPool('intro') : vsNarrPool('intro')).slice();
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  window.__tfIntroPair = [list[0] || null, list.length > 1 ? list[1] : null];
  return window.__tfIntroPair;
}

/** 【需求①】加载中（#ready 遮罩 #loadnarr）就显示本局 intro 第 1 条——beginMatch 调。
 *  agent/smart 档优先预生成的 narrIntro（失败回落手写第 1 条）；手写档直接手写。 */
export function showLoadingNarr() {
  try {
    const el = document.getElementById('loadnarr');
    if (!el) return;
    el.textContent = '';
    const st = useSettingsStore();
    const src = st.battle.narrSource || 'handwritten';
    if (src === 'agent' || src === 'smart') {
      Promise.resolve(window.__tfMatchNarr && window.__tfMatchNarr.intro).then((t) => {
        if (t) { el.textContent = t; return; }
        return prepareIntroPair().then(([a]) => { if (a) el.textContent = a; });
      }).catch(() => { });
    } else {
      prepareIntroPair().then(([a]) => { if (a) el.textContent = a; }).catch(() => { });
    }
  } catch { /* 加载期旁白失败不影响开打 */ }
}

/** 【需求③ 2026-12-05】回合发言预生成（TF_ROUND 时后台）：roundStart/roundEnd × 双方视角
 *  共 4 份并发，缓存 window.__tfRoundSpeech。回合开始先发 roundStart（结果回来即显示，
 *  15s 超时走兜底=手写池随机）；回合结束（TF_OVER）显示胜方 roundEnd 缓存（超时兜底）。
 *  speech=off / 无联动不发（agentSay 同门槛）。 */
export function prefetchRoundSpeech() {
  try {
    const conn = useConnStore();
    const st = useSettingsStore();
    if (!conn.on || st.battle.speech === 'off' || !conn.roster) return null;
    const battle = useBattleStore();
    const body = (side, kind) => {
      const charId = side === 'p1' ? (battle.curP1 || '') : (battle.curP2 || '');
      const c = ((conn.roster && conn.roster.storyChars) || []).find((x) => x.charId === charId) || null;
      if (!c) return null;
      const roleMeta = conn.storyRoles.find((r) => r.name === c.name) || {};
      return {
        side, kind, storyName: conn.storyName, worldText: worldText(),
        role: {
          name: c.name,
          profession: c.profession || roleMeta.profession || '',
          description: c.description || roleMeta.description || '',
          roleType: c.roleType || roleMeta.roleType || 'npc',
          skills: roleMeta.skills || [],
        },
      };
    };
    const run = (b) => (b
      ? fetch('/api/conn/agent/speech', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000), body: JSON.stringify(b),
      }).then((x) => x.json()).then((j) => (j && j.ok ? String(j.text).slice(0, 80) : null)).catch(() => null)
      : Promise.resolve(null));
    const rs = {
      startP1: run(body('p1', 'roundStart')), startP2: run(body('p2', 'roundStart')),
      endP1: run(body('p1', 'roundEnd')), endP2: run(body('p2', 'roundEnd')),
    };
    window.__tfRoundSpeech = rs;
    return rs;
  } catch { return null; }
}

/** 【需求③】回合开始发言：显示预生成的 roundStart 双方台词（超时/失败走手写兜底一条） */
export async function showRoundStart() {
  try {
    const st = useSettingsStore();
    if (st.battle.speech === 'off') return;
    const rs = window.__tfRoundSpeech || prefetchRoundSpeech() || {};
    const [t1, t2] = await Promise.all([rs.startP1, rs.startP2]);
    if (t1) showSpeech('p1', t1);
    if (t2) showSpeech('p2', t2);
    if (!t1 && !t2) {
      const { survNarrPool, vsNarrPool } = await import('./survival.js');
      const list = shared.MODE === 'survival' ? survNarrPool('intro') : vsNarrPool('intro');
      if (list.length) showSpeech('p2', list[Math.floor(Math.random() * list.length)]);
    }
  } catch { /* 回合发言失败静默 */ }
}

/** 【需求③】回合结束发言：显示胜方 roundEnd 缓存（w=1→P1 赢；超时/失败走手写 win/lose 池） */
export async function showRoundEnd(winner) {
  try {
    const st = useSettingsStore();
    if (st.battle.speech === 'off') return;
    const rs = window.__tfRoundSpeech || {};
    const side = winner === 1 ? 'p1' : 'p2';
    const t = await (winner === 1 ? rs.endP1 : rs.endP2);
    if (t) { showSpeech(side, t); return; }
    const { survNarrPool, vsNarrPool } = await import('./survival.js');
    const list = shared.MODE === 'survival' ? survNarrPool(winner === 1 ? 'win' : 'lose') : vsNarrPool(winner === 1 ? 'win' : 'lose');
    if (list.length) showSpeech(side, list[Math.floor(Math.random() * list.length)]);
  } catch { /* 回合发言失败静默 */ }
}

/** 开场链：倒数 + intro 双方并发 + 随机发言轮询（旧 battleIntro 口径） */
export function battleIntro() {
  const st = useSettingsStore();
  const auto = new URLSearchParams(location.search).get('auto') === '1';
  if (st.battle.countdown === 'on') runCountdown();
  if (auto) return;   // 自动化验证不打断：跳过语音/旁白
  // 旁白文案源四态（2026-12-01 三态 + 2026-12-05 用户拍板加 smart）：
  //   agent           → 后端生成角色台词（agentSay），无手写旁白
  //   handwritten     → 手写旁白（生存=survNarr Boss/关卡白；对战/练习=mapping.versus）+ 角色台词补充
  //   auto            → survival.json 每关 narrSource 是 agent 则走 agent，否则回落手写
  //   smart           → 生存同 auto（跟随每关配置）；对战/练习直接走 agent（没有每关配置可跟）
  const src = st.battle.narrSource || 'handwritten';
  const stageCfg = shared.MODE === 'survival' ? stageNarrSource() : null;
  const useAgent = src === 'agent'
    || (src === 'smart' && shared.MODE !== 'survival')
    || ((src === 'auto' || src === 'smart') && stageCfg === 'agent');
  if (!useAgent) {
    // ★ 2026-12-05 需求①：揭幕显示 intro 第 2 条（加载期已在 #loadnarr 显示第 1 条，
    //   文案要不一样——prepareIntroPair 一次洗牌两条）。池只有 1 条时第 2 条=null 不重复显示。
    prepareIntroPair().then(([, b]) => {
      if (b) setTimeout(() => showSpeech('p2', b), 600);
    }).catch(() => { });
  } else {
    // ★ 2026-12-05 局旁白（预生成）：agent/smart 档揭幕显示 narrIntro 缓存（P2 侧气泡，
    //   与手写 intro 同位）；预生成失败回落手写第 2 条（加载期已显示第 1 条，不重复）。
    Promise.resolve(window.__tfMatchNarr && window.__tfMatchNarr.intro).then((t) => {
      if (t) { showSpeech('p2', t); return; }
      return prepareIntroPair().then(([, b]) => { if (b) showSpeech('p2', b); });
    }).catch(() => { });
  }
  agentSay('p1', 'intro');
  agentSay('p2', 'intro');
  clearInterval(battleIntro._t);
  // ★ 2026-12-05 需求②：随机发言 5s 间隔 / 30% 概率（原 22s / 22%），且仅在 agent 档开启
  //  （手写档没有随机文案源，不发请求）。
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

/** battleStore.curP1 挂到 window（speech 的 faceInfo 依赖），供 __tfFaceSrcFor 用 */
export function installSpeechHooks() {
  // battleIntro 由 battleLayer 的 TF_FIGHT → 揭幕路径调（revealBattle）
  window.__tfAgentSay = agentSay;
  window.__tfShowSpeech = showSpeech;
}
