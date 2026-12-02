// 设置 store：对齐旧版 toonfight:settings-v1 全量口径（index.html l.3062-3227）
// 字段/默认值/钳制规则照抄 normalizeSettings，key 名不变旧数据平滑续用
import { defineStore } from 'pinia';

const SETTINGS_KEY = 'toonfight:settings-v1';

const clampNum = (v, lo, hi, dflt) => {
  v = Number(v); if (!Number.isFinite(v)) return dflt;
  return Math.max(lo, Math.min(hi, Math.round(v)));
};

export const DEFAULT_KEYS = () => ({
  p1: { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT',
        a: 'z', b: 'x', c: 'c', x: 'a', y: 's', z: 'd', start: 'RETURN', d: 'q', w: 'w' },
  p2: { up: 'i', down: 'k', left: 'j', right: 'l',
        a: 'f', b: 'g', c: 'h', x: 'r', y: 't', z: 'y', start: 'RSHIFT', d: 'LBRACKET', w: 'RBRACKET' },
});

export const PERF_PRESETS = {
  fast:     { w: 640,  h: 480, filter: 'pixelated', name: '最佳性能',
              desc: '640×480 · 像素锐利<br>最低渲染负载，老机器 / 内嵌浏览器也能满帧' },
  balanced: { w: 960,  h: 540, filter: 'smooth',    name: '平衡',
              desc: '960×540 · 平滑缩放<br>清晰度和帧率折中' },
  quality:  { w: 1280, h: 720, filter: 'smooth',    name: '高画质',
              desc: '1280×720 · 平滑缩放<br>最清晰，建议独立浏览器 + 前台窗口' },
};

export const RES_CHOICES = [
  ['auto', '跟随性能档位'],
  ['640x480', '640×480（4:3）'],
  ['854x480', '854×480'],
  ['960x540', '960×540'],
  ['1280x720', '1280×720（16:9）'],
  ['1920x1080', '1920×1080（1080P）'],
];

export const KEY_ACTIONS = [
  ['up', '上移'], ['down', '下移'], ['left', '左移'], ['right', '右移'],
  ['a', '轻拳 A'], ['b', '中拳 B'], ['c', '重拳 C'],
  ['x', 'X 攻击'], ['y', 'Y 攻击'], ['z', 'Z 攻击'],
  ['start', '确认 / Start'], ['d', '辅助键 D'], ['w', '辅助键 W'],
];

function normalizeSettings(s) {
  s = s || {};
  const d = DEFAULT_KEYS();
  return {
    perf: PERF_PRESETS[s.perf] ? s.perf : 'fast',
    resMode: RES_CHOICES.some((r) => r[0] === s.resMode) ? s.resMode : 'auto',
    filter: s.filter === 'smooth' ? 'smooth' : 'pixelated',
    pad: (s.pad === 'auto' || s.pad === 'hide') ? s.pad : 'show',
    volume: {
      master: clampNum(s.volume && s.volume.master, 0, 100, 100),
      wav:    clampNum(s.volume && s.volume.wav, 0, 100, 80),
      bgm:    clampNum(s.volume && s.volume.bgm, 0, 100, 75),
    },
    battle: {
      speech: (s.battle && ['off', 'text', 'voice', 'backend'].includes(s.battle.speech)) ? s.battle.speech : 'text',
      /** 旁白文案源三态（2026-12-01 用户需求）：
       *  handwritten=手写兜底（survival.json 旁白 / mapping.versus 旁白）
       *  agent=后端 agent 生成（/api/conn/agent/speech）
       *  auto=跟随 survival.json 每关 narrSource（缺省回落 handwritten） */
      narrSource: (s.battle && ['handwritten', 'agent', 'auto'].includes(s.battle.narrSource)) ? s.battle.narrSource : 'handwritten',
      countdown: s.battle && s.battle.countdown === 'off' ? 'off' : 'on',
      headAvatar: !(s.battle && s.battle.headAvatar === 'off'),
      padui: !(s.battle && s.battle.padui === false),
      difficulty: [1, 3, 6, 8].includes(s.battle && s.battle.difficulty) ? s.battle.difficulty : 3,
      /** [P3-1 性能优化] 快速开战：跳过引擎开场 Intro 等待（真机省 ~5s） */
      fastIntro: !(s.battle && s.battle.fastIntro === false),
    },
    /** ★ v3.7 可配置 AI 参数（系统设置「游戏玩法」）：
     *  aiProfile[<难度>] = { cheat: 作弊率 0..100(%), aggr: 攻击欲望 0..100(%) }
     *  档位 1/3/6/8；null = 未配置（引擎回落内置 v3.6 曲线）。
     *  引擎侧：loadStart aiprofile= → sys.tfCheat/tfAggr → tfProfile/tfCheatProb 查表。 */
    /** ★ v3.8 生存 AI 闯关（系统设置「游戏玩法」）：
     *  on=true 打勾后进生存模式 P1 由 AI 接管自动闯关（赢→5s 倒数自动继续，输/通关即停）；
     *  level = P1 AI 的难度档（默认 6 困难）。 */
    aiSurvival: (function () {
      const v = s.aiSurvival || {};
      return {
        on: v.on === true,
        level: [1, 3, 6, 8].includes(Number(v.level)) ? Number(v.level) : 6,
      };
    })(),
    /** ★ v3.9 职业级野 AI 开关（系统设置「游戏玩法」，默认不勾选）：
     *  false（默认）= 关闭角色包自带 MUGEN 隐藏 AI（Ailevel 钳 0 + 作弊屏蔽 AI_1/CPU 假指令），
     *                难度行为 100% 由上方曲线与参数控制；
     *  true         = 允许角色包启用自带职业级 AI（MrBig/Hinako/Krauser 等原版 AI）。 */
    proWildAI: s.proWildAI === true,
    /** [C6 帧率专项] 浮动帧数显示（系统设置「个性化配置」，默认不勾选）：
     *  勾选后显示可拖动的小型帧数条（位置记忆 toonfight:fpspos-v1）。
     *  双口径：逻辑=TF_TL f= 帧号差分（引擎 tick 率，仅战斗期有数据）；
     *          画面=rAF 回调计数（呈现可调度率）。口径依据见 帧率优化.md §2.2。 */
    fpsShow: s.fpsShow === true,
    aiProfile: (function () {
      const d = { 1: null, 3: null, 6: null, 8: null };
      const src = s.aiProfile || {};
      for (const k of [1, 3, 6, 8]) {
        const v = src[k];
        if (v && Number.isFinite(Number(v.cheat)) && Number.isFinite(Number(v.aggr))) {
          d[k] = { cheat: Math.max(0, Math.min(100, Number(v.cheat))), aggr: Math.max(0, Math.min(100, Number(v.aggr))) };
        }
      }
      return d;
    })(),
    /** [v3.8.1] 各档「攻击欲望」内置默认（绝对值%）：= 引擎 v3.6 曲线 0.135+0.729t。
     *  UI 显示/恢复默认都以此为准——「同一刻度上不同档不同值」，不再是骗人的相对 100%。 */
    AI_AGGR_DEFAULTS: { 1: 14, 3: 34, 6: 66, 8: 86 },
    /** 作弊率内置默认（绝对值%）：引擎 v3.6 曲线 */
    AI_CHEAT_DEFAULTS: { 1: 0.3, 3: 1, 6: 5, 8: 10.7 },
    keys: {
      p1: Object.assign({}, d.p1, (s.keys && s.keys.p1) || {}),
      p2: Object.assign({}, d.p2, (s.keys && s.keys.p2) || {}),
    },
  };
}

