---
name: collections-survival-write
description: 为 Toon-Fighting 资产集编写「故事线生存模式」配置 survival.json：读包底账（角色/职业/阵营/可用池）→ 设计九关式故事弧（Boss 关位置、敌方 1~3 人编队混排、每关开场白/胜利语/失败语各多候选）→ 落盘 UTF-8 并校验 → 用 CDP 探针实测 turns 编队与开场白 → 同步手机。当用户要求「给资产集写生存模式 / 生存模式加剧情 / 每关不同开场白 / Boss 配置 / 敌人编队依次上场」时使用。
---

# collections-survival-write（资产集生存模式故事线配置）

## Purpose

一个资产集（collections）的生存模式有自己的**故事线**：固定关数、Boss 关、有些关敌人单人登场、
有些关多人编队依次上场、每场有不同开场白与胜负结束语（各有多个可能）、每关可独立指定旁白文案源。
这些全部由资产集根的 `survival.json` 驱动，**前端（webapp/ Vue 版）已内建消费逻辑，写对配置即生效，
新资产集零前端改动**。本技能沉淀：配置 schema → 故事弧设计 → 落盘校验 → 探针实测 → 手机同步的全流程，
以及实测踩出的前端竞态（改接线时别退化）。

## Input

| 项 | 必填 | 说明 |
|---|---|---|
| 资产集目录 | ✓ | `workshops/toon-fighting-web/map_design/<故事名>/`（含 chars/、mapping.json、roster.json） |
| 故事素材 | 建议 | 故事名/世界观/角色职业（roster.json、char.json 已带；没有则问用户或读 map_design 同名资料） |
| 关卡设计要求 | 可选 | 关数、Boss 关位置、编队节奏；没有就按本技能默认弧设计 |
| 台词风格 | 可选 | 用户不给就按世界观自写，每关 intro/win/lose 各 2~3 候选 |

## Process

### ① 读包底账（决定谁能当敌人）

- `chars/` 目录清单 + 每个角色 `char.json` 的 displayName/profession/roleType —— **划分阵营**：
  主角与同伴角色（roster.json 里 roleType=player、剧情同伴）**不做敌人**；
- `mapping.json` 的 `charPool` / `charPoolExcluded` —— 编队只能选**池内可跑**角色（排除名单里的是残缺包）；
- 旧 `survival.json`（如有）—— 保留其 Boss 关设定与已验收台词，做增量改写。

### ② 设计故事弧

- `rounds`：固定关数（如 9）= 打满通关；`"infinite"` = 无限续关。**有故事线建议固定关数**；
- Boss 关：`bosses.mini/mid/final.stage` 错开（如 3/6/9），指定 char/title/ai；
- 每关敌方编队 `chars`（1~3 人，引擎 -p2/-p4/-p6 上限 3）：**节奏混排**——单人教学 → 双人 → Boss
  → 单人设伏 → 三人围攻 → Boss → 双人执行队 → 三人亲卫 → 最终 Boss；
- 台词：每关 `intro/win/lose` 各 **2~3 候选**（数组），贴合世界观、引用职业/口头禅；Boss 关台词围绕 Boss 人设。
  没有配置的关回落 `defaultNarration` 池。
- 旁白文案源（可选）：给关键关写 `narrSource: "agent"` 可让该关旁白走后端生成（系统设置为 auto 态时生效）；
  手写候选永远是兜底，agent 出错/超时静默跳过。

### ③ 落盘 + 校验（红线）

- 用 Write 工具写 UTF-8；**写完必须检查**：
  ```js
  const t = fs.readFileSync(p, 'utf8');
  /[\uFFFD]/.test(t) ? '有乱码!' : 'OK';   JSON.parse(t) // 必须通过
  ```
- **chars 必须 ⊆ 包内可跑角色**（不在 chars/ 目录、或被 charPoolExcluded 排除的 = 开打随机回落）；
- 敌方编队不要与玩家方默认绑定实体冲突（避免 1v1 关两边同实体，允许但观感差）。

### ④ 消费点核对（哪些字段生效）

| 字段 | 消费点（webapp/ Vue 版） | 效果 |
|---|---|---|
| `stages["N"].chars` / `bosses.k.char\|chars` | `survEnemies()`（composables/survival.js） | 敌方编队（1~3 人依次上场，turns） |
| `stages["N"].intro/win/lose`、bosses 同名 | `survNarr()`（pickAny：字符串直用/数组随机） | 开场白（对手段气泡）/ 胜败语（结算面板） |
| `stages["N"].narrSource` / `bosses.k.narrSource` | `stageNarrSource()`（composables/useSpeech.js） | 该关旁白文案源：`"agent"` 走后端生成；缺省跟随系统设置 |
| `bosses.k.ai` | `survAiNow()` | 该关 AI 覆盖曲线 |
| `ai{start,step,max}` | `survAiAt()` | 逐关递增曲线 |
| `pool[]` | `survEnemies()` 随机分支 | 随机关对手限定名单 |
| `rounds` | `onMatchResult`（composables/battleLayer.js） | 数字=打满通关结算；"infinite"=无限 |
| `defaultNarration{intro,win,lose[]}` | `survNarr()` 兜底 | 未配置关的旁白 |

