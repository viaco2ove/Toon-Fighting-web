# 角色资产里的ai 指令.野ai.收集

> 收录现阶段（截至 2026-12-05）扫描与实测发现的全部野 AI。主文档：[角色资产里的ai 指令.野ai.md](角色资产里的ai%20指令.野ai.md)。
> 引擎侧屏蔽机制见 AGENTS.md「困难度 v3」（tfPickCheatCmd / tfWildAllowAttack）与机制 16。

---

## 一、总览

| 类型 | 架构特征 | 涉及角色（包） | 激活路径 | 现状 |
|---|---|---|---|---|
| ① Krauser 系「反人控 helper 大脑」 | keyctrl=1 helper(10000) + root var(59)=5 | 裁判 CaipanKFM（末世）／骑士 QiShiKFM（赦夜）／陆川 LuChuanKFM（通天） | **trigger52 helper 链（引擎屏蔽罩不住）**+ AI0~50 假指令 | **已静态断根补丁**（2026-12-05） |
| ② 通用假 AI 指令 | `AI0~AI50`／`CPU*`／`time<=1` 多步连打 | 全资产集 30+ 角色包 | 引擎 AI 作弊随机抽中 → VarSet 激活 | **v3.9 引擎已屏蔽**（tfPickCheatCmd） |
| ③ Leona 系 helper | keyctrl=1 但**无 trigger52**，var(59) 只有清零赋值 | Leona（兜底+黑塔）／MouNvziKFM（赦夜）／SuMoKFM（通天）／ZhangWanYiKFM（黑塔） | 无置 1 赋值点 → 天然惰性 | 未处理（历史行为正常） |
| ④ 标准 var(59) 状态机 | 普通 `.cmd`/`.cns` 常时 AI，keyctrl=false | 黑塔包 Hinako／K'／LaoZhouKFM／Lin／Rugal2nd 等 | AI 指令抽取／Ailevel 触发 | v3.9 + 历史 AI 闸补丁覆盖 |

---

## 二、① Krauser 系「反人控 helper 大脑」——已补丁（2026-12-05）

### 涉及角色

| 角色 | 显示名 | 职业 | 所在资产集 | 文件 |
|---|---|---|---|---|
| CaipanKFM | 裁判 | Boss神明 | 末世选择，从解析神明开始成神 | `chars/CaipanKFM/Krauser.cmd` |
| QiShiKFM | 骑士 | 最强执刑人 | 赦夜人冥夜走廊-第二季 | `chars/QiShiKFM/Krauser.cmd` |
| LuChuanKFM | 陆川 | 大罗宗宗主 | 通天传授-收徒系统 | `chars/LuChuanKFM/Krauser.cmd` |

三包的 Krauser.cmd **字节级一致**（同一模板复制）：原版 md5 `358e56d780068a307c8b7cdc31f808c9`（53175 字节），补丁版 md5 `efaf85f0af76d827edb3e5b6fb01b9b8`（53296 字节）——真机核对就比这两个哈希。

### 架构解剖（按 Krauser.cmd 行号）

1. **L1331 `[State -1, AI Motion]`**——回合开始（roundstate=2、`var(59)=0`、出场后 ctrl）生成 `helper(10000)`，`keyctrl = 1`（共享 root 的输入缓冲）、挂在 `pos 9999,9999` 不可见。
2. **L492 `[State 10000, 玩家判定]`**——helper 自己的 command 与 root 的 command **同帧**命中任意方向/攻击键（11 条 trigger OR）→ helper `var(59)=-1` 并 DestroySelf。这是「检测到真人在操作就关野 AI」的反人控闸。
3. **L523 `[State 10000, Lock ON]`**——只看 `root,command` 命中（不要求 helper 侧）→ helper `var(59)=1`。
4. **L1359 `[State -1, AI]`**——root 的 VarSet `var(59) = 5`（AI レベル設定 1~5）：
   - `trigger1~51 = Command = "AI0".."AI50"`（19 键连打 time=0 假指令）——**这条引擎 v3.9 的 tfPickCheatCmd 已屏蔽**；
   - **`trigger52 = NumHelper(10000) && Helper(10000),var(59)`**——helper 链反射，**绕开引擎屏蔽的漏网路径**。
5. **出招块全闸在 var(59) 上**：全 cmd 共 94 个 -1 段 ChangeState 出招块——59 个 `triggerall = !var(59)`（**人控普通技块**，var(59)=0 时成立，人控按键/AI 作弊抽中普通键照常出招）+ 野 AI 块（`var(59)>4` / `var(59)=[1,4]` / `var(59)!=0`，如 `[State AI]` CPU ADV→1900、ciclone→2200）。`var(59)=5` 一点亮，boss 全套连招（Cyclone／Desire／KaiserWave／FatalKaiser／Suplex／DualSobat／KaiserKick／AirT／Blitz／Tomahawk／Phoenix 等 22 个招式指令对应的大招）开跑。
   - 注意大招指令是标准搓招（如 KaiserWave=`~F, B, DB, D, DF, F, y`、FatalKaiser=`~60$DB, B, F, x`），引擎原生随机按键凑不齐——「猛放招连招」只能来自 var(59) 野 AI 块直接 ChangeState。

