# examples —— file-copy-to-toon-fig-coll

## 案例：把 workshops 补全进 Collections（2026-11-28）

### Input

| 项 | 值 |
|---|---|
| web 项目根 | `D:\Users\viaco\tools\Toonflow-game\Toonflow-game-plugin-ex\Toon-Fighting-web` |
| 源 | `<web>/workshops` → 3226 文件 / 1334.8 MB |
| Collections 根 | `D:\Users\viaco\tools\Toonflow-game\Toonflow-game-plugin-ex\Toon-Fighting-Collections`（git 私有仓库） |
| 目标 | `<coll>/workshops` → 813 文件 / 371 MB（半年前的旧副本） |

### 判断过程

1. `dstOnly = 0` → 目标那份是源的严格子集，增量覆盖不会冲掉任何独有内容，可以放心拷。
2. 单文件最大 `SuMoKFM.sff` = 42.2 MiB < 50 MiB → 未触发警告，也够不到 100 MiB 硬线。
3. `git check-ignore workshops` 未命中 → 归档确实会入库（不是白拷）。
4. `robocopy /E` 增量：拷贝 2434 / 跳过 792 / 失败 0，7 秒完成（132 MB/s）。
5. 复核：目标 3226 文件 / 1334.8 MB，与源逐文件一致。

### 用模板等价重做

```bash
node .zcode/skills/file-copy-to-toon-fig-coll/templates/sync-workshops.mjs --dry          # wouldCopy 0（本次已同步完）
node .zcode/skills/file-copy-to-toon-fig-coll/templates/sync-workshops.mjs                # 拷 + 核对 + git 摘要
```

本次实跑输出要点：`srcFiles 3226 / dstFiles 3226 / wouldCopy 0 / srcMiB 1334.8 / maxFile 42.2 MiB / gitignore.ignored false`。

### 后续（脚本刻意不做）

- `git status --porcelain` 当时只剩 12 条 `??`（新目录），` M` 的 char.json 是 robocopy 改了 mtime 造成的假修改，git 刷新索引后自动消失——这也说明**mtime 不同不等于内容不同**，别拿 stat 当 diff。
- 提交要用户自己走：`git -C <coll> add workshops && git -C <coll> commit -m "chore: sync workshops"`。
- 仓库总量已从 ~520 MB 涨到 1.3 GB+，越过了 README 里「建议 <1 GB」的口径：再提交前该讨论是否 LFS / filter-repo 瘦身，或者干脆另建独立备份。
