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
  ['a', '轻腿 A'], ['b', '中腿 B'], ['c', '重拳 C'],
  ['x', 'X 轻拳'], ['y', 'Y 中拳'], ['z', 'Z 滚冲'],
  ['start', '确认 / Start'], ['d', '辅助键 D'], ['w', '辅助键 W'],
];

/** ★ 手柄可配置的动作（对应引擎 [Joystick_PN] 段的键名 + 配置名）
 *  键名 = settings.keys 里的同一套（up/down/left/right/a/b/c/x/y/z/start/d/w），
 *  另加 menu（引擎的 bM，对应 HOME/GUIDE 键）。 */
export const PAD_ACTIONS = [
  ['up', '上移'], ['down', '下移'], ['left', '左移'], ['right', '右移'],
  ['a', '轻腿 A'], ['b', '中腿 B'], ['c', '重拳 C'],
  ['x', 'X 轻拳'], ['y', 'Y 中拳'], ['z', 'Z 滚冲'],
  ['start', '确认 / Start'], ['d', '辅助键 D'], ['w', '辅助键 W'],
  ['menu', '菜单'],
];

/** ★ 手柄默认按键（Xbox 布局，引擎 SDL 槽名）：
 *   方向 = 左摇杆（LS_Y-/LS_Y+/LS_X-/LS_X+）
 *   拳   = 面键下/右/上（A / B / Y）—— MUGEN 的 A/B/C = 轻/中/重拳
 *   攻击 = 面键左(X) + 肩键(LB/RB) —— MUGEN 的 X/Y/Z = 三个特殊攻击
 *   辅助 = 十字键下/上（DP_D / DP_U）；确认 = START；菜单 = HOME
 *  引擎语义（input.go handleAxisBtn）：LS_Y- = 上、LS_Y+ = 下、LS_X- = 左、LS_X+ = 右。
 *  ⚠ 扳机 LT/RT 在引擎里是「轴当按钮」（索引 19/20，读 axes[4]/[5] 过阈值），
 *    浏览器 standard mapping 下它们是 btn6/btn7 的 value → 引擎转成 axes[4]/[5]
 *    （input_js.go pollGamepads）→ 用 LT/RT 做键位是可行的，但阈值行为与数字键不同，
 *    故默认映射里辅助键用十字键（纯数字键，最稳）。 */
