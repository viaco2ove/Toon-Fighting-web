---
name: char-generic-skills
description: genericSkills（泛技能）配置口径：char.json 条目 schema、五种 atk 伤害语义、属性特效与法术图标、技能条分页、命令桥（tf-cmd.ini → combatfx.lua → setLife）、gen-skills.mjs 批量生成与验证探针。改技能参数 / 排查「没伤害判定」/ 给新角色配技能时读这份。
---

# genericSkills 泛技能配置说明

`chars/<id>/char.json` 的 `genericSkills` 数组是技能条的**唯一真源**：前端读它渲染技能钮、
发招、算伤害；引擎侧 combatfx.lua 只负责把命令桥送来的扣血/回血落到 `setLife`。
KFM 变体包的 char.json 由 `build-kfm-batch.mjs` 生成骨架（不含技能），再由
`gen-skills.mjs` 二次写入 genericSkills。

## 1. 条目 schema

```json
{
  "name": "雷劫直击",
  "desc": "近程攻击：范围2米内的对手都扣血，从胸前发出，特效打到哪里就到哪里",
  "cmd": "y",
  "fx": "thunder",
  "cd": 1,
  "rarity": "common",
  "atk": { "kind": "melee", "rangeM": 2, "dmgPct": 10 }
}
```

| 字段 | 说明 |
|---|---|
| `name` | 技能名；主题前缀 = `theme.storm` 去「风暴」尾巴（雷劫/异火/扫地…） |
| `desc` | 技能条上的说明文案，直接拼参数值（范围/连击数/回复量），改参数要同步改 |
| `cmd` | 指令串，见 §5 |
| `fx` | 属性 key（12 系）→ 决定浮字颜色 / 球体颜色 / 按钮同色 / 法术图标 |
| `cd` | 冷却秒数 |
| `rarity` | common / rare / epic（按钮描边档次） |
| `atk` | 伤害/效果参数对象，按 `kind` 取不同字段，见 §2 |

## 2. atk 五种 kind（伤害语义按 2026-11-28 用户实测口径定死）

伤害全部走**命令桥**（§6）：前端算判定 → 写 `save/tf-cmd.ini` → 引擎 `setLife` →
TF_HIT 回报 → 前端浮字。**特效范围≠攻击范围**：判定只认 headPos 坐标包的距离。

| kind | 参数 | 语义 |
|---|---|---|
| `melee` 近程 | `rangeM`（米）、`dmgPct`（%最大生命） | 施放后 **120ms** 查 `|p2x-p1x| ≤ rangeM×PX_PER_M`（PX_PER_M=55），命中→对手扣血；特效=地面范围圈+胸前光带**打到范围终点**（范围到哪里特效到哪里） |
| `proj` 远程球体 | `speed`（米/帧速度系数）、`pierce`（穿透）、`rangeM`（射程米）、`dmgPct` | 逐帧 AABB 碰撞（半宽 30×半高 62 游戏像素，按「站立宽≈1米」口径）：`pierce:true` → **穿透全场，出场景边缘才清除**，路径上碰到的都扣血；`rangeM` → 走满 `rangeM×55` 距离即爆（如问题风暴射程5米=5个站位）。球体渲染放大（双层光环×2.1 + 双旋转环 + 中心核 + 法术图标） |
| `dash` 突进 | `hits`（连击数）、`dmgPct`（每击%） | **追击式 v3**：双击前进方向起跑 + **按住不放**，每 80ms 查距离，贴身 `≤1.5m` 或 3.5s 超时才松开，随后连打 `hits` 次：每击注入攻击键 + `≤3m` 才扣血。固定时刻判定=放空率极高的根因（已废弃） |
| `retreat` 撤离 | `healPct`（%回血）、`atkUp`（攻击+值）、`durSec`（持续秒） | 向后撤离 + 回血 + 攻击 buff（buff 徽章倒计时） |
| `buff` 强化 | 视实现 | 旧 v3 生成器产物里可能出现，gen-skills 新口径用 retreat 顶替 |

⚠️ `dmgPct`/`healPct` 都是**对手/自己最大生命的百分比**（`setLife` 前按 lifeMax 换算），
不是固定血量。

## 3. 技能数与第 6/7 技

`skillCount`：**5/6/7 混合，不能全是 5 个**（用户硬要求）。

- 第 1~5 技：直击(melee) / 冲击(proj 穿透) / 突进(dash) / 撤离(retreat) / 主题风暴(proj 大射程)
- 第 6 技：**速弹** —— proj 非穿透、弹速快、射程 3 米、低伤害短 CD，适合衔接
- 第 7 技：**重压** —— melee 大范围（2.6~2.9m）高伤害（14~16%）长 CD

## 4. 属性 fx（12 系）

`ATTR_POOL = ['wood','wind','water','dark','light','fire','poison','earth','metal','thunder']`（+`normal` 兜底）。

- **同一角色的技能属性互不重复**（生成器 `used` 集合保证）；跨角色允许重复
- 颜色：`attrColor(fx)` 12 属性色 → 浮字 / 球体 / 按钮同色 / #skfx 爆发层
- **法术图标**：`SPELL_ICON` 映射 → `images/spells/<系>/<招式>.png`（26×26，field-survival
  同款；包内自有 `images/spells/` 优先）。球体 drawImage 时必须切回
  `ctx.globalCompositeOperation='source-over'`
