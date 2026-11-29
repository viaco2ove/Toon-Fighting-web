---
name: file-copy-to-toon-fig-coll
description: 把 Toon-Fighting-web/workshops（资产集与美术工作区）增量归档到同级的 Toon-Fighting-Collections 仓库，固定路径、复用 file-copy-to 的「只加不删 + 逐文件核对」，额外做单文件体积红线检查与 git 状态摘要（只提示不自动提交）。当用户说「把 workshops 同步/归档到 Collections / 更新 Collections 的 workshops」时使用。
---

# file-copy-to-toon-fig-coll —— workshops → Collections 归档

## 定位

`Toon-Fighting-Collections` 是「代码 + 素材的版本存档」私有仓库（git），里面 `workshops/` 就是
web 项目的 `workshops/` 的镜像。两边路径固定：

```
源：<...>/Toon-Fighting-web/workshops
目标：<...>/Toon-Fighting-Collections/workshops      ← 同级兄弟目录
```

复制动作本身交给 [file-copy-to](../file-copy-to/SKILL.md)（增量、只加不删、拷完逐文件核对）；
本技能只加**仓库特有的两层检查**：

1. **体积红线**（README 硬限制）：单文件 `> 50 MiB` 警告、`> 100 MiB` 直接拦（exit 5）；目标侧总量做提示。
2. **git 状态摘要**：拷完打印 `git status` 的新增/修改计数 + 待提交命令，**不自动 commit / 不自动 push**。

## 用法

```bash
# 体检（不动盘）：看要拷多少、有没有超大文件、目标独有文件
node .zcode/skills/file-copy-to-toon-fig-coll/templates/sync-workshops.mjs --dry

# 真归档（拷完自动核对 + 打印 git status，不提交）
node .zcode/skills/file-copy-to-toon-fig-coll/templates/sync-workshops.mjs

# 只复核 + 看 git 状态
node .zcode/skills/file-copy-to-toon-fig-coll/templates/sync-workshops.mjs --verify-only
```

环境变量可覆盖路径（换目录结构 / 换机器时）：`TF_WEB_ROOT`、`TF_COLL_ROOT`。

退出码：`0` 成功；`2` 目标有独有文件被拦；`3` 核对不一致；`4` 源不存在；`5` 有文件超过 100 MiB。

## 执行步骤

| 步骤 | 做什么 | 验收 |
|---|---|---|
| ① 定位双侧 | 由脚本自身位置向上 4 层推出 web 项目根，再取同级 `Toon-Fighting-Collections` | 两个根都存在，否则 exit 4 并打印推导结果 |
| ② 体检 | 调 `copy-to.mjs` 的 `plan()`：`dstOnly` / `toCopy` / `toSkip` / `maxFile` | `dstOnly` 非空 → exit 2（先确认那些文件是不是垃圾） |
| ③ 体积红线 | `maxFile > 100 MiB` → exit 5；`> 50 MiB` 只警告并在结果里列出 | 超限文件要么挪出仓库、要么走 LFS，不要硬塞 |
| ④ 复制 + 核对 | 调 `copy-to.mjs` 的 `run()`（含逐文件大小核对） | `ok:true` 且 `missingCount=0` |
| ⑤ git 摘要 | `git -C <coll> status --porcelain`，统计 `??` 新增 / ` M` 修改条数 | 仅打印；提交留给用户决定 |

## 关键约束

- **永远不 `/MIR`、不 `Remove-Item` 目标**：那边是 git 仓库，删除会以「删除记录」进历史，删了也不会让仓库变小，只能 filter-repo 重写。
- **git 不是备份工具**。每次 `git add` 一个 44 MB 的 `.sff` 就多存一份历史快照；README 口径是单文件 ≤50 MiB、仓库 ≤1 GB、**另留独立备份**。拷完如果总量已越线，先跟用户说明再提交。
- **不自动 commit / 不自动 push**。归档提交信息、是否 LFS、要不要瘦身，都是用户的决定。
- 判定 `dstOnly` 用相对路径（大小写不敏感），不要用纯文件名——资产集目录里有同名 `char.json` 几十份。
- 目标 `workshops/` 已在 `.gitignore` 里被忽略时（换仓库可能发生），脚本会提示「归档不会入库」，此时复制是白拷。

## 模板

- [templates/sync-workshops.mjs](templates/sync-workshops.mjs)：包装脚本，复用 `../../file-copy-to/templates/copy-to.mjs` 的 `plan()` / `run()`。

## 示例

参见 [examples.md](examples.md)：2026-11-28 把 813 文件的旧副本补到 3226 文件 / 1334.8 MB 的完整过程。

## 相关技能

- [file-copy-to](../file-copy-to/SKILL.md)：通用版，任意 src → dst。
- [pc-up-collections](../pc-up-collections/SKILL.md) / [h5-app-up-collections](../h5-app-up-collections/SKILL.md)：把资产集**上架到站点**或**推到手机**，和本技能的「归档进 git 仓库」是三件不同的事。
