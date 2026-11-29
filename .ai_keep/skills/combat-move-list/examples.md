# 示例：末世资产集全量清单 + LinYuKFM 分析

## Input

- 全量模式：`combat-move-list 末世选择，从解析神明开始成神`
- 分析模式：`combat-move-list 末世选择，从解析神明开始成神 LinYuKFM`

## 全量模式结果（2026-11-29 实跑）

`combat-move-list/_index.json` + 19 个角色文件，共 **1436 条指令**：

| 角色 | 指令数 | wired 引用名 | cmd 底座 |
|---|---|---|---|
| LinYu/LinYuKF/LinYuKFA/LinYuKFM | 89 ×4 | 9 | Lin.cmd（98Ryo） |
| K' | 125 | 19 | command.cmd |
| CaipanKFM | 102 | 7 | Krauser.cmd |
| 98-kim | 98 | 57 | lee/Kim-cmd.st |
| Hinako | 97 | 0 | Hinako.cmd |
| … | … | … | … |

关键点：**不做可搓过滤**——AI1~44 野指令全在清单里，wired 字段如实标记。

## LinYuKFM 分析案例

- `Lin.cmd` 89 条 → 去重 87 → **wired 74**（st 引用 9：`x/y/jump/holdx/holdy/holda/holdb/holdfwd/holdback`
  ＋ 多 token 带按钮的搓招序列 65：全部必杀/超必杀/蓄力系——引擎内置触发）
- AI 指令 35 条（`cat: ai`，菜单只提示数量）
- 分类结果（前端实测）：普通技 10 / 特殊技 3 / 必杀技 12 / 超必杀 9 / 投技·防御 18
- 误差样本：`Hien2_a`（`~30$DB,F,a`）——首版启发式落普通技，蓄力检测放宽为 `~数字` 前缀后归必杀技

### wired 判定的两轮纠错（2026-11-29，重要）

1. 初版判定=「st 引用」→ 雷神拳（`raijin_a`=`~D,DF,F,a`）被误标未接线。**用户实测搓招出招**
   （雷神拳掌气特效截图）。我先后错误归因「裸键攻击错觉」「引擎默认裸键接线」——都被推翻：
   CDP 键序注入实测，**搓 `~D,DF,F,a` 稳定 TF_HIT 伤害 120×2，裸按 a 键 0×3**。
2. 最终定案：98Ryo 是 Ehnyd AI 改包，st 必杀 trigger 缺失（全包仅 x/y 投技 2 处正向引用），
   **Ikemen 引擎对「多 token 带按钮」的搓招序列有内置触发**——这就是 74 条 wired 的来源。
   教训：**用户的一手实测永远优先于静态代码推断**；实测出招=事实，先怀疑判定链。

## 前端消费链（本次同步实现）

1. `ff-decode.js loadCommands` 返回 `{moves(接线集), allMoves(全量+wired+damage/poweradd/powerNeed)}`
2. `index.html preloadMoves`：MOVES_CACHE（技能条）+ ALL_MOVES_CACHE（菜单）+ 读
   `combat-move-list/<id>.json` 作人工覆写层（cat/note/name_cn 优先）
3. 战斗菜单 `renderMenuMoves`：5 标签页 + 计数徽章 + AI 提示行 + 卡片（中文名+原名小字/
   指令符号/伤害/气槽/备注）

## 坑位记录

- 探针写 `localStorage toonfight:pack-v1` 要用 **`/api/assetpacks` 的 `dir` 字段值**
  （登记簿包 dir=moshi-v1 这类，不是中文目录名）——写错则 PACKS.cur 一直 null，特征是
  菜单显示「没有定义搓招指令」而选人屏却有资产集卡（观测点 `window.__tfPackDir()`）。
- `loadCommands` 内部循环变量不得与外层 `wired` Set 同名（TDZ 被 catch 吞成 null）。
- 语法/逻辑错误都会被 ff-decode.js 的 try/catch 静默吞掉——验证要对比
  「对局内显式传 dir 复调 loadCommands」与「preloadMoves 实际写入」两个结果。
- **CDP 原生 `Input.dispatchKeyEvent`（cdp.mjs 的 `s.key`）对 wasm 引擎无效**——按键全部被吃
  （角色不动、无 TF_HIT，距离恒定）。必须页面内
  `document.dispatchEvent(new KeyboardEvent('keydown'/'keyup', {code, bubbles:true}))`
  （injectKey/虚拟手柄同路径，引擎只读 ev.code 不校验 isTrusted）。
- 键码用标准 `code` 值（轻拳=KeyZ、方向=ArrowDown/ArrowRight），不是 INI token。
- 注入时序闸：roundState<2 时注入被引擎吃掉——等 `TF_TL` 时间线的 `rs>=2` 再动手；
  wasm 启动慢（PC 12s 才 35 帧），等待上限要给足（60×2s）。
- **TF_HIT 的伤害值 `d=` 是搓招是否触发的可靠判据**（雷神拳 120 vs 裸拳无）——
  远比「画面上有没有特效」客观。
