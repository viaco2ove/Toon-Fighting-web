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

// 难度 → 决策参数。
// v3.7 可配置化：sys.tfCfg 由 loadStart 的 aiprofile= 参数填充（settings UI 驱动），
//   c[4]=各档作弊率(0..1) d[4]=各档攻击欲望(0..1)（档位 1/3/6/8 → 下标 0..3）。
// 未配置（全 0）时回落内置 v3.6 默认曲线。
func tfProfile(level float32) tfAIProfile {
	t := (level - 1) / 7.0
	if t < 0 {
		t = 0
	} else if t > 1 {
		t = 1
	}
	p := tfAIProfile{
		attackCooldown: int32(420 - 404*t),
		attackChance:   0.135 + 0.729*t,
		aggression:     0.18 + 0.72*t,
		blockChance:    0.6 * t,
		comboLen:       1 + int32(6*t+0.5),
		idleJitter:     0.05 + 0.45*t,
	}
	// [v3.7] 用户配置覆盖（作弊率直接改 attackChance 同源的掷骰上限；
	//        攻击欲望线性缩放 chance/aggression/comboLen 的合成速率）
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
	if idx >= 0 && (sys.tfCheat[idx] > 0 || sys.tfAggr[idx] > 0) {
		// 作弊率：原版公式 m=32/(1-P)（P=作弊概率），tfCheat 直接给 P
		// 由 char.go 的作弊掷骰读取（这里存 sys，char.go 同补丁读取）
		// 决策层：攻击欲望缩放
		if sys.tfAggr[idx] > 0 {
			p.attackChance *= sys.tfAggr[idx]
			p.aggression *= sys.tfAggr[idx]
			if p.comboLen > 1 {
				p.comboLen = 1 + int32(float32(p.comboLen-1)*sys.tfAggr[idx]+0.5)
			}
		}
	}
	return p
}

// [v3.7] 各档作弊率（0..1，P 直接值）—— char.go 作弊掷骰读这里
func tfCheatProb(level float32) float32 {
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
	if idx >= 0 && sys.tfCheat[idx] > 0 {
		return sys.tfCheat[idx]
	}
	// 内置默认（v3.6 曲线）
	t := (level - 1) / 7.0
	if t < 0 {
		t = 0
	} else if t > 1 {
		t = 1
	}
	m := 31.10 + 2.51*t*t + 1.22*t*t*t*t
	return float32((m + 1 - 32) / (m + 1))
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
		if RandF32(0, 1) < p.idleJitter {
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
	if opp.ss.moveType == MT_A && adx < 160 && RandF32(0, 1) < p.blockChance {
		ai.tfMoveToward(away)
		ai.dirt = 10
		return true
	}
	// ② 进攻（v3.5）：冷却到了就打——掷骰只决定「是否再等一轮」。
	//    v3.4 授权制在 lv3 出现「贴脸 378s 只打 2 次」：掷骰不中就一直干站着。
	if now >= ai.tfCd {
		ai.tfCd = now + p.attackCooldown
		if RandF32(0, 1) >= p.attackChance {
			ai.tfCd = now + p.attackCooldown/2 // 未掷中：缩短一半冷却再试（贴身别干站）
		}
		ai.tfCombo = p.comboLen
		ai.tfComboAt = now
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
	// ③ 移动：aggression 高 → 压上；低 → 原地待机（简单档「打不到」的关键）
	if adx > tfClosePx {
		if RandF32(0, 1) < p.aggression {
			ai.tfMoveToward(toward)
		} else if RandF32(0, 1) < p.idleJitter {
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
	} else if RandF32(0, 1) < p.idleJitter {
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
	// [overlay v3] Ailevel trigger 恒 0 —— 关闭所有 char 包内置 AI
	// （Hinako-AI.st 等的 var(59) 门）。难度行为由 input.go 的 tfDecide 决策层独家承担。
	if true {
		return 0
	}
	if c.helperIndex != 0 && c.gi().mugenver[0] == 1 {
		return 0
	}`,
    'getAILevel-suppress',
  ],
  [
    'if sys.roundState() == 2 && RandF32(0, sys.aiLevel[i]/2+32) > 32 { // TODO: Balance AI scaling',
      '\t\t\t\t// v3.6 终版（用户定）：m = 31.10 + 2.51t² + 1.22t⁴ → lv1 0.3% / lv3 1% / lv6 5% / lv8 10.7%\n' +
      '\t\t\t\t// （lv1 0.3% 用户定；lv3 1% 用户定；攻击欲望各档另降 10%：chance 0.135+0.729t / aggr 0.18+0.72t）\n' +
      '\t\t\t\t// v3.7 作弊率可配置：tfCheatProb 优先读 sys.tfCheat（settings「游戏玩法」），\n' +
      '\t\t\t\t// 未配置回落内置 v3.6 曲线。P 直值 → m = 32/(1-P) 反解回 RandF32 语义\n' +
      '\t\t\t\tif sys.roundState() == 2 && RandF32(0, float32(32.0/(1.0-tfCheatProb(sys.aiLevel[i])))) > 32 { // TODO: Balance AI scaling',
    'cheat-curve',
  ],
]);

// ---- system.go：sys.tfCheat/tfAggr 数组（v3.7 可配置 AI 参数存储）----
patch('system.go', [
  [
    '\taiInput    [MaxPlayerNo]AiInput',
    '\taiInput    [MaxPlayerNo]AiInput\n' +
      '\t// [overlay v3.7] 可配置 AI 参数（settings「游戏玩法」→ loadStart aiprofile=）：\n' +
      '\ttfCheat [4]float32 // 各档作弊率 0..1（1/3/6/8 档 → 下标 0..3；0=未配置用内置曲线）\n' +
      '\ttfAggr  [4]float32 // 各档攻击欲望 0..1（缩放 attackChance/aggression/comboLen）',
    'sys-fields',
  ],
]);

// ---- select_params.go：aiprofile= 参数解析 ----
// 格式：aiprofile=<c1>,<c3>,<c6>,<c8>|<d1>,<d3>,<d6>,<d8>（| 段间 , 档内；点留给小数）
patch('select_params.go', [
  [
    '\t\tcase "ai":\n\t\t\tp.AI = float32(Atof(val))',
    '\t\tcase "ai":\n\t\t\tp.AI = float32(Atof(val))\n' +
      '\t\tcase "aiprofile":\n' +
      '\t\t\t// [overlay v3.7] settings「游戏玩法」→ 前端 argv → loadStart 参数\n' +
      '\t\t\tpf := strings.Split(val, "|")\n' +
      '\t\t\tif len(pf) == 2 {\n' +
      '\t\t\t\tcs := strings.Split(pf[0], ",")\n' +
      '\t\t\t\tds := strings.Split(pf[1], ",")\n' +
      '\t\t\t\tfor i := 0; i < 4 && i < len(cs) && i < len(ds); i++ {\n' +
      '\t\t\t\t\tsys.tfCheat[i] = float32(Atof(cs[i]))\n' +
      '\t\t\t\t\tsys.tfAggr[i] = float32(Atof(ds[i]))\n' +
      '\t\t\t\t}\n' +
      '\t\t\t}',
    'aiprofile-parse',
  ],
]);

console.log('done');