export const DEFAULT_PAD_MAP = {
  up: 'LS_Y-', down: 'LS_Y+', left: 'LS_X-', right: 'LS_X+',
  a: 'A', b: 'B', c: 'Y',
  x: 'X', y: 'LB', z: 'RB',
  start: 'START', d: 'DP_D', w: 'DP_U',
  menu: 'HOME',
};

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
      /** 旁白文案源四态（2026-12-01 三态 + 2026-12-05 用户拍板加 smart）：
       *  handwritten=手写兜底（survival.json 旁白 / mapping.versus 旁白），不用 agent
       *  agent=后端 agent 生成（/api/conn/agent/speech），失败静默回默认文案
       *  auto=跟随 survival.json 每关 narrSource（该关写 agent 才 agent；缺省回落 handwritten）
       *  smart=智能：生存同 auto（跟随每关配置）；对战/练习直接用 agent（没有每关配置可跟） */
      narrSource: (s.battle && ['handwritten', 'agent', 'auto', 'smart'].includes(s.battle.narrSource)) ? s.battle.narrSource : 'handwritten',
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
    /** ★ 引擎精灵双线性过滤（系统设置「个性化配置」，2026-12-03，默认关）：
     *  引擎 [Video] RGBSpriteBilinearFilter（image.go:955 每个精灵建纹理时消费，
     *  render_webgl.go Nearest/Linear 两档都实现）——2D 像素游戏真正的「平滑/锐利」开关。
     *  关（默认）= Nearest 硬像素（像素风锐利）；开 = Linear 双线性插值（观感柔和）。
     *  注意与「画面滤镜」（CSS image-rendering，作用在 canvas 显示层）分层不同：
     *  这个作用在引擎内部渲染分辨率上。下一局生效（beginMatch 重写 user-config.ini）。 */
    videoSmooth: s.videoSmooth === true,
    /** ★ 泛技能按键绑定（系统设置「键位配置」+「手柄」页，2026-12-04 扩展）：
     *  技能条 4 个槽位各绑一个输入 + 一个「换组」键（翻页）。
     *  键盘：P1 = 1/2/3/4 + q(换组)，P2 = 7/8/9/0 + p(换组)，键名 KeyboardEvent.code。
     *  手柄（p1Pad/p2Pad 等）：2026-12-04 起可配置（手柄页录制，写引擎槽名），
     *    默认 右摇杆↑↓←→ = 技1-4 直接触发、R3 = 换组；
     *    名称空间与 gamepad.mapP* 相同（'A'/'LB'/'RS'/'RS_Y-'…，轴名见 useGamepad AXIS_TO_ENGINE）。
     *    旧行为（右摇杆上下循环切槽）已升级为「每方向=一个槽」直触，语义与键盘一致。 */
    skillKeys: (function () {
      const v = s.skillKeys || {};
      const norm = (x, dflt) => (typeof x === 'string' && x ? x : dflt);
      const PAD_DFLT = ['RS_Y-', 'RS_Y+', 'RS_X-', 'RS_X+'];
      const padArr = (arr, base) => [0, 1, 2, 3].map((i) => norm(arr && arr[i], base[i]));
      return {
        p1: [norm(v.p1 && v.p1[0], 'Digit1'), norm(v.p1 && v.p1[1], 'Digit2'),
             norm(v.p1 && v.p1[2], 'Digit3'), norm(v.p1 && v.p1[3], 'Digit4')],
        p1Next: norm(v.p1Next, 'KeyQ'),
        p2: [norm(v.p2 && v.p2[0], 'Digit7'), norm(v.p2 && v.p2[1], 'Digit8'),
             norm(v.p2 && v.p2[2], 'Digit9'), norm(v.p2 && v.p2[3], 'Digit0')],
        p2Next: norm(v.p2Next, 'KeyP'),
        p1Pad: padArr(v.p1Pad, PAD_DFLT),
        p1PadNext: norm(v.p1PadNext, 'RS'),
        p2Pad: padArr(v.p2Pad, PAD_DFLT),
        p2PadNext: norm(v.p2PadNext, 'RS'),
      };
    })(),
    /** ★ 手柄配置（系统设置「手柄」页）：
     *  on      = 是否启用手柄输入（默认开：引擎本就默认接槽位 0）
     *  p1Slot  = P1 用的手柄槽位（-1 = 不用手柄，用键盘）；null = 自动（第一个）
     *  p2Slot  = P2 用的手柄槽位
     *  mapP1/P2 = 每玩家 14 个动作的手柄按钮名（引擎 SDL 槽名，如 'A'/'DP_U'/'LS_X-'）。
     *             null = 用默认映射（DEFAULT_PAD_MAP）。
     *  引擎侧：user-config.ini 的 [Joystick_PN] 段（config.go:433 joystickConfig
     *  → input.go:239 GetJoystickState）。没写该段时引擎兜底 Joy=i-1 但按键名全空
     *  → 所有攻击键都落到 A 键（必须在 config 里显式给映射）。 */
    gamepad: (function () {
      const v = s.gamepad || {};
      const slot = (x, dflt) => (x === -1 ? -1 : (Number.isInteger(Number(x)) && Number(x) >= 0 ? Number(x) : dflt));
      const mapOf = (m) => {
        if (!m || typeof m !== 'object') return null;
        const out = {};
        for (const k of PAD_ACTIONS) {
          const val = m[k];
          if (typeof val === 'string' && val) out[k] = val;
        }
        return Object.keys(out).length ? out : null;
      };
      return {
        on: v.on !== false,
        p1Slot: slot(v.p1Slot, -1),
        p2Slot: slot(v.p2Slot, -1),
        mapP1: mapOf(v.mapP1),
        mapP2: mapOf(v.mapP2),
      };
    })(),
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
    /** ★ 手柄 → user-config.ini 的 [Joystick_PN] 段（引擎原生支持，无需改引擎）
     *  引擎侧：config.go:433 读 joystick_pN 段 → sys.joystickConfig[N]
     *           input.go:239 GetJoystickState 按 bA/bB/... 取按钮
     *  段格式（键名必须是引擎的 SDL 槽名，见 useGamepad.js 的 BROWSER_TO_ENGINE_BTN）：
     *    [Joystick_P1]
     *    Joystick = 0        ← 手柄槽位（浏览器 getGamepads 的 index）
     *    up = LS_Y-          ← 方向用摇杆轴
     *    a = A  b = B  c = Y  x = X  y = RB  z = LB
     *    start = START  d = DP_D  w = DP_U  menu = HOME
     *  槽位 = -1 表示该玩家不用手柄（引擎跳过）。
     *  没写该段时引擎兜底 Joy=i-1 但按键名全空 → 所有攻击键都落到 A 键，
     *  所以只要手柄启用就必须显式写映射。 */
    buildJoystickSections() {
      if (!this.gamepad || this.gamepad.on === false) return [];
      const out = [];
      const sec = (playerNo, slot, custom) => {
        if (slot < 0) return;
        const m = Object.assign({}, DEFAULT_PAD_MAP, custom || {});
        const lines = ['[Joystick_P' + playerNo + ']', 'Joystick = ' + slot];
        // 引擎段的键名：up/down/left/right/a/b/c/x/y/z/start/d/w/menu
        const KEYS = [
          ['up', 'up'], ['down', 'down'], ['left', 'left'], ['right', 'right'],
          ['a', 'a'], ['b', 'b'], ['c', 'c'],
          ['x', 'x'], ['y', 'y'], ['z', 'z'],
          ['start', 'start'], ['d', 'd'], ['w', 'w'], ['menu', 'menu'],
        ];
        for (const [act, iniKey] of KEYS) {
          if (m[act]) lines.push(iniKey + ' = ' + m[act]);
        }
        out.push(lines.join('\n'));
      };
      sec(1, this.gamepad.p1Slot, this.gamepad.mapP1);
      sec(2, this.gamepad.p2Slot, this.gamepad.mapP2);
      return out;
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
        'RGBSpriteBilinearFilter = ' + (this.videoSmooth ? 1 : 0),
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
        // ★ 手柄段（引擎原生支持；没写则攻击键全落到 A 键）
        ...this.buildJoystickSections().map((s) => s + '\n'),
      ].join('\n');
    },
    /** 恢复手柄默认按键映射（清掉用户自定义） */
    resetPadMap(player) {
      const g = this.gamepad;
      if (player === 1) g.mapP1 = null;
      else if (player === 2) g.mapP2 = null;
      else { g.mapP1 = null; g.mapP2 = null; }
      this.save();
    },
  },
});
