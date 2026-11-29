---
name: file-copy-to
description: 把源目录（或单个文件）安全增量复制到目标路径：先体检目标是否已有独有文件、再只覆盖新增/变更、最后逐文件核对数量与字节，默认绝不删除目标里多出来的东西。当用户说「把 X 复制到 Y / 同步到 Y / 拷到 Y 目录」且目标可能已存在旧副本时使用。
---

# file-copy-to —— 目录安全增量复制 + 核对

## 定位

「复制到某目录」这类请求里，目标目录**往往已经有一份旧副本**（上一次拷的、别人给的、半途中断的）。
直接 `Copy-Item -Recurse -Force` 或 `robocopy /MIR` 都有坑：前者会覆盖同名文件但留下垃圾，后者会**删掉目标独有文件**。
本技能的口径是**只加不删**：

1. 目标不存在 → 普通全量复制。
2. 目标已存在 → 先算「目标独有文件」（目标有、源没有），有独有文件就**默认停下**（`exit 2`）报告，除非显式 `--allow-dst-extra` 说明那些是垃圾。
3. 只在源里存在且 `大小或 mtime 不同`的文件才覆盖，相同直接跳过。
4. 复制完**核对**：目标总文件数 == 源总文件数、总字节一致、逐文件大小一致。

## 用法

```bash
# 体检（不动盘）：看源有多大、目标有什么独有文件、预估要拷多少
node .zcode/skills/file-copy-to/templates/copy-to.mjs <src> <dst> --dry

# 真拷（目标有独有文件时会 blocked，exit 2）
node .zcode/skills/file-copy-to/templates/copy-to.mjs <src> <dst>

# 确认目标独有文件确实是垃圾、可以留着不动
node .zcode/skills/file-copy-to/templates/copy-to.mjs <src> <dst> --allow-dst-extra

# 只核对，不拷（拷完复核、或怀疑少拷时用）
node .zcode/skills/file-copy-to/templates/copy-to.mjs <src> <dst> --verify-only
```

输出一段 JSON 摘要（`src/dst/copied/skipped/dstOnly/failed/sizeBytes/verify`），便于塞进上层脚本判断。
退出码：`0` 成功或已被判为成功；`2` 目标有独有文件被拦；`3` 复制后核对不一致；`4` 源不存在。

## 执行步骤

| 步骤 | 做什么 | 验收 |
|---|---|---|
| ① 解析路径 | 相对路径按当前工作目录转绝对，`Test-Path`/`fs.existsSync` 确认源存在 | 源不存在 → exit 4，不碰目标 |
| ② 盘点源 | 递归 walk 源目录，统计文件数、总字节、单文件最大 | 拿到 src 清单（含 mtime/大小） |
| ③ 盘点目标 | 递归 walk 目标（不存在则记为 0），逐条对比得出 `dstOnly`（目标独有）与 `toCopy/toSkip` | `dstOnly` 非空且无 `--allow-dst-extra` → exit 2 并打印前 10 条 |
| ④ 复制 | 建目录、`copyFile` 后 `utimes` 同步 mtime；只动 `toCopy` | 打印 copied/skipped/failed |
| ⑤ 核对 | 重扫目标：文件数必须等于源、每个源文件在目标的大小必须一致 | 任一不符 → exit 3 |

## 关键约束

- **默认不删**。目标里多出来的文件永远保留；要清理是另一件事，必须先问用户。
- **不用 `robocopy /MIR`、不用 `Remove-Item -Recurse` 预清空**。这两个都会让「用户自己的文件」无声消失。
- `dstOnly` 判定的键是**相对路径**（alpha 一致、大小写不敏感，Windows 上 `Map_Demand` 和 `map_demand` 算同一个），不是文件名。
- 大目录（GB 级、几千文件）walk 会比较慢，但比「先删再拷」安全得多；这类任务一句 `--dry` 就能提前说清代价。
- 传输过程别开别的窗口抢盘；GB 级拷完一定要看核对结果，不要凭 robocopy 的 "Copied" 数当结论。

## 模板

- [templates/copy-to.mjs](templates/copy-to.mjs)：可执行引擎，也导出 `plan()` / `run()` 供上层脚本复用。

## 示例

参见 [examples.md](examples.md)：把 `Toon-Fighting-web/workshops` 增量合并进 `Toon-Fighting-Collections/workshops` 的完整过程（813 → 3226 文件）。

## 相关技能

- 目标就是 `Toon-Fighting-Collections` 仓库时，用 [file-copy-to-toon-fig-coll](../file-copy-to-toon-fig-coll/SKILL.md)：固定路径 + 仓库体积红线 + git 状态摘要。