### 实测数据（PC 对照探针，75 秒窗口，统计 TF_HIT:v=1 即 P1 被击中）

| 配置 | 难度 | P1 被击中 | P1 掉血 | P1 被KO | 备注 |
|---|---|---|---|---|---|
| CaipanKFM 原版 | 简单 ai=1 | 2 次 | 126 | 0 | 简单档点亮少 |
| **CaipanKFM 原版** | **一般 ai=2** | **25 次** | **1962** | **1** | **用户真机观察复现**（生存第 2 关即一般(2)） |
| CaipanKFM 补丁后 | 一般 ai=2 | 2 次 | 178 | 0 | 与简单档同量级 |
| ZhaoDachuanKFM 赵大川（未补丁对照） | 一般 ai=2 | 9 次 | 344 | 0 | 裁判原版是它的 2.6 倍击打／7 倍伤害——「独猛」实锤 |
| CaipanKFM 补丁后·人控冒烟 | ai=0 人控 | 14s 命中 P2 12 次 | — | — | 人控出招无损 |

### 修复：包内静态断根

`[State -1, AI]` VarSet 块头部注入两行（ASCII 注释，cmd 是 latin1/Shift-JIS 混合字节，必须 node latin1 读写保字节不变）：

```ini
[State -1, AI]
;[toon] wild-AI master switch OFF: helper/AI0 chain disabled, engine difficulty takes over (2026-12-05)
triggerall = 0
type = VarSet
...
```

- `var(59)` 恒 0 → 野 AI 块全死、人控块 `!var(59)` 照常（人控行为与原版完全一致——原版人控时 helper 也自灭、var(59) 也是 0）。
- **设置页「职业级野 AI」checkbox 对这三个包不再生效**（包内静态代码读不到引擎 sys）；要体验原版野 AI 需 revert 补丁。
- 工具链：补丁 `.cache/patch-wildai-krauser.mjs`；开关（revert/重apply）`.cache/toggle-wildai-patch.mjs`；原版备份 `.cache/bak/wildai-krauser-20261205/`；对照探针 `.cache/probe-wildai-caipan.mjs <label> [secs] [ai] [P2charId]`；人控冒烟 `.cache/smoke-caipan-human.mjs`。
- **改 cmd 必须同步资产集 manifest.json 的 files 表 + bump stamp**（改后末世 local86／赦夜 local94／通天 local7）；手机端资产集是独立安装数据，三包已重推 PLU110（安装层 md5 `efaf85f0` 核对一致）。
- 教训：曾推演「helper 与 root 共享引擎 AI 输入（char.go:6923 helper 继承 controller）→ L492 玩家判定必然同帧抢先自灭 → 野 AI 不可能点亮」——**实测推翻**（时序竞争实际发生，一般档下真的点亮）。推演必须让位给实测。

---

## 三、② 通用假 AI 指令（AI0~AI50 / CPU* / time<=1 多步）

- 全资产集 30+ 角色包的 `.cmd` 里都有一段 `AI0`~`AI50`（19 键同键连打、time=0）或 `CPU1..CPU35` 或 `time<=1` 多步序列假指令。
- 真人按不出来；引擎 AI 的作弊机制随机抽中指令时若抽中它们，角色包自己的 VarSet 就把 var(59)（或等价变量）置位激活野 AI。
- **引擎 v3.9 已屏蔽**：`tfPickCheatCmd` 抽取时用 `tfIsFakeAICmdGroup` 过滤（识别规则：名字 `ai` 开头+数字/`_`/`-`/空格、`cpu` 开头、`maxtime<=1 && steps>=2`）；勾选「职业级野 AI」checkbox 后放开并保证 ≥2%/帧 激活率（出招再由 tfWildAllowAttack 按欲望调控）。
- 新角色包入库后跑 `node .cache/scripts/patch-char-ai.mjs <包根>` 打 `Ailevel > 0` 闸（防练习/人控模式被点亮）。

---

## 四、③ Leona 系 helper（无 trigger52，天然惰性）——未处理

| 角色 | 所在资产集 | 文件 |
|---|---|---|
| Leona | 兜底 ikemen-fs + 黑塔 | `chars/Leona/leona.cmd` |
| MouNvziKFM | 赦夜人冥夜走廊-第二季 | `chars/MouNvziKFM/leona.cmd` |
| SuMoKFM | 通天传授-收徒系统 | `chars/SuMoKFM/leona.cmd` |
| ZhangWanYiKFM | 黑塔 | `chars/ZhangWanYiKFM/leona.cmd` |

- 特征：`keyctrl=1` helper 存在（同 Krauser 系的检测 helper），但**没有 `Helper(10000),var(59)` 反射链**；全文件 var(59) 引用 33 处，赋值只有 `var(59) = 0`（检测到玩家按键清零）——**没有置 1 的赋值点**，var(59) 恒 0，野 AI 天然不亮。
- 出招块里的 var(59) 都是弱修饰（`var(59)=1 && BackEdgeDist<140` 之类微调），`trigger2 = var(59)>=1` 的投技 AI 化分支也永不成立。
- 历史实测行为正常（兜底 Leona 的 AI Start 块另有 `Ailevel > 0` 闸补丁），**不动**。若未来发现 Leona 系包异常再回头查。