export const useSettingsStore = defineStore('settings', {
  state: () => (normalizeSettings(null)),
  getters: {
    /** 生效分辨率（resMode 覆盖优先，否则性能档） */
    effectiveRes(state) {
      if (state.resMode !== 'auto') {
        const m = /^(\d+)x(\d+)$/.exec(state.resMode);
        if (m) return { w: +m[1], h: +m[2] };
      }
      const p = PERF_PRESETS[state.perf];
      return { w: p.w, h: p.h };
    },
  },
  actions: {
    load() {
      try { Object.assign(this, normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY)))); }
      catch { /* 损坏 JSON 视作默认 */ }
    },
    save() {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.$state)); } catch { /* 私密模式 */ }
    },
    /** v3.7：四档 AI 配置 → argv 串（beginMatch 传给引擎）。
     *  全部未配置 → 返回 null（argv 不加参数，引擎用内置曲线）。 */
    aiProfileArgv() {
      const parts = [], aggrs = [];
      for (const k of [1, 3, 6, 8]) {
        const v = this.aiProfile[k];
        if (v) { parts.push((v.cheat / 100).toFixed(4)); aggrs.push((v.aggr / 100).toFixed(4)); }
        else { parts.push((this.AI_CHEAT_DEFAULTS[k] / 100).toFixed(4)); aggrs.push((this.AI_AGGR_DEFAULTS[k] / 100).toFixed(4)); }
      }
      // 未配置档送内置默认绝对值（与引擎回落曲线一致）；档内用 : 分隔（loadStart 用 , 拆参数，严禁含逗号）
      // 第 3 段为职业级野 AI 开关（0=关 1=开）
      return parts.join(':') + '|' + aggrs.join(':') + '|' + (this.proWildAI ? '1' : '0');
    },
    /** v3.7：恢复四档默认（= 未配置，引擎内置 v3.6 曲线） */
    resetAiProfile() {
      this.aiProfile = { 1: null, 3: null, 6: null, 8: null };
      this.save();
    },
    /** user-config.ini（只含覆盖项；引擎 first-wins 叠在内置默认下）——口径同旧 l.3194-3227 */
    buildConfigIni() {
      const r = this.effectiveRes;
      const keysSection = (player) => {
        const k = this.keys[player];
        const no = player === 'p1' ? 1 : 2;
        return [
          '[Keys_P' + no + ']',
          'Joystick = -1',
          'GUID =',
          'up = ' + k.up, 'down = ' + k.down, 'left = ' + k.left, 'right = ' + k.right,
          'a = ' + k.a, 'b = ' + k.b, 'c = ' + k.c,
          'x = ' + k.x, 'y = ' + k.y, 'z = ' + k.z,
          'start = ' + k.start, 'd = ' + k.d, 'w = ' + k.w, 'menu = Not used',
        ].join('\n');
      };
      return [
        '; Generated by the Toon Fighting web launcher from browser settings.',
        '; Overrides only - the engine merges its built-in defaults underneath.',
        '[Video]',
        'GameWidth = ' + r.w,
        'GameHeight = ' + r.h,
        'RGBSpriteBilinearFilter = 0',
        '',
        '[Sound]',
        'MasterVolume = ' + this.volume.master,
        'WavVolume = ' + this.volume.wav,
        'BGMVolume = ' + this.volume.bgm,
        '',
        keysSection('p1'),
        '',
        keysSection('p2'),
        '',
      ].join('\n');
    },
  },
});
