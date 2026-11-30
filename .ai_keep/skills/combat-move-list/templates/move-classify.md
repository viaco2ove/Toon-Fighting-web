# 招式分类启发式（UI 5 标签页同款口径）

前端 `index.html` 的 `classifyMove()` 按本口径自动分类；`combat-move-list/<charId>.json` 里
`moves[].cat` / `moves[].note` 人工字段**优先于启发式**——分析模式的核心工作就是填好这两个字段。

## wired 判定（「未接线」的准确含义，2026-11-29 实测定案）

`wired=true` = 指令按了有反应，两条路径任一满足：

1. **st 状态机引用**：st/stcommon 文件里有 `trigger1 = command = "名字"`（lowercase 匹配；
   `command != "x"` 是否定条件，**不计**）；
2. **引擎内置触发**：cmd 指令是「多 token 且带按钮」的搓招序列（如 `~D,DF,F,a`）——
   Ikemen 引擎自动响应这类指令，**不需要角色 st 写 trigger**。
   实测依据：LinYuKFM（98Ryo AI 改包，st 全包只有 x/y 投技两处引用）搓 `~D,DF,F,a`
   稳定出招（雷神拳特效 + TF_HIT 伤害 120×2）；裸按 a 键 0 伤害（单 token 裸键不算接线，
   该包无裸键攻击，攻击全靠搓招 + 技能条泛技能）。

「未接线」（wired=false）= 纯方向/保持类指令或单 token 裸键且 st 无引用——按了确实无反应。

## 5 标签页（KOF 招式表习惯）

| cat | 标签 | 收录 |
| --- | --- | --- |
| `normal` | 普通技 | 裸按钮（`x` / `a`）、正方向+按钮（`F x` 远拳、`D b` 蹲攻击） |
| `special` | 特殊技 | 斜向+按钮（`DF x`）、双击方向无按钮（`F,F` 前冲 / `B,B` 疾退） |
| `command` | 必杀技 | 摇招（`D,DF,F x` 波动 / `F,D,DF x` 升龙 / `D,DB,B x`）、蓄力（`~30$DB x`） |
| `super` | 超必杀 | 多重摇招（`D,DF,D,DB,B` / `D,DF,F,D,DF,F`）、长序列同按终结 |
| `throw` | 投技·防御 | 双按钮同按（`a+x` 近身投）、保持类（`/$x` `/ $B`）、受身 `recovery`、跳跃预备 `jump` |
| `ai` | （无页） | AI 专用野指令（`/^ai\d+$/` 或 command 含 `,s` 且多键混合）——菜单只提示数量 |

## 决策顺序（先命中先归档）

1. `ai`：名字 `^ai\d+$`，或 command 含 START 键（`,s`）且按钮 ≥3 且方向杂乱。
2. `throw`：首 token `/ $` 开头（按住保持类）或名字 `^(hold|jump|recovery|back)`。
3. `super`：（双按钮同按 + 序列 ≥5 token）或方向段 ≥4 或名字含 dm/super/hyper/max/潜在/超必。
4. `command`：蓄力（token 以 `~数字` 开头，如 `~30$DB`）或 方向段 ≥2 且带按钮。
5. `throw`：双按钮同按（短序列）。
6. `special`：斜向+按钮，或方向段 ≥2 且无按钮（FF/BB）。
7. 其余 → `normal`。

## 人工分析要点（填 note / 修 cat）

- **伤害**：脚本/前端已自动抽 st 状态块的 `damage=`（取块内最大值）——helper 型招式伤害在
  helper 状态里抽不到，可在 note 里补（如「本体伤害 0，helper 段 120」）。
- **气槽**：`poweradd=` 正加气/负耗气；超必杀耗气看 trigger 的 `power>=N`（通常 1000/2000）。
- **连段/破绽备注**：从 cns 状态的 `movetype`（A/H）、`hitdef` 属性（H 高段 L 低段 T 投）、
  `air.type`、clsn 尺寸推断；拿不准就写指令直觉描述（「下段，可被站防」）。
- **wired=false 的指令**：纯方向/保持类或单 token 裸键且 st 无引用，按了无反应——
  note 必须标注「未接线」；若它显然是设计好的招式（超必杀序列却 wired=false 属于异常，
  因为多 token 带按钮本应被引擎内置触发），值得在 note 提示「疑似清单/解析异常，需人工核对」。
- 同名指令去重：`loadCommands` 按名字 lowercase 只留第一条，清单脚本不去重——分析时注意。

## 输出字段样例（分析模式写回 <charId>.json）

```json
{
  "moves": [
    { "name": "ryuuko_x", "command": "~D,DF,F,DF,DB,B,x", "time": 1, "wired": true,
      "cat": "super", "name_cn": "龙虎乱舞·攻X",
      "note": "多重摇招超必杀。引擎内置触发（多 token 带按钮），实测可搓" },
    { "name": "x", "command": "x", "time": 1, "wired": true,
      "cat": "normal", "name_cn": "近/远立攻击X", "note": "st 投技引用 + 裸键" },
    { "name": "jump", "command": "~$D,$U", "time": 1, "wired": true,
      "cat": "throw", "note": "跳跃预备输入" }
  ]
}
```

注意：`wired` 由生成脚本/前端按上节口径自动计算（st 引用 ∪ 多 token 带按钮），
分析模式一般不需要手改它——手改只在明确实测出矛盾时进行，并在 note 里写明实测证据。

## 中文名显示（name_cn 字段）

菜单招式名的解析优先级：

1. **清单文件 `moves[].name_cn`**（分析模式填的精确译名，最高优先）；
2. **泛技能借名**：`char.json genericSkills[].cmd` 序列与该指令相同 → 借用泛技能中文名
   （如 LinYuKFM 的「问题风暴」正是 `D,DF,F,y` 指令发的）；
3. **内置词根表** `MOVE_NAME_CN`（index.html）：KOF 98 通行译名，只收录确定度高的词根
   （kohou 虎炮 / koou 虎煌拳 / raijin 雷神拳 / zanretsu·zannretu 暂烈拳 / hien 飞燕疾脚 /
   ryuuko 龙虎乱舞 / tenti 天地霸凰拳 / haou·hauo 霸王翔吼拳），按钮后缀生成「·攻X / ·轻拳」；
4. 都没有 → 显示原名。

显示时中文名为主体、原名以小灰字副标保留（`em.mv-en`），可追溯。

**指令显示（cmdLabel，KOF 招式表紧凑风格，图 2 同款）**：方向箭头连写＋按钮 `+字母`
（`↓↘→+A` / `↙蓄30→+A` / `→→+X` / `A+X` 同按）。按钮字母=手柄六键（A/B/C=轻/中/重拳，
X/Y/Z=攻击）；`~` 释放态不标符号（KOF 表惯例），`~数字`=蓄 N 帧（「↙蓄30」），`/`=按住保持（「蓄」）。
⚠️ 方向表 CMD_DIR 曾漏写 `DF`（下前↘）导致字面显示「DF」——八个方向必须齐全。

**分析模式注意**：资产里的罗马音常有拼写变体（如 `zannretu` vs 标准 `zanretsu`——双 n），
词根表与 name_cn 都要覆盖变体；不确定的译名宁可留空（显示原名）也不要编造。

