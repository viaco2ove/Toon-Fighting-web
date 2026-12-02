// 生成 AI 决策层 overlay 补丁（困难度 v3，不改引擎源码，只产出副本）
//
//   patches/src__input.go = 引擎 src/input.go 的副本，三处改动：
//     ① AiInput 结构体扩展决策状态字段
//     ② Update 签名带 char *Char，level>0 时由决策层接管（返回 true 即跳过随机 jam）
//     ③ 输入产生点调用处同步传 char
//
// v2 的方向抖动/按键频率/作弊概率三处补丁已废弃（决策层不再依赖随机参数）：
//   patches/src__char.go 不再生成 —— 如还在 patches/ 目录请删除。
//
// 设计文档：md/curdesign/ai格斗设计/游戏设定/困难度_v3.md
// 路径来自 tools/ikemen-go-web/.env：
//   ENGINE / source_dir = 引擎源码仓；replaced_with = 补丁输出目录
const fs = require('fs');
const path = require('path');
const cfg = require('./env.cjs');

const ENGINE = cfg.SOURCE_DIR;
const OUT = cfg.PATCHES_DIR;
if (!fs.existsSync(ENGINE)) {
  console.error('✗ 引擎源码目录不存在：' + ENGINE + '（检查 .env 的 source_dir）');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
console.log('引擎源码：' + ENGINE);
console.log('补丁输出：' + OUT);

function patch(file, edits) {
  const src = path.join(ENGINE, 'src', file);
  let s = fs.readFileSync(src, 'utf8');
  for (const [oldText, newText, tag] of edits) {
    if (!s.includes(oldText)) {
      console.error('ANCHOR NOT FOUND in ' + file + ' [' + tag + ']: ' + oldText.split('\n')[0]);
      process.exit(1);
    }
    s = s.replace(oldText, newText);
  }
  const dst = path.join(OUT, 'src__' + file);
  fs.writeFileSync(dst, s);
  console.log('wrote ' + path.basename(dst) + '  (' + s.length + ' bytes)');
}

// ============================================================
// 决策层 Go 代码（插在 "// AI button jamming" 之前）
// ============================================================
const HELPERS = `// ---- [overlay v3] AI 决策层（2026-12-01）----
// 设计文档：md/curdesign/ai格斗设计/游戏设定/困难度_v3.md
// 引擎原生 AI 是纯随机按键机，level 只控制按键密度（2 倍跨度），
// 图片识别实测：简单档(1) 20~25s 就能用 10 连击打死站桩玩家。
// v3 把「攻击意愿」从 level 推导：难度越高越主动，而不是只按得越快。
//   level=1 简单：aggression=0 不主动靠近 + 平均约 27s 才出手一次
//                → 打不到站桩玩家（60s 0 伤害的机制性保证）
//   level=8 地狱：0.4s 连击 + 主动压制 + 概率防御 → 数秒击杀
// level<=0（练习假人 / aiLevelAllowed 不通过）走引擎原版随机逻辑。

const (
	tfClosePx = 80.0  // 贴身
	tfReachPx = 110.0 // 尝试出招的最大距离
)

type tfAIProfile struct {
	attackCooldown int32   // 两次进攻的最小间隔（帧）
	attackChance   float32 // 冷却结束那帧发起进攻的概率
	aggression     float32 // 主动接近对手的倾向 0..1
	blockChance    float32 // 对手出招时按后方向防御的概率
	comboLen       int32   // 单次进攻的连击段数
	idleJitter     float32 // 待机时随机微晃的概率
}

// [v3.9] 精确 [0, 1] 均匀随机数（绕开引擎 RandF32(0, m) 上界为 m+1 导致的概率翻倍/虚高坑）
func tfRand01() float32 {
	return float32(Random()) / float32(IMax)
}

// [v3.9] 识别 WinMUGEN 假 AI 激活指令（AI_1..AI_51 / CPU1..CPU35 / time<=1 多步序列）
// 30+ 角色包在 .cmd 中放了这类假指令，一旦被引擎作弊随机抽中就会 VarSet 开启角色自带职业级野 AI
func tfIsFakeAICmdGroup(group []Command) bool {
	if len(group) == 0 {
		return true
	}
	for k := range group {
		c := &group[k]
		if c.maxtime <= 1 && len(c.steps) >= 2 {
			return true
		}
		nm := strings.ToLower(strings.TrimSpace(c.name))
		if strings.HasPrefix(nm, "cpu") {
			return true
		}
		if strings.HasPrefix(nm, "ai") {
			if len(nm) == 2 {
				return true
			}
			ch := nm[2]
			if (ch >= '0' && ch <= '9') || ch == '_' || ch == '-' || ch == ' ' {
				return true
			}
			if strings.HasPrefix(nm, "aiact") || strings.HasPrefix(nm, "ai_act") {
				return true
			}
		}
	}
	return false
}

// [v3.9] 从合法招式里随机挑一条作弊指令（屏蔽所有假 AI 激活指令）
func tfPickCheatCmd(cmds [][]Command) int32 {
	n := int32(len(cmds))
	if n <= 0 {
		return -1
	}
	for tries := 0; tries < 12; tries++ {
		idx := Rand(0, n-1)
		if !tfIsFakeAICmdGroup(cmds[idx]) {
			return idx
		}
	}
	return -1
}

// [v3.9] 解析 aiprofile 参数串并写入 sys（格式 c1:c3:c6:c8|d1:d3:d6:d8[|0|1]，兼兼容旧逗号格式）
func tfApplyAiProfileStr(val string) {
	pf := strings.Split(val, "|")
	if len(pf) >= 2 {
		cs := strings.Split(pf[0], ":")
		if len(cs) < 2 {
			cs = strings.Split(pf[0], ",")
		}
		ds := strings.Split(pf[1], ":")
		if len(ds) < 2 {
			ds = strings.Split(pf[1], ",")
		}
		for i := 0; i < 4 && i < len(cs) && i < len(ds); i++ {
			sys.tfCheat[i] = float32(Atof(cs[i]))
			sys.tfAggr[i] = float32(Atof(ds[i]))
		}
		sys.tfCfgSet = true
	}
	if len(pf) >= 3 {
		sys.tfProWildAI = strings.TrimSpace(pf[2]) == "1"
	}
	fmt.Printf("TF_AIPROFILE:set=%v,wild=%v,c=%v,d=%v\\n", sys.tfCfgSet, sys.tfProWildAI, sys.tfCheat, sys.tfAggr)
}

// [v3.9] 直接从 sys.cmdFlags["-aiprofile"] 懒加载配置（彻底不依赖资产集覆盖的旧 main.lua）
func tfEnsureProfile() {
	if sys.tfCfgParsed {
		return
	}
	sys.tfCfgParsed = true
	if sys.cmdFlags != nil {
		if val, ok := sys.cmdFlags["-aiprofile"]; ok && val != "" {
			tfApplyAiProfileStr(val)
		}
	}
}

// [v3.9.1] 当前档位攻击欲望（0..1 绝对值，允许 0）—— tfProfile 与职业级野 AI 闸门共用
func tfAggrVal(level float32) float32 {
	tfEnsureProfile()
	t := (level - 1) / 7.0
	if t < 0 {
		t = 0
	} else if t > 1 {
		t = 1
	}
	aggr := float32(0.14 + 0.72*t) // 默认绝对值：lv1=14% lv3=34.6% lv6=65.4% lv8=86%
	idx := -1
	switch int(level + 0.5) {
	case 1:
		idx = 0
	case 3:
		idx = 1
	case 6:
		idx = 2
	case 8:
		idx = 3
	}
	if sys.tfCfgSet && idx >= 0 {
		aggr = sys.tfAggr[idx]
		if aggr < 0 {
			aggr = 0
		} else if aggr > 1 {
			aggr = 1
		}
	}
	return aggr
}

// [v3.9.1] 职业级野 AI 攻击欲望闸门（仅在勾选「职业级野 AI」时介入）：
//   在 [Statedef -1/-2/-3] (c.minus < 0) 准备切入攻击状态 (MT_A) 时，按当前档位攻击欲望 aggr 掷骰：
//   - aggr >= 1.0 (100%)：全放行（纯血原版职业级野 AI）
//   - aggr <= 0.0 (0%)  ：全拦截（不出手）
//   - 0 < aggr < 1      ：aggr 概率放行、(1-aggr) 概率拦截（如 99% 即 1% 不触发），
//                         被拦截时挂短静默窗 8+92*(1-aggr) 帧防同帧/次帧重试稀释概率；
//   防御/移动/跳跃/受击/招式内部衔接 (c.minus == 0 或非 MT_A) 一律放行，绝不卡动作。
func tfWildAllowAttack(c *Char, no int32, pn int) bool {
	tfEnsureProfile()
	if !sys.tfProWildAI {
		return true
	}
	if c == nil || c.helperIndex != 0 || c.controller >= 0 || c.minus >= 0 || sys.roundState() != 2 {
		return true
	}
	if pn < 0 || pn >= len(sys.cgi) || c.playerNo < 0 || c.playerNo >= MaxPlayerNo {
		return true
	}
	sb, ok := sys.cgi[pn].states[no]
	if !ok || sb.moveType != MT_A {
		return true
	}
	aggr := tfAggrVal(sys.aiLevel[c.playerNo])
	if aggr >= 1.0 {
		return true
	}
	if aggr <= 0.0 {
		return false
	}
	now := sys.gameTime()
	if now < sys.tfWildBlockUntil[c.playerNo] {
		return false
	}
	if tfRand01() < aggr {
		return true
	}
	cd := int32(8 + 92*(1.0-aggr))
	sys.tfWildBlockUntil[c.playerNo] = now + cd
	return false
}

// 难度 → 决策参数。
// v3.9 绝对值口径对齐：sys.tfCfgSet 为真时，sys.tfAggr[idx]（0..1 绝对值，允许 0）直接驱动
// attackChance / aggression / attackCooldown / comboLen；与前端 UI 14/34/66/86% 完全一致。
func tfProfile(level float32) tfAIProfile {
	aggr := tfAggrVal(level)
	if aggr <= 0 {
		return tfAIProfile{
			attackCooldown: 600,
			attackChance:   0,
			aggression:     0,
			blockChance:    0,
			comboLen:       0,
			idleJitter:     0.05,
		}
	}
	return tfAIProfile{
		attackCooldown: int32(420 - 404*aggr),
		attackChance:   aggr,
		aggression:     aggr,
		blockChance:    0.6 * aggr,
		comboLen:       1 + int32(6*aggr+0.5),
		idleJitter:     0.05 + 0.45*aggr,
	}
}

// [v3.9] 各档作弊率（0..1，精确概率直值，允许 0）—— char.go 作弊掷骰读这里
func tfCheatProb(level float32) float32 {
	tfEnsureProfile()
	idx := -1
	switch int(level + 0.5) {
	case 1:
		idx = 0
	case 3:
		idx = 1
	case 6:
		idx = 2
	case 8:
		idx = 3
	}
	if sys.tfCfgSet && idx >= 0 {
		c := sys.tfCheat[idx]
		if c < 0 {
			return 0
		}
		if c > 1 {
			return 1
		}
		return c
	}
	// 内置默认（精确概率曲线）：lv1=0.3% / lv3=0.98% / lv6=5.05% / lv8=10.7%
	t := (level - 1) / 7.0
	if t < 0 {
		t = 0
	} else if t > 1 {
		t = 1
	}
	return 0.003 + 0.082*t*t + 0.022*t*t*t*t
}

// 最近的、活着的对方根角色（跨 turns/simul 通用）
func tfOpponent(self *Char) *Char {
	var best *Char
	bestD := float32(1e18)
	for pn := 0; pn < MaxPlayerNo; pn++ {
		for _, c := range sys.chars[pn] {
			if c == nil || !c.alive() || c.helperIndex != 0 || c.teamside == self.teamside {
				continue
			}
			dx := c.pos[0] - self.pos[0]
			dy := c.pos[1] - self.pos[1]
			d := dx*dx + dy*dy
			if d < bestD {
				bestD = d
				best = c
			}
		}
	}
	return best
}

func (ai *AiInput) tfReleaseAttacks() {
	ai.at, ai.bt, ai.ct, ai.xt, ai.yt, ai.zt = 0, 0, 0, 0, 0, 0
}

// 随机挑一个攻击键按 dur 帧（不同角色包接线的键不同，随机覆盖）
func (ai *AiInput) tfPress(dur int32) {
	switch Rand(0, 5) {
	case 0:
		ai.at = dur
	case 1:
		ai.bt = dur
	case 2:
		ai.ct = dur
	case 3:
		ai.xt = dur
	case 4:
		ai.yt = dur
	default:
		ai.zt = dur
	}
}

func (ai *AiInput) tfMoveToward(dir int32) {
	ai.dir = dir
	ai.dirt = 2
}

func (ai *AiInput) tfStopMove() {
	ai.dirt = 0
}

// 返回 true = 本帧输入已由决策层接管（Update 直接 return，不走随机 jam）
// 决策优先级：防御 > 进攻连击 > 移动接近 > 待机
func (ai *AiInput) tfDecide(level float32, ch *Char) bool {
	p := tfProfile(level)
	now := sys.gameTime()
	// 每帧先松开攻击键；方向按本帧意图重设（决策模式不做 jam 递减，直接赋值）
	ai.tfReleaseAttacks()
	opp := tfOpponent(ch)
	if opp == nil {
		// 没有活着的对手：待机微晃
		if tfRand01() < p.idleJitter {
			ai.tfMoveToward(Rand(0, 7))
		} else {
			ai.tfStopMove()
		}
		return true
	}
	dx := opp.pos[0] - ch.pos[0]
	adx := dx
	if adx < 0 {
		adx = -adx
	}
	toward, away := int32(2), int32(6) // 2=R, 6=L（0=U 1=UR 2=R 3=DR 4=D 5=DL 6=L 7=UL）
	if dx < 0 {
		toward, away = away, toward
	}
	// ① 防御：对手正在攻击且在威胁距离 → 按住后方向（MUGEN 后防机制）
	if opp.ss.moveType == MT_A && adx < 160 && tfRand01() < p.blockChance {
		ai.tfMoveToward(away)
		ai.dirt = 10
		return true
	}
	// ② 进攻（v3.9）：欲望=0 永不发起进攻；否则冷却到后按 attackChance 掷骰决定是否发起连击
	if p.attackChance > 0 && p.comboLen > 0 {
		if now >= ai.tfCd {
			if tfRand01() < p.attackChance {
				ai.tfCd = now + p.attackCooldown
				ai.tfCombo = p.comboLen
				ai.tfComboAt = now
			} else {
				ai.tfCd = now + p.attackCooldown/2
			}
		}
	} else {
		ai.tfCombo = 0
	}
	if ai.tfCombo > 0 {
		if now > ai.tfComboAt+90 { // 迟到的连击作废（例如一直够不着）
			ai.tfCombo = 0
		} else if now >= ai.tfComboAt && adx <= tfReachPx {
			ai.tfPress(5)
			ai.tfCombo--
			ai.tfComboAt = now + 11 // 段间隔 ~0.18s
			return true
		}
	}
	// ③ 移动：aggression 高 → 压上；低/0 → 原地待机（简单档与 0 欲望「不主动压近」的关键）
	if adx > tfClosePx {
		if p.aggression > 0 && tfRand01() < p.aggression {
			ai.tfMoveToward(toward)
		} else if tfRand01() < p.idleJitter {
			// [v3.1] 低难度晃动绝不朝向对手（实测：8 方向随机游走会漂移凑近后蹭死人）
			dir := away
			switch Rand(0, 3) {
			case 0:
				dir = away
			case 1:
				dir = 4 // 下
			case 2:
				dir = 0 // 上
			default:
				if Rand(0, 1) == 0 {
					dir = away - 1
				} else {
					dir = away + 1
				}
			}
			ai.tfMoveToward(dir)
		} else {
			ai.tfStopMove()
		}
	} else if tfRand01() < p.idleJitter {
		ai.tfMoveToward(Rand(0, 7))
	} else {
		ai.tfStopMove()
	}
	return true
}

// AI button jamming`

const SIG_OLD = 'func (ai *AiInput) Update(level float32) {'
const SIG_NEW = `func (ai *AiInput) Update(level float32, char *Char) {`

const BRANCH_OLD = '\tvar chance, time int32 = 15, 60'
const BRANCH_NEW = `\t// [overlay v3] 决策层接管：有角色上下文且 level>0 → 按状态决策，不走随机 jam
\tif char != nil && level > 0 && ai.tfDecide(level, char) {
\t\treturn
\t}

\tvar chance, time int32 = 15, 60`

const STRUCT_OLD = `type AiInput struct {
	dir, dirt, at, bt, ct, xt, yt, zt, st, dt, wt, mt int32
}`
const STRUCT_NEW = `type AiInput struct {
	dir, dirt, at, bt, ct, xt, yt, zt, st, dt, wt, mt int32
	// [overlay v3] 决策层状态（tfDecide 专用）
	tfCd      int32 // 下次允许掷骰进攻的 GameTime
	tfCombo   int32 // 剩余连击段数
	tfComboAt int32 // 下一连击段的帧时间
}`



const CALL_OLD = '\t\t\t\tsys.aiInput[idx].Update(aiLevel)'
const CALL_NEW = '\t\t\t\tsys.aiInput[idx].Update(aiLevel, char) // [overlay v3] 传角色上下文'

// ---- input.go ----
patch('input.go', [
  [STRUCT_OLD, STRUCT_NEW, 'struct'],
  [SIG_OLD, SIG_NEW, 'signature'],
  [BRANCH_OLD, BRANCH_NEW, 'decide-branch'],
  ['// AI button jamming', HELPERS, 'helpers'],
  [CALL_OLD, CALL_NEW, 'call-site'],
]);

// ---- char.go：两处 ----
// ① getAILevel 钳 0：Ailevel trigger（char 包内置 AI 的开关，如 Hinako-AI.st 的
//    `TriggerAll = Ailevel > 0` → var(59)）永远拿不到 >0 —— 内置 AI 全关，
//    v3 决策层成为唯一 AI 大脑。决策层读的是 sys.aiLevel（不经过这里），不受影响。
//    调用点核对：bytecode.go:2164/3243（Ailevel/AIlevelF trigger）、script.go:8210（Lua 调试）、
//    stats.go:212（战绩记录）——前者是本补丁目的，后两者无害。
// ② 作弊出招概率 = 0.11×t（t=(level-1)/7）：简单档恒 0，地狱档 ~11%（与原版高档持平）。
//    作弊是「直接执行任意招式命令」，绕过输入层，决策层管不住，必须独立压概率。
patch('char.go', [
  [
    `func (c *Char) getAILevel() float32 {
	if c.helperIndex != 0 && c.gi().mugenver[0] == 1 {
		return 0
	}`,
    `func (c *Char) getAILevel() float32 {
	// [overlay v3.9] 职业级野 AI 开关（settings「游戏玩法」，默认 false）：
	// 未勾选时 Ailevel trigger 恒 0（关闭 Hinako-AI.st 等 char 包内置 AI）；
	// 勾选后放开原生 Ailevel，允许角色自带职业级 AI 运行。
	tfEnsureProfile()
	if !sys.tfProWildAI {
		return 0
	}
	if c.helperIndex != 0 && c.gi().mugenver[0] == 1 {
		return 0
	}`,
    'getAILevel-suppress',
  ],
  [
    'func (c *Char) changeStateEx(no int32, pn int, anim, ctrl int32, ffx string) {',
    'func (c *Char) changeStateEx(no int32, pn int, anim, ctrl int32, ffx string) {\n' +
      '\t// [overlay v3.9.1] 勾选「职业级野 AI」时，野 AI 发起攻击招式 (MT_A) 按当前档位攻击欲望概率放行\n' +
      '\tif !tfWildAllowAttack(c, no, pn) {\n' +
      '\t\treturn\n' +
      '\t}',
    'wild-ai-aggr-gate',
  ],
  [
    'if sys.roundState() == 2 && RandF32(0, sys.aiLevel[i]/2+32) > 32 { // TODO: Balance AI scaling\n\t\t\t\t\tcheat = Rand(0, int32(len(root.cmd[root.ss.sb.playerNo].Commands))-1)\n\t\t\t\t}',
      '// [overlay v3.9] 精确概率 tfRand01() < tfCheatProb（彻底修掉 RandF32 上界 +1 带来的 3% 虚高作弊）\n' +
      '\t\t\t\t// 默认（!sys.tfProWildAI）：屏蔽 AI_1..AI_51 / CPU* / time<=1 多步假指令，防止偷偷激活角色包职业级野 AI；\n' +
      '\t\t\t\t// 勾选「职业级野 AI」：允许触发假指令，并保证至少 2%/帧 激活率以体验原版野 AI（实际出招由 tfWildAllowAttack 按欲望调控）。\n' +
      '\t\t\t\ttfEnsureProfile()\n' +
      '\t\t\t\ttfCp := tfCheatProb(sys.aiLevel[i])\n' +
      '\t\t\t\tif sys.tfProWildAI && tfCp < 0.02 {\n' +
      '\t\t\t\t\ttfCp = 0.02\n' +
      '\t\t\t\t}\n' +
      '\t\t\t\tif sys.roundState() == 2 && tfCp > 0 && tfRand01() < tfCp { // TODO: Balance AI scaling\n' +
      '\t\t\t\t\tcmds := root.cmd[root.ss.sb.playerNo].Commands\n' +
      '\t\t\t\t\tif sys.tfProWildAI {\n' +
      '\t\t\t\t\t\tcheat = Rand(0, int32(len(cmds))-1)\n' +
      '\t\t\t\t\t} else {\n' +
      '\t\t\t\t\t\tcheat = tfPickCheatCmd(cmds)\n' +
      '\t\t\t\t\t}\n' +
      '\t\t\t\t}',
    'cheat-curve',
  ],
]);

// ---- system.go：sys 字段 + P1-1 跳过 quickvs 无关角色/舞台预载 + P3-3 加载角色进度埋点 ----
patch('system.go', [
  [
    '\taiInput    [MaxPlayerNo]AiInput',
    '\taiInput    [MaxPlayerNo]AiInput\n' +
      '\t// [overlay v3.9.1] 可配置 AI 参数（直接读 sys.cmdFlags["-aiprofile"]，兼容 loadStart）：\n' +
      '\ttfCfgParsed      bool               // 是否已完成一次 cmdFlags 懒加载\n' +
      '\ttfCfgSet         bool               // 是否由前端传入配置（区分「用户设 0」与「未配置」）\n' +
      '\ttfProWildAI      bool               // 职业级野 AI 开关（默认 false：关 Ailevel 且作弊屏蔽 AI_*/CPU* 假指令）\n' +
      '\ttfCheat          [4]float32         // 各档作弊率 0..1（1/3/6/8 档 → 下标 0..3；允许 0）\n' +
      '\ttfAggr           [4]float32         // 各档攻击欲望 0..1 绝对值（允许 0）\n' +
      '\ttfWildBlockUntil [MaxPlayerNo]int32 // 职业级野 AI 出招被欲望拦截后的短静默截止帧',
    'sys-fields',
  ],
  [
    '\tif sys.cfg.Config.BootLoadingMode > 0 {\n\t\tsc.sff = newSff()',
    '\t// [P1-1 性能优化] quickvs 直启（带 -p1/-p2）永不展示引擎选人屏，跳过 select.def 全角色 SFF 预载\n' +
      '\tif sys.cfg.Config.BootLoadingMode > 0 || (sys.cmdFlags != nil && sys.cmdFlags["-tfquickvs"] != "") {\n\t\tsc.sff = newSff()',
    'skip-quickvs-char-preload',
  ],
  [
    '\tif sys.cfg.Config.BootLoadingMode > 0 {\n\t\tss.sff = newSff()',
    '\t// [P1-1 性能优化] quickvs 直启跳过无关舞台 SFF 预载\n' +
      '\tif sys.cfg.Config.BootLoadingMode > 0 || (sys.cmdFlags != nil && sys.cmdFlags["-tfquickvs"] != "") {\n\t\tss.sff = newSff()',
    'skip-quickvs-stage-preload',
  ],
  [
    '\t// Load character\n\tif !sameChar {',
    '\t// Load character\n\tif !sameChar {\n\t\tfmt.Printf("TF_LOADCHAR:%d,%s\\n", pn, cdef)',
    'log-loadchar-stage',
  ],
  [
    '\ts.intro = s.fightScreen.round.start_waittime + s.fightScreen.round.ctrl_time + 1',
    '\t// [P3-1 性能优化] -fastintro：跳过开场等待（原生 introSkipCall 路径：intro=ctrl_time）\n' +
      '\tif sys.cmdFlags != nil && sys.cmdFlags["-fastintro"] != "" {\n' +
      '\t\ts.intro = s.fightScreen.round.ctrl_time\n' +
      '\t} else {\n' +
      '\t\ts.intro = s.fightScreen.round.start_waittime + s.fightScreen.round.ctrl_time + 1\n' +
      '\t}',
    'fast-intro',
  ],
]);

// ---- compiler.go：P1-4 静默非致命 Unknown state controller parameter 刷屏警告 ----
patch('compiler.go', [
  [
    '\t\tif sys.ignoreMostErrors {\n\t\t\tLogMessage(c.charWarn() + msg)\n\t\t} else {',
    '\t\tif sys.ignoreMostErrors {\n\t\t\t// [P1-4 性能优化] 静默几十条无害参数警告，减少 WASM→JS 桥接日志拷贝\n\t\t\t_ = msg\n\t\t} else {',
    'mute-unknown-sctrl-warn',
  ],
]);

// ---- image.go：P1-2 SFF 一次性内存读取 + 角色精灵延迟解码/按需纹理上传 ----
patch('image.go', [
  [
    'import (\n\t"encoding/binary"',
    'import (\n\t"bytes"\n\t"encoding/binary"',
    'import-bytes',
  ],
  [
    '\tsffv1BasePal bool // SFFv1 sprite palette duplicates the base palette\n}',
    '\tsffv1BasePal bool // SFFv1 sprite palette duplicates the base palette\n' +
      '\t// [P1-2 性能优化] 精灵按需解码/纹理上传字段\n' +
      '\ttfDeferUpload  bool    // 加载期暂缓 GPU 纹理上传\n' +
      '\ttfDirectUpload bool    // 主渲染线程内直接上传纹理（绕开 mainThreadTask 防死锁）\n' +
      '\ttfLazySff      *Sff    // SFFv2 延迟解码源\n' +
      '\ttfLazyOfs      int64\n' +
      '\ttfLazySize     uint32\n' +
      '\ttfLazySrc      *Sprite // size==0 共享精灵的延迟目标\n' +
      '\ttfPendPx       []byte  // 已解码像素但尚未上传 GPU\n' +
      '\ttfPendW        int32\n' +
      '\ttfPendH        int32\n' +
      '\ttfPendD        int32\n' +
      '}',
    'sprite-lazy-fields',
  ],
  [
    'func (s *Sprite) isBlank() bool {\n\treturn s.Tex == nil || s.Size[0] == 0 || s.Size[1] == 0\n}',
    'func tfIsHotSpr(g uint16) bool {\n' +
      '\treturn g == 0 || g == 5 || g == 20 || g == 9000 || g == 5000\n' +
      '}\n\n' +
      '// [P1-2 性能优化] 渲染前确保纹理已就绪（仅在主渲染线程调用，零死锁）\n' +
      'func (s *Sprite) tfEnsureTex() {\n' +
      '\tif s == nil || s.Tex != nil {\n' +
      '\t\treturn\n' +
      '\t}\n' +
      '\tif s.tfLazySrc != nil {\n' +
      '\t\tsrc := s.tfLazySrc\n' +
      '\t\ts.tfLazySrc = nil\n' +
      '\t\tsrc.tfEnsureTex()\n' +
      '\t\ts.Tex = src.Tex\n' +
      '\t\treturn\n' +
      '\t}\n' +
      '\tif s.tfLazySff != nil {\n' +
      '\t\tsff := s.tfLazySff\n' +
      '\t\tofs, sz := s.tfLazyOfs, s.tfLazySize\n' +
      '\t\ts.tfLazySff = nil\n' +
      '\t\tif sff.tfRaw != nil {\n' +
      '\t\t\ts.tfDeferUpload = false\n' +
      '\t\t\ts.tfDirectUpload = true\n' +
      '\t\t\t_ = s.readV2(bytes.NewReader(sff.tfRaw), ofs, sz)\n' +
      '\t\t\ts.tfDirectUpload = false\n' +
      '\t\t}\n' +
      '\t\treturn\n' +
      '\t}\n' +
      '\tif len(s.tfPendPx) > 0 {\n' +
      '\t\tpx, w, h, d := s.tfPendPx, s.tfPendW, s.tfPendH, s.tfPendD\n' +
      '\t\ts.tfPendPx = nil\n' +
      '\t\tif d == 8 {\n' +
      '\t\t\ts.Tex = gfx.newTexture(w, h, 8, false)\n' +
      '\t\t} else {\n' +
      '\t\t\ts.Tex = gfx.newTexture(w, h, d, sys.cfg.Video.RGBSpriteBilinearFilter)\n' +
      '\t\t}\n' +
      '\t\ts.Tex.SetData(px)\n' +
      '\t}\n' +
      '}\n\n' +
      'func (s *Sprite) isBlank() bool {\n' +
      '\tif s.Size[0] == 0 || s.Size[1] == 0 {\n' +
      '\t\treturn true\n' +
      '\t}\n' +
      '\tif s.Tex == nil {\n' +
      '\t\ts.tfEnsureTex()\n' +
      '\t}\n' +
      '\treturn s.Tex == nil\n' +
      '}',
    'sprite-lazy-ensure',
  ],
  [
    '\tsys.mainThreadTask <- func() {\n\t\ts.Tex = src.Tex\n\t}',
    '\tif src.Tex == nil && (src.tfLazySff != nil || len(src.tfPendPx) > 0 || src.tfLazySrc != nil) {\n' +
      '\t\ts.tfLazySrc = src\n' +
      '\t} else {\n' +
      '\t\tsys.mainThreadTask <- func() {\n' +
      '\t\t\ts.Tex = src.Tex\n' +
      '\t\t}\n' +
      '\t}',
    'sharecopy-lazy',
  ],
  [
    '\tsys.mainThreadTask <- func() {\n\t\ts.Tex = gfx.newTexture(int32(s.Size[0]), int32(s.Size[1]), 8, false)\n\t\ts.Tex.SetData(px)\n\t}',
    '\tif s.tfDirectUpload {\n' +
      '\t\ts.Tex = gfx.newTexture(int32(s.Size[0]), int32(s.Size[1]), 8, false)\n' +
      '\t\ts.Tex.SetData(px)\n' +
      '\t\treturn\n' +
      '\t}\n' +
      '\tif s.tfDeferUpload {\n' +
      '\t\ts.tfPendPx = px\n' +
      '\t\ts.tfPendW, s.tfPendH, s.tfPendD = int32(s.Size[0]), int32(s.Size[1]), 8\n' +
      '\t\treturn\n' +
      '\t}\n' +
      '\tsys.mainThreadTask <- func() {\n' +
      '\t\ts.Tex = gfx.newTexture(int32(s.Size[0]), int32(s.Size[1]), 8, false)\n' +
      '\t\ts.Tex.SetData(px)\n' +
      '\t}',
    'setpxl-lazy',
  ],
  [
    '\tsys.mainThreadTask <- func() {\n\t\ts.Tex = gfx.newTexture(sprWidth, sprHeight, sprDepth, sys.cfg.Video.RGBSpriteBilinearFilter)\n\t\ts.Tex.SetData(data)\n\t}',
    '\tif s.tfDirectUpload {\n' +
      '\t\ts.Tex = gfx.newTexture(sprWidth, sprHeight, sprDepth, sys.cfg.Video.RGBSpriteBilinearFilter)\n' +
      '\t\ts.Tex.SetData(data)\n' +
      '\t\treturn\n' +
      '\t}\n' +
      '\tif s.tfDeferUpload {\n' +
      '\t\ts.tfPendPx = data\n' +
      '\t\ts.tfPendW, s.tfPendH, s.tfPendD = sprWidth, sprHeight, sprDepth\n' +
      '\t\treturn\n' +
      '\t}\n' +
      '\tsys.mainThreadTask <- func() {\n' +
      '\t\ts.Tex = gfx.newTexture(sprWidth, sprHeight, sprDepth, sys.cfg.Video.RGBSpriteBilinearFilter)\n' +
      '\t\ts.Tex.SetData(data)\n' +
      '\t}',
    'setraw-lazy',
  ],
  [
    'func (s *Sprite) Draw(x, y, xscale, yscale float32, rxadd float32, rot Rotation, projectionMode int32, fLength float32, fx *PalFX, window *[4]int32) {',
    'func (s *Sprite) Draw(x, y, xscale, yscale float32, rxadd float32, rot Rotation, projectionMode int32, fLength float32, fx *PalFX, window *[4]int32) {\n' +
      '\tif s.Tex == nil {\n' +
      '\t\ts.tfEnsureTex()\n' +
      '\t}',
    'draw-ensure-tex',
  ],
  [
    '\tdebugMissing map[[2]uint16]bool // Sprites not found by animations\n}',
    '\tdebugMissing map[[2]uint16]bool // Sprites not found by animations\n' +
      '\ttfRaw        []byte             // [P1-2] 完整 SFF 字节（供 SFFv2 精灵按需解码）\n' +
      '}',
    'sff-raw-field',
  ],
  [
    '\tvar lofs, tofs uint32\n\tif err := s.header.Read(f, &lofs, &tofs); err != nil {\n\t\treturn nil, err\n\t}\n\n\t// Load SFFv2 palettes\n\tif err := s.loadPalettes(f, lofs); err != nil {\n\t\treturn nil, err\n\t}\n\n\t// Load sprites\n\tspriteList := make([]*Sprite, int(s.header.NumberOfSprites))\n\tvar prev *Sprite\n\tshofs := int64(s.header.FirstSpriteHeaderOffset)\n\tfor i := 0; i < len(spriteList); i++ {\n\t\tif loadingCanceled() {\n\t\t\treturn nil, ErrLoadingCanceled\n\t\t}\n\t\tf.Seek(shofs, 0)\n\t\tspriteList[i] = newSprite()\n\t\tvar xofs, size uint32\n\t\tvar indexOfPrevious uint16\n\t\tswitch s.header.Version[0] {\n\t\tcase 1:\n\t\t\tif err := spriteList[i].readHeader(f, &xofs, &size,\n\t\t\t\t&indexOfPrevious); err != nil {\n\t\t\t\treturn nil, err\n\t\t\t}\n\t\tcase 2:\n\t\t\tif err := spriteList[i].readHeaderV2(f, &xofs, &size,\n\t\t\t\tlofs, tofs, &indexOfPrevious); err != nil {\n\t\t\t\treturn nil, err\n\t\t\t}\n\t\t}\n\t\tif size == 0 {\n\t\t\tif int(indexOfPrevious) < i {\n\t\t\t\tdst, src := spriteList[i], spriteList[int(indexOfPrevious)]\n\t\t\t\tif loadingCanceled() {\n\t\t\t\t\treturn nil, ErrLoadingCanceled\n\t\t\t\t}\n\t\t\t\t// Moved to shareCopy() itself\n\t\t\t\t//sys.mainThreadTask <- func() {\n\t\t\t\tdst.shareCopy(src)\n\t\t\t\t//}\n\t\t\t} else {\n\t\t\t\tspriteList[i].palidx = 0 // index out of range\n\t\t\t}\n\t\t} else {\n\t\t\tswitch s.header.Version[0] {\n\t\t\tcase 1:\n\t\t\t\tisCharFirstSprite := char && (prev == nil || spriteList[i].Group == 0 && spriteList[i].Number == 0)\n\t\t\t\tif err := spriteList[i].read(f, &s.header, shofs+32, size,\n\t\t\t\t\txofs, prev, &s.palList, isCharFirstSprite); err != nil {\n\t\t\t\t\treturn nil, err\n\t\t\t\t}\n\t\t\t\tif isActPal {\n\t\t\t\t\tif spriteList[i].Group == 0 && spriteList[i].Number == 0 {\n\t\t\t\t\t\tspriteList[i].Pal = nil\n\t\t\t\t\t\tspriteList[i].palidx = 0\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\tcase 2:\n\t\t\t\tif err := spriteList[i].readV2(f, int64(xofs), size); err != nil {\n\t\t\t\t\treturn nil, err\n\t\t\t\t}\n\t\t\t}\n\t\t\tprev = spriteList[i]\n\t\t}',
    '\t// [P1-2 性能优化] 一次性将 SFF 读入内存，消除 5000+ 次跨 JS VFS 边界的 Seek/Read\n' +
      '\traw, err := io.ReadAll(f)\n' +
      '\tif err != nil {\n' +
      '\t\treturn nil, err\n' +
      '\t}\n' +
      '\tbr := bytes.NewReader(raw)\n' +
      '\tvar lofs, tofs uint32\n' +
      '\tif err := s.header.Read(br, &lofs, &tofs); err != nil {\n' +
      '\t\treturn nil, err\n' +
      '\t}\n' +
      '\tif char && s.header.Version[0] == 2 {\n' +
      '\t\ts.tfRaw = raw\n' +
      '\t}\n\n' +
      '\t// Load SFFv2 palettes\n' +
      '\tif err := s.loadPalettes(br, lofs); err != nil {\n' +
      '\t\treturn nil, err\n' +
      '\t}\n\n' +
      '\t// Load sprites\n' +
      '\tspriteList := make([]*Sprite, int(s.header.NumberOfSprites))\n' +
      '\tvar prev *Sprite\n' +
      '\tshofs := int64(s.header.FirstSpriteHeaderOffset)\n' +
      '\tfor i := 0; i < len(spriteList); i++ {\n' +
      '\t\tif loadingCanceled() {\n' +
      '\t\t\treturn nil, ErrLoadingCanceled\n' +
      '\t\t}\n' +
      '\t\tbr.Seek(shofs, 0)\n' +
      '\t\tspriteList[i] = newSprite()\n' +
      '\t\tvar xofs, size uint32\n' +
      '\t\tvar indexOfPrevious uint16\n' +
      '\t\tswitch s.header.Version[0] {\n' +
      '\t\tcase 1:\n' +
      '\t\t\tif err := spriteList[i].readHeader(br, &xofs, &size,\n' +
      '\t\t\t\t&indexOfPrevious); err != nil {\n' +
      '\t\t\t\treturn nil, err\n' +
      '\t\t\t}\n' +
      '\t\tcase 2:\n' +
      '\t\t\tif err := spriteList[i].readHeaderV2(br, &xofs, &size,\n' +
      '\t\t\t\tlofs, tofs, &indexOfPrevious); err != nil {\n' +
      '\t\t\t\treturn nil, err\n' +
      '\t\t\t}\n' +
      '\t\t}\n' +
      '\t\tif size == 0 {\n' +
      '\t\t\tif int(indexOfPrevious) < i {\n' +
      '\t\t\t\tdst, src := spriteList[i], spriteList[int(indexOfPrevious)]\n' +
      '\t\t\t\tif loadingCanceled() {\n' +
      '\t\t\t\t\treturn nil, ErrLoadingCanceled\n' +
      '\t\t\t\t}\n' +
      '\t\t\t\tdst.shareCopy(src)\n' +
      '\t\t\t} else {\n' +
      '\t\t\t\tspriteList[i].palidx = 0 // index out of range\n' +
      '\t\t\t}\n' +
      '\t\t} else {\n' +
      '\t\t\tswitch s.header.Version[0] {\n' +
      '\t\t\tcase 1:\n' +
      '\t\t\t\tisCharFirstSprite := char && (prev == nil || spriteList[i].Group == 0 && spriteList[i].Number == 0)\n' +
      '\t\t\t\tif char && !tfIsHotSpr(spriteList[i].Group) {\n' +
      '\t\t\t\t\tspriteList[i].tfDeferUpload = true\n' +
      '\t\t\t\t}\n' +
      '\t\t\t\tif err := spriteList[i].read(br, &s.header, shofs+32, size,\n' +
      '\t\t\t\t\txofs, prev, &s.palList, isCharFirstSprite); err != nil {\n' +
      '\t\t\t\t\treturn nil, err\n' +
      '\t\t\t\t}\n' +
      '\t\t\t\tif isActPal {\n' +
      '\t\t\t\t\tif spriteList[i].Group == 0 && spriteList[i].Number == 0 {\n' +
      '\t\t\t\t\t\tspriteList[i].Pal = nil\n' +
      '\t\t\t\t\t\tspriteList[i].palidx = 0\n' +
      '\t\t\t\t\t}\n' +
      '\t\t\t\t}\n' +
      '\t\t\tcase 2:\n' +
      '\t\t\t\tif char && !tfIsHotSpr(spriteList[i].Group) {\n' +
      '\t\t\t\t\t// 非高频组跳过开局 PNG/RLE 解码，首次渲染时由 tfEnsureTex 原地解码\n' +
      '\t\t\t\t\tspriteList[i].tfLazySff = s\n' +
      '\t\t\t\t\tspriteList[i].tfLazyOfs = int64(xofs)\n' +
      '\t\t\t\t\tspriteList[i].tfLazySize = size\n' +
      '\t\t\t\t} else {\n' +
      '\t\t\t\t\tif err := spriteList[i].readV2(br, int64(xofs), size); err != nil {\n' +
      '\t\t\t\t\t\treturn nil, err\n' +
      '\t\t\t\t\t}\n' +
      '\t\t\t\t}\n' +
      '\t\t\t}\n' +
      '\t\t\tprev = spriteList[i]\n' +
      '\t\t}',
    'loadsff-lazy',
  ],
]);

// ---- sound.go：P1-3 SND 一次性内存索引 + 首次播放按需解码 + 静音跳过 ----
patch('sound.go', [
  [
    'type Snd struct {\n\ttable     map[[2]int32]*Sound\n\tver, ver2 uint16\n\tfilename  string\n}',
    'type tfBytesRSC struct{ *bytes.Reader }\n' +
      'func (tfBytesRSC) Close() error { return nil }\n\n' +
      'type Snd struct {\n\ttable     map[[2]int32]*Sound\n\tver, ver2 uint16\n\tfilename  string\n' +
      '\ttfRaw     []byte                 // [P1-3] SND 原始字节，按需解码\n' +
      '\ttfLazy    map[[2]int32][2]uint32 // group,num -> {dataOffset, subFileLength}\n' +
      '}',
    'snd-lazy-fields',
  ],
  [
    '\tbuf := make([]byte, 12)\n\tvar n int\n\tif n, err = f.Read(buf); err != nil {\n\t\treturn nil, err\n\t}\n\tif string(buf[:n]) != "ElecbyteSnd\\x00" {\n\t\treturn nil, Error("Unrecognized SND file, invalid header")\n\t}\n\tread := func(x interface{}) error {\n\t\treturn binary.Read(f, binary.LittleEndian, x)\n\t}',
    '\t// [P1-3 性能优化] 一次读入内存消除逐条 JS VFS 系统调用；全量加载(max==0)走目录索引+按需解码\n' +
      '\traw, err := io.ReadAll(f)\n' +
      '\tif err != nil {\n' +
      '\t\treturn nil, err\n' +
      '\t}\n' +
      '\tbr := tfBytesRSC{bytes.NewReader(raw)}\n' +
      '\tbuf := make([]byte, 12)\n' +
      '\tvar n int\n' +
      '\tif n, err = br.Read(buf); err != nil {\n' +
      '\t\treturn nil, err\n' +
      '\t}\n' +
      '\tif string(buf[:n]) != "ElecbyteSnd\\x00" {\n' +
      '\t\treturn nil, Error("Unrecognized SND file, invalid header")\n' +
      '\t}\n' +
      '\tread := func(x interface{}) error {\n' +
      '\t\treturn binary.Read(br, binary.LittleEndian, x)\n' +
      '\t}\n' +
      '\tif max == 0 {\n' +
      '\t\ts.tfRaw = raw\n' +
      '\t\ts.tfLazy = make(map[[2]int32][2]uint32)\n' +
      '\t}',
    'snd-readall',
  ],
  [
    '\tfor i := uint32(0); i < loops; i++ {\n\t\tf.Seek(int64(subHeaderOffset), 0)',
    '\tfor i := uint32(0); i < loops; i++ {\n\t\tbr.Seek(int64(subHeaderOffset), 0)',
    'snd-seek-br',
  ],
  [
    '\t\t\tif exists {\n\t\t\t\tLogMessage("WARNING: Duplicate sound key in %v: %v,%v (index %v ignored)", filename, num[0], num[1], i)\n\t\t\t} else {\n\t\t\t\ttmp, err := readSound(f, subFileLength)',
    '\t\t\tif exists {\n\t\t\t\tLogMessage("WARNING: Duplicate sound key in %v: %v,%v (index %v ignored)", filename, num[0], num[1], i)\n\t\t\t} else if max == 0 {\n' +
      '\t\t\t\tif _, lazyExists := s.tfLazy[num]; !lazyExists {\n' +
      '\t\t\t\t\tdataOfs := subHeaderOffset + 16\n' +
      '\t\t\t\t\tif uint64(dataOfs)+uint64(subFileLength) <= uint64(len(raw)) {\n' +
      '\t\t\t\t\t\ts.tfLazy[num] = [2]uint32{dataOfs, subFileLength}\n' +
      '\t\t\t\t\t}\n' +
      '\t\t\t\t}\n' +
      '\t\t\t} else {\n\t\t\t\ttmp, err := readSound(br, subFileLength)',
    'snd-lazy-index',
  ],
  [
    'func (s *Snd) Get(gn [2]int32) *Sound {\n\treturn s.table[gn]\n}',
    'func (s *Snd) Get(gn [2]int32) *Sound {\n' +
      '\tif snd, ok := s.table[gn]; ok {\n' +
      '\t\treturn snd\n' +
      '\t}\n' +
      '\tif s.tfLazy != nil {\n' +
      '\t\tif meta, ok := s.tfLazy[gn]; ok {\n' +
      '\t\t\tif sys.cfg.Sound.MasterVolume == 0 || sys.cfg.Sound.WavVolume == 0 {\n' +
      '\t\t\t\treturn nil\n' +
      '\t\t\t}\n' +
      '\t\t\tdelete(s.tfLazy, gn)\n' +
      '\t\t\tif int(meta[0])+int(meta[1]) <= len(s.tfRaw) {\n' +
      '\t\t\t\ttmp, err := readSound(tfBytesRSC{bytes.NewReader(s.tfRaw[meta[0]:meta[0]+meta[1]])}, meta[1])\n' +
      '\t\t\t\tif err == nil {\n' +
      '\t\t\t\t\ts.table[gn] = tmp\n' +
      '\t\t\t\t}\n' +
      '\t\t\t}\n' +
      '\t\t\tif len(s.tfLazy) == 0 {\n' +
      '\t\t\t\ts.tfRaw = nil\n' +
      '\t\t\t}\n' +
      '\t\t\treturn s.table[gn]\n' +
      '\t\t}\n' +
      '\t}\n' +
      '\treturn nil\n' +
      '}',
    'snd-lazy-get',
  ],
]);

// ---- select_params.go：aiprofile= 参数解析（保留兼容） ----
patch('select_params.go', [
  [
    '\t\tcase "ai":\n\t\t\tp.AI = float32(Atof(val))',
    '\t\tcase "ai":\n\t\t\tp.AI = float32(Atof(val))\n' +
      '\t\tcase "aiprofile":\n' +
      '\t\t\ttfApplyAiProfileStr(val)',
    'aiprofile-parse',
  ],
]);

console.log('done');
