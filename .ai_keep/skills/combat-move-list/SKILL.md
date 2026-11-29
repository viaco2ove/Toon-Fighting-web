---
name: combat-move-list
description: 把 Toon-Fighting 资产集角色的 MUGEN 搓招指令（.cmd [Command] 段）解析成全量招式清单落到资产集 combat-move-list/ 文件夹，可选对单个角色做招式分析（按 KOF 招式表分类 + 伤害/气槽标注）。当用户要求「出招式表 / 写 combat-move-list / 分析角色招式 / 菜单招式分类」时使用。
---

# combat-move-list

## Purpose

把资产集角色的原生搓招指令从 `.cmd` 文件里解析出来，产出结构化清单（JSON），供：
1. **战斗菜单「当前角色招式」**显示（5 标签页：普通技/特殊技/必杀技/超必杀/投技·防御）；
2. 人工审计与招式分析（哪些指令接了状态机、伤害多少、耗气多少）。

两档输出：
- `/combat-move-list {资产集}` —— **全量模式**：资产集全部角色的全部指令（不做任何「能不能搓」的过滤，用户明令）；
- `/combat-move-list {资产集} {角色名}` —— **分析模式**：对单个角色按分类启发式分析出主要招式，填 `cat`/`note` 人工字段（前端优先采用）。

## Input

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `{资产集}` | ✅ | `workshops/toon-fighting-web/map_design/<目录>`（或含 pack.json 的任意资产集根） |
| `{角色名}` | 可选 | `chars/` 下的角色目录名（如 `LinYuKFM`）；给出时进入分析模式 |

## Process

1. **读底账**：扫 `chars/` 全部角色目录 → 每角色 `<id>.def` 的 `[Files]` 段拿 `cmd` 与 st/stcommon 文件列表。
2. **解析指令全集**：`[Command]` 段（大小写混用，正则 `/^\s*\[Command\]\s*$/im`）→ `{name, command, time}`。
   **不过滤**：AI 指令、纯方向指令、未接线指令全部保留（`wired` 字段只做标记）。
3. **wired 标记**（2026-11-29 实测定案口径）：`wired=true` = 指令按了有反应，两条路径任一满足——
   ① st/stcommon 全文里的 `command="名字"` 引用（lowercase 匹配，`!=` 否定条件不计）；
   ② **多 token 且带按钮的搓招序列**——Ikemen 引擎对这类指令有内置触发，不需要角色 st 写
   trigger（实测 LinYuKFM 搓 `~D,DF,F,a` 稳定出招伤害 120×2，而其 st 全包只有 x/y 投技两处引用）。
   单 token 裸键不算（实测裸按 a 键 0 伤害）。
   顺手按 `[Statedef` 块抽取 `damage=` / `poweradd=` / trigger `power>=N` → 每条指令的 damage/poweradd/powerNeed。
   ⚠️ AI 专用指令（`^ai\d+$`）可能被此口径标 wired（引擎会评估其输入）——仅代表输入可识别，不代表 AI 使用。
4. **写文件**：`combat-move-list/_index.json`（全包汇总）+ `combat-move-list/<charId>.json`（每角色）。
   若用户已手建 `combat-move-list` 目录（常见），往里写即可；不存在则 `mkdir -p`。
5. **（分析模式，给了角色名）**：对该角色按 `templates/move-classify.md` 的分类启发式逐条归类，
   写回 `combat-move-list/<charId>.json` 的 `moves[].cat`（5 类之一或 `ai`）与 `moves[].note`（一句备注）。
   分类是启发式，**鼓励人工修正 cat/note**——前端以文件字段优先于内置启发式。
6. **校验**：JSON 可解析 + UTF-8 无 `\uFFFD` 乱码 + 角色数/指令数抽查。

## Output

| 文件 | 内容 |
| --- | --- |
| `combat-move-list/_index.json` | `{pack, note, generated, totalMoves, chars:{<id>:{def,cmdFile,total,wiredCount,moves:[…]}}}` |
| `combat-move-list/<charId>.json` | `{charId, def, cmdFile, total, wiredCount, moves:[{name,command,time,wired,cat?,note?,name_cn?}]}` |

前端消费链（无需重新实现）：`FFDecode.loadCommands`（含 allMoves + damage 抽取）→
`preloadMoves` 读 `combat-move-list/<id>.json` 作覆写层 → 战斗菜单 5 标签页渲染。

## Reference Templates

- [templates/gen-combat-move-list.mjs](templates/gen-combat-move-list.mjs)：全量清单生成脚本（直接跑）
- [templates/move-classify.md](templates/move-classify.md)：分类启发式与人工覆写字段说明

## Examples

- [examples.md](examples.md)：末世资产集 19 角色 1436 条实例 + LinYuKFM 分析案例

## Notes

- **不做「可搓」过滤**（用户明令：「全部不管能不能搓都显示」）——AI 指令也在清单里，前端菜单按 `cat: ai` 排除出标签页并提示数量。
- MUGEN cmd 语法**大小写敏感**：大写=方向（`D/DB/B/F/U/UB/UF`），小写=按钮（`a/b/c/x/y/z` 拳脚、`s` START）；`b` 小写是按钮不是 Back。
- 修饰前缀：`~` 松开、`/` 按住、`$` 仅正方向、`>` 缓冲、`~Ns` 蓄 N 帧。
- wired 匹配是 lowercase 的——`name = "QCF_x"` 与 `command = "qcf_x"` 视为同一条。
- 资产集角色**永不拷进 `ikemen-fs/file/`**（资产归属红线）；清单文件放资产集根下的 `combat-move-list/`，属顶层元数据（不进 VFS manifest）。
- `parseCommands` 的浏览器权威实现在 `ff-decode.js`；改解析口径要同步两处（脚本 + ff-decode.js）。