**全局难度联动（乘法系数，2026-11-30 起）**：设置 → 战斗 → 游戏难度（简单1/一般3/困难6/地狱8）
换算**乘法系数 ×0.3/×0.5/×1/×1.5**，对 survival.json 的整条曲线（含 boss.ai）相乘后 round 并 clamp [1,8]；
⚠️ 下限钳 1 不是 0（AI=0=人控）；⚠️ 续关链 URL 的 ai 必须写已乘系数的 `survAiAt(stage+1)`（写原始值会丢难度档）。

**文案源三态（2026-12-01 起）**：系统设置 → 战斗开场 → 旁白文案源（`settings.battle.narrSource`）：
`handwritten`（默认，手写旁白）/ `agent`（后端生成）/ `auto`（跟随本文件每关 narrSource，缺省回落手写）。
per-stage `narrSource` 只在 `auto` 态下生效；结算面板文案在手写态取本文件旁白、agent 态走 speech 气泡。

### ⑤ 探针实测

- 复制 `templates/probe-surv-team.mjs` → `.cache/scripts/`，改头部 PARAMS（packId、每关期望编队、
  开场白关键词），跑 10 断言：3 人 turns / 敌单人 / 敌编队 / 开场白含关名 / auto 续关整队+敌编队；
- 已有包快查 Boss 配置：`.cache/scripts/probe-survival-cfg.mjs`；
- ⚠️ 开场白断言要等**揭幕**（`#ready` 撤 `on`）后 +2.5s 读 `#speech`——只等 frames>10 会读在 battleIntro 之前。

### ⑥ 同步手机（用户要求时）

- survival.json 属元数据文件，随包推送：`h5-app-up-collections`（install_asset_pack 覆盖安装）；
- 只有前端接线有改动时才需要重装 APK（`h5-app-install`）。

## Output

| 文件 | 说明 |
|---|---|
| `<资产集>/survival.json` | 故事线配置（本技能主产物） |
| `.cache/scripts/probe-surv-team-<pack>.mjs` | 本包回归探针（跑完留在 .cache） |

## Reference Templates

- [templates/survival-template.json](templates/survival-template.json)：全字段占位模板（`_说明` 键仅供人读，前端忽略）
- [templates/probe-surv-team.mjs](templates/probe-surv-team.mjs)：编队/turns/开场白/auto 续关回归探针（10 断言）

## Examples

- [examples.md](examples.md)：末世包 9 关故事线完整案例（含两处前端竞态的定位与修法）

## Notes

- **编码红线**：中文写完必须查 `\uFFFD`；探针脚本里 `K'` 这类撇号角色名要放双引号字符串；
- **引擎语义**：生存 turns **不摊命**——我方选几人=几条命（versus 才有 1人→3命 的 kofTeam 摊开）；
  1v1 关 turns 退化为旧单挑行为，旧包无需迁移；
- **前端竞态（已修，改接线别退化）**：① `preloadSurvival` 用缓存 Promise 而非布尔 latch（loadPacks 里
  未 await 的首调先占闩 → 后续 await 拿空配置）；② `survEnemies` 每关缓存在 SURV_CFG 到达时必须清
  （首渲染配置未到会先随机一支缓存住，开打还命中它）；
- **对局进行中 0 请求红线**：survival.json 在选人/开打前经 `FFDecode.fetchPackText` 读，不碰对局期；
- 手机端 APK 内消费逻辑与 PC 同源；只改 survival.json 时重推资产集即可，无需重装 APK；
- **非生存也有旁白（2026-12-01 起）**：对战/练习的胜负旁白走 `mapping.json` 的 **`versus` 段**
  （intro/win/lose 数组，结构同 defaultNarration），前端 `vsNarr()` 读取；写 survival.json 时可顺手
  给同包 mapping.json 补 versus 段（三模式结算面板文案都从这里来）；
- **结算面板是 Vue store**（`webapp/src/stores/survEnd.js`）：三模式统一（败=继续挑战/重新选人/放弃，
  胜=下一局/选人）；survival.json 的旁白只管文案，跳转语义在 store 里，改文案不动跳转。
