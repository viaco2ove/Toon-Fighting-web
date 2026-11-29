# examples —— file-copy-to

## 案例：workshops 增量合并进 Collections 仓库（2026-11-28）

### Input

| 项 | 值 |
|---|---|
| 源 | `D:\...\Toon-Fighting-web\workshops` → 3226 文件 / 1334.8 MB |
| 目标 | `D:\...\Toon-Fighting-Collections\workshops` → 813 文件 / 371 MB（**已有旧副本**） |
| 用户原话 | 「`...\Toon-Fighting-web\workshops\` 复制到 `...\Toon-Fighting-Collections\workshops`」 |

### 关键判断：目标已有旧副本，不能 `/MIR`

先算「目标独有文件」（目标有、源没有）：结果 **0 个**。
这意味着目标那份是源的**严格子集**（上一次拷一半），所以增量覆盖是安全的，不会碰掉任何人的东西。

### 执行

```powershell
# 1) 体检
robocopy <src> <dst> /L /E   # 或本技能 --dry
# 2) 增量复制（只加不删）
robocopy <src> <dst> /E /NFL /NDL /NP /R:1 /W:1
# 3) 核对
Get-ChildItem <dst> -Recurse -File | Measure-Object Length -Sum
```

结果：拷贝 2434 / 跳过 792 / 失败 0，耗时 7 秒（132 MB/s）。
核对：目标 3226 文件 / 1334.8 MB —— 与源**完全一致**。

### 用本技能模板等价重做

```bash
node .zcode/skills/file-copy-to/templates/copy-to.mjs <src> <dst> --dry          # 先看 wouldCopy / dstOnly
node .zcode/skills/file-copy-to/templates/copy-to.mjs <src> <dst>                # 真拷 + 自动核对
node .zcode/skills/file-copy-to/templates/copy-to.mjs <src> <dst> --verify-only   # 只复核（本例输出 copied 0 / skipped 3226 / ok true）
```

### 踩到的点

- 目标 `workshops` 目录本身已存在，**别** `New-Item -Force` 后直接 `Copy-Item -Recurse -Force`：Windows 上 `Copy-Item 目录A 目录B` 在 B 已存在时会把内容拷成 `B\A\`，多出一层。
- robocopy 的 `exit=1` 是**成功**（有文件被复制），不是错误；`>=8` 才是失败。
- 判「拷全了没有」只能看**目标侧的文件数 + 总字节**，不能信 robocopy 的 "Copied" 计数（它不含跳过的）。