---

## 五、④ 标准 var(59) 状态机（普通架构）

黑塔包全量扫描（特征 `keyctrl=1`／`trigger52=NumHelper`／var(59) 引用密度）结果：

| 角色 | cmd | var(59) 引用 | 判定 |
|---|---|---|---|
| Hinako / SuXiaoKFM | Hinako.cmd | 47 | 标准状态机，激活条件走 AI 指令抽取（v3.9 屏蔽覆盖） |
| K' | command.cmd | 53 | 同上 |
| LaoZhouKFM | takuma.cmd | 64 | 同上 |
| Lin | Lin.cmd | 57 | 同上 |
| Rugal2nd | Rugal2nd.cmd | 81 | 同上 |
| XiaoManKFM | Kula.cmd | 230 | **全读取无写入**（var(59) 恒 0）→ 无野 AI |
| ZhangWanYiKFM | leona.cmd | 33 | Leona 系（见④） |

末世/赦夜/通天包按同特征扫描，除 Krauser 系（①）与 Leona 系（③）外无其它 keyctrl=1 / trigger52 命中。

---

## 六、扫描方法与判据

1. **扫描脚本**（Node latin1 读包文本——Git Bash 的 grep 在中文路径下全是假阴性，报错被 `2>/dev/null` 吞掉后 0 输出像 0 命中，**一律用 node 读**）：

```js
// 遍历资产集 chars/ 下所有 .cmd，读 latin1
const keyctrl = /keyctrl\s*=\s*1/i.test(t);            // helper 收输入
const trig52  = /trigger52\s*=\s*NumHelper/i.test(t)
             || /Helper\(10000\),var\(59\)/i.test(t);   // Krauser 系反射链
const v59     = (t.match(/var\(59\)/gi) || []).length;  // 引用密度
// keyctrl 或 trig52 命中 → 深查；var(59) 只读不写 → 无野 AI
```

2. **区分两种 var(59) 闸**（统计时别混）：`triggerall = !var(59)` 是人控块（var(59)=0 成立）；`triggerall = var(59) > 4` 是野 AI 块。
3. **动态验证**：`.cache/probe-wildai-caipan.mjs`（真实对局 hook console.log 统计 TF_HIT:v=1/d=；KO 后前端 6s reload 丢 window 数据，每 3s 抄快照取最大）。补丁前后跑同参数对比即为点亮与否的判据——静态推演不可靠（见②的教训）。

---

## 七、全量复扫定案（2026-12-05，扫描器沉淀为技能后）

扫描+处置一条龙已固化为项目技能 **wildai-scan**（`node .zcode/skills/wildai-scan/templates/patch-char-ai.mjs "<资产集根>" [--scan-only]`，SKILL.md 含四类分类表与入库流程）。对四个资产集 65 个角色复扫：

- **分类与已知事实全部吻合**：krauser×3（已断根，自动识别补丁标记跳过）、leona×7（Leona/MouNvziKFM/SuMoKFM/ZhangWanYiKFM/BaiZiXuanKFM/XiaoManKFM/LaoLeiKFM，惰性不动）、standard 若干（兜底系历史已带闸）、fakeonly/clean 其余。
- **新发现并处置 1 例**：末世包 **98-kim**（`lee/Kim-2-3.st:4325`）root 常时 AI 开关 `RoundState<=2 && Life>0 → var(59)=1` 无 Ailevel 闸——练习/人控模式角色会自己打自己。已自动加 `triggerall = Ailevel > 0 ;[toon]` + manifest 同步（local87）；同文件 `:1660` 的 helper 上下文写入按安全规则转人工未动。
- 剩余「无闸」写入全部是 helper 上下文（Krauser 系 helper 自身玩家判定逻辑，root VarSet 已断根；Leona 系清零检测），符合设计。
- 手法升级：处置脚本会自动备份到 `.cache/bak/patch-char-ai-<日期>/`、幂等（`;[toon]`/`triggerall = 0` 标记识别）、只给 root 专属块（`Triggerall` 含 `!ishelper`）打闸。

## 八、后续

- [x] 新资产集入库流程固化：`patch-char-ai.mjs --scan-only` 先扫 → 处置重跑 → manifest 同步 → 手机重推 → 动态对照（见技能 wildai-scan）。
- [ ] 若希望「职业级野 AI」checkbox 也能放开 Krauser 系：需要引擎 overlay 侧联动（如 changeStateEx 拦 var(59) 写入），目前未做——静态补丁不可联动是已知取舍。
- [ ] Leona 系若在任何包出现异常行为，先查 var(59) 是否被新模板改出置 1 赋值点。
- [ ] 98-kim `lee/Kim-2-3.st:1660` 的 helper 上下文 var(59)=1 写入待人工确认（该 helper 是 BindToRoot 绑定物，若确认与 root AI 无关可忽略）。