- 主题字段：`theme.storm`（第 5 技名，去「风暴」作 1~4 技前缀）+ `theme.fx`（风暴属性）

## 5. 指令 cmd（前端回放，不依赖角色 .cmd）

`cmd` 串由前端 `compileCommand` 按 **MUGEN 指令语义**合成键盘注入：
方向滑动保持 / `~N` 蓄力 / `f f`·`b b` 双击缓冲 / 方向→按钮不松。键序经
INI2CODE 反查 `settings.keys.p1`（改键位后自动跟随）。

生成器惯例：melee=单键（`BTN_ORDER=['y','z','x','c','b','a']` 轮转）、proj=`~D DF F y`、
dash=`f f`、retreat=`b b`、风暴=`~D DB B x`、速弹=`z`、重压=`c`。

## 6. 伤害命令桥（前端 ↔ 引擎）

```
engineCmdFile({dmgPct, victim, name})          ← 前端判定命中后
  ↓ TF_CMD_QUEUE 串行 + 写完 180ms 间隔
save/tf-cmd.ini  [Cmd] seq=N dmgPct=.. victim=.. name=..
  ↓ combatfx.lua 每 2 帧轮询 loadText（tonum() 安全解析！）
setLife(…)  → TF_HIT:v=2,amt=.. / TF_HEAL:v=1,amt=.. print
  ↓ hookEngineConsole
前端浮字/血条更新
```

**红线**（每条都实测踩过）：

1. `combatfx.lua` 有**引擎层 + 资产集两份**，必须同步改（只改引擎层=真回血永不生效）
2. 改 Lua 必须重建 `ikemen-fs/manifest.json`（+ 包内那份走 rebuild-pack-manifest.mjs）
3. 可选键必须 `tonum()` 封装——`tonumber(nil)` 崩引擎弹原生 alert 堵死 JS 线程
4. `engineCmdFile` **并发写互相覆盖**（Lua 只见最后 seq）→ 必须走 TF_CMD_QUEUE 串行
5. 球体对象的 `dmgPct/pierce/rangeM/name` 必须**挂在球对象上**——闭包变量会被 cmd 滤行丢弃
6. 撤离/探针回血用 `healPct + victim`（practice 假人被打死后 setLife 全静默失效）
7. `name` 必传——TF_HIT 浮字按它标注技能名

## 7. 技能条 UI

- `#skills` 2 列网格（手机竖屏贴右 172px），**每页 4 个**（`SKILLS_PER_PAGE=4`），
  超出自动分页 + 「🔁 切换技能组 n/m」按钮
- 按钮显示 键序 + 名字 + 属性同色描边；CD 走冷却遮罩
- 发招入口 `combatCast(mv)`：按 `atk.kind` 分派特效 + 判定

## 8. gen-skills.mjs 批量生成

```
node .zcode/skills/char-assets-keyframes-generation/templates/gen-skills.mjs \
     <personas.json> <资产集>/chars [--dry]
```

- 读 personas 的 `id / skillCount / theme`，给每个 `<id>/char.json` 写 genericSkills
- 参数按 `seed`（角色序号）变化：rangeM 1.6~2.3、speed 0.9~1.5、hits 2~4、
  healPct 0.8~1.6、atkUp 3~9、dmgPct 按 kind 各档 —— **同批角色参数互不相同**
- 用户指定的第 1 技文案口径：「近程攻击：范围X米内的对手都扣血，从胸前发出，
  特效打到哪里就到哪里」

## 9. 验证探针

| 探针 | 覆盖 |
|---|---|
| `probe-skills-v3` | PC 全链 18 断言：melee 距离判定 / orb 穿透+射程 / dash 3 击 / retreat 回血 |
| `probe-device-mdmg` | 真机 melee 桥伤 |
| `probe-device-orb` | 真机球体碰撞 |

探针要点：practice 模式（`ai=0` 才吃注入键）+ 等 TF_TL `rs>=2`；**先走近**（开局
2.2~2.5m > 2m 近程圈，否则 melee 全空）；`dashT0` 必须取在 clickSkill **之前**（combo
断言耗秒级，取晚了 dmgLog 时间过滤把命中全排除）；dmgLog 是滚动 8 条，按 `at >= t0`
过滤；假人每段前 `window.__tfCmd({healPct:100, victim:2})` 回满血。观测钩子：
`window.__tfCmd` / `window.__tfDashLog`（chaseDone/hitN/err）/ `__tfDmgLog` / `__tfHealLog`。

## 10. 批量样例：通天传授-收徒系统（2026-11-28）

personas（`.cache/ai-frames/_tiantian/personas-tt.json`）14 角色：
6×5 技 + 4×6 技 + 4×7 技 = **82 技**；7 虚化 + 7 碎片与技能无关（那是 KFM 融合参数）。

```json
"陆川": { "id": "LuChuanKFM", "skillCount": 7,
          "theme": { "storm": "雷劫风暴", "fx": "thunder" }, … }
```

产出如：`雷劫直击[melee] 雷劫冲击[proj 穿透] 雷劫突进[dash 3连] 雷劫撤离[retreat]
雷劫风暴[proj 5米] 雷劫速弹[proj 3米快弹] 雷劫重压[melee 大范围]`，角色内属性互不重复。
