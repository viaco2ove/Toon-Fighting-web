# Ikemen GO web 引擎 —— 版本记录与定制指南

本目录是**引擎定制的工作台**：记录当前线上引擎的版本坐标、注意事项，以及
「不改引擎源码」实现个性化（Go `-overlay`）的完整方案。

---

## 一、当前引擎版本坐标

| 项 | 值 |
|---|---|
| 引擎源码仓 | `../Toon-WebMUGEN-2.0/ikemen-go-web`（本项目同级） |
| 源码 module | `github.com/ikemen-engine/Ikemen-GO`（go.mod: `go 1.20`） |
| git commit | `47eafed`（**root commit**，唯一提交） |
| commit 标题 | `Sync to the web engine of Mugen Studio 2.4: spectating and winner-stays lobbies` |
| commit 日期 | 2026-11-14 21:06:49 -0800（＝本地 11-15 13:06） |
| 源码同步内容 | **观战（spectating）** + **胜者留场（winner-stays）房间**；`src/netplay.go` +1683 行、`netplay_js.go` +409、`netplay_desktop.go` +160；新增 `third_party/mewkiz-pkg/*`；新增 `tools/build-engine.sh`（构建戳记脚本就是这次加的） |
| 编译产物 | `<引擎仓>/bin/ikemen-v2.wasm`（24,579,579 字节） |
| 产物 sha256 | `dfe38b0d3e4248e87d42b2b09372fe31101717a603b2dab55bf10d94ad9` |
| 源码树 sha256 | `78b457d01478b898e42d189a7ba4c5864e05ac223feb292713163a70036828c4` |
| Go 版本 | go1.23.4 windows/amd64（装在 `D:\Go`，GOPATH=`D:\go-workspace`） |
| 编译命令 | `GOEXPERIMENT=arenas GOOS=js GOARCH=wasm CGO_ENABLED=0 go build -trimpath -buildvcs=false -o bin/ikemen-v2.wasm ./src` |

### 线上 `ikemen.wasm`（项目根，APK 用的那个）

| 项 | 值 |
|---|---|
| 构建时间 | **2026-11-14 09:01**（比上面那个 commit 早约 28 小时） |
| 大小 / sha256 | 25,250,696 字节 / `04d95d2652bbc0b3e4a659b5948353f011768cb46f8c89a01813999ed825e1e2` |

> ⚠️ **线上 wasm 与当前源码树不是同一份**（commit 比它晚 28 小时）。
> 也就是说：线上跑的是 **2.4 同步之前**的引擎，源码树是 **2.4 之后**的。
> 新编产物反而**更小 670KB**。替换线上 wasm = 同时升级引擎版本，
> 必须验证联机（观战/大厅/胜者留场）没回归。

---

## 二、注意事项（踩过的坑）

1. **`GOEXPERIMENT=arenas` 限 Go 1.23.x**
   Go 1.24 起 arenas 实验默认开启、**1.25 已移除该实验** → 旧构建脚本配新 Go 会报未知实验。
   `GOEXPERIMENT=arenas` 在 1.23 上仍然有效，是「arenas 可用 + 生态稳定」的交集。

2. **`-buildvcs=false` 不能省**
   Go 默认把 git revision 与 dirty 标志嵌进二进制 → 同一份源码能编出不同产物，
   「线上引擎是不是这棵树编的」永远答不上。戳记文件就是为回答这个问题存在的。

3. **`-trimpath` 别去掉** —— 去掉本机绝对路径，产物可复现。

4. **Git Bash 里的 Windows 路径**
   `export PATH="D:/Go/bin:$PATH"` 在 Git Bash 下**找不到 go**（`D:/Go/bin/go` 不是可执行路径）。
   要用 `cygpath -u` 转成 `/d/Go` 再拼。

5. **wasm 编译不需要 MSYS2/pacman**（那是编原生 exe 的依赖，见 `ikemen_go_build` 技能）。

6. **`ikemen-fs` 全量进 APK**（`android_h5/sync.mjs` 整目录复制），
   所以改 `ikemen-fs/file/external/script/*.lua` 也要重编 APK 才在手机上生效。
   `ikemen.wasm` 本身在 `rootFiles` 里，同样要重编。

7. **`.ps1` 文件必须纯 ASCII**
   Windows PowerShell 5 读 UTF-8 无 BOM 会按 ANSI 解析，中文注释会导致语法错误。

8. **源码树有一个未提交的本地改动**（`src/netplay_desktop.go`）：
   ```diff
   -lnLocal := nc.ln
   +	// nc.ln 为兼容 wasm 声明成 io.Closer，这里必须用上面已断言的 TCPListener
   +	lnLocal := tcpLn
   ```
   这是上游源码在**桌面端原生编译**下的类型 bug 修正；**wasm 目标不走这条路径**，
   留着它是为了 `ikemen_go_build` 技能编原生 exe 时能过。

---

## 三、个性化引擎：`-overlay` 方案（不改源码）

### 3.1 为什么用 overlay

直接改 `<引擎仓>/src/*.go` 的代价：
- 源码树变脏 → 上游同步时冲突、diff 噪声
- 事后无法分辨「哪些改动是我的、哪些是上游的」
- 想回退只能靠 git stash

Go 的 **`-overlay`** 在**构建期**替换/新增源文件，磁盘上的引擎源码一个字都不动：

```
go build -overlay overlay.json ...
```

`overlay.json` 是 Go 标准格式：
```json
{ "Replace": {
    "D:/.../ikemen-go-web/src/char.go":      "D:/.../patches/src__char.go",
    "D:/.../ikemen-go-web/src/zz_custom.go":  "D:/.../patches/src__zz_custom.go"
} }
```

**key 可以是引擎仓里不存在的路径** → 等于往 package 里**注入新文件**。
这是「像 jar 包一样引入扩展」的最接近形态：**引擎源码零改动，定制以补丁文件形式外挂**。

### 3.2 已验证的能力（2026-11-30 实测）

| 能力 | 验证方式 | 结果 |
|---|---|---|
| 替换现有文件 | overlay 替换 `src/char.go` 为打桩副本 | ✅ 编译通过，产物与基线**字节不同** |
| 新增文件进 package | overlay 注入 `src/zz_overlay_probe.go`（`package main` + 符号被引用） | ✅ 编译通过，产物**字节不同**（真进包了） |
| 源码树零改动 | 编译后 `git status` 仍只有那一个已知脏文件 | ✅ |

⚠️ **新增文件的符号必须被引用**，否则被 linker 剔除 → 产物与基线完全相同，
你会误以为 overlay 没生效（用 `cmp` 对比 sha256 才能发现）。

### 3.3 用法

```bash
cd tools/ikemen-go-web

# 1) 放补丁：patches/ 下的文件名 = 引擎内相对路径（目录分隔符写成 __）
#    例：patches/src__char.go       → 引擎仓 src/char.go（替换）
#        patches/src__zz_custom.go  → 引擎仓 src/zz_custom.go（新增）
#    新增文件必须 package main，且其符号被引擎用到（或用 init() 注册钩子）

# 2) 编译（overlay 自动组装）
node overlay-build.mjs

# 3) 编译并覆盖项目根 ikemen.wasm（自动备份）
node overlay-build.mjs --deploy

# 4) 重编 APK（wasm 在 APK 里，漏这步手机上还是旧引擎）
node ../../.zcode/skills/h5-app-install/deploy.mjs
```

`overlay-build.mjs` 会自动：
- 把 `patches/` 映射成 overlay.json（`__` → 路径分隔符）
- 用正确环境编译（GOOS/GOARCH/CGO/EXPERIMENT/GOFLAGS/GOPROXY）
- 写**戳记**（`bin/ikemen-v2.wasm.build.txt`：engine sha256 + 源码逐文件哈希 + overlay 文件清单 + 构建命令 + go 版本）
- `--deploy` 时备份并覆盖项目根 `ikemen.wasm`

### 3.4 与「直接改源码」的取舍

| | 直接改源码 | overlay（推荐） |
|---|---|---|
| 引擎仓是否变脏 | 是 | **否** |
| 上游同步 | 会冲突 | 无冲突（重新生成 overlay 即可） |
| 改动可追溯 | 混在源码 diff 里 | 独立 `patches/` 目录，一眼看出定制点 |
| 回退 | git checkout | 删掉 patch / 删 overlay.json |
| 新增能力 | 直接加函数 | **新增文件注入 package**（同 package 内可直接调用引擎私有符号） |
| 限制 | 无 | overlay 的 Replace 是**整文件**替换（改一个函数要复制整份文件）；cgo 文件有额外限制（wasm 目标 CGO_ENABLED=0，不涉及） |

### 3.4.1 现成补丁：AI 难度（patches/src__input.go）

当前 `patches/` 里放着**已验证可用**的定制：把引擎的 AI 行为按难度拉开。

#### 引擎原版的两处「与难度无关/差异极小」

| 位置 | 原值 | 影响 |
|---|---|---|
| `src/input.go:1927` 方向键抖动 | `var chance, time int32 = 15, 60` | **完全不看 level** —— 每 15 帧 1/15 概率换随机方向、方向按住 60 帧 |
| `src/input.go:1948` 按键频率 | `chance, time = int32((-11.25*level+165)*7), 30` | level1=1076 帧(17.9s)、level8=525 帧(8.8s) → **只有 2 倍差** |

→ 结论：**「简单(1)也很难」的主因是方向键乱晃 + 按键频率只差 2 倍**，
而不是「AI 会作弊」（下面澄清）。

#### 关于「作弊出招」（`src/char.go:13391`）—— 之前算错了

    if sys.roundState() == 2 && RandF32(0, sys.aiLevel[i]/2+32) > 32 {

`RandF32(0, m)` 均匀分布在 `[0, m]`，所以 `P(>32) = (m-32)/m`：

| level | m = level/2+32 | 实际作弊概率 |
|---|---|---|
| 1 | 32.5 | **1.5%** |
| 5 | 34.5 | 7.2% |
| 8 | 36 | 11.1% |

（早前文档里写的「level1 50% / level8 87.5%」是把 `RandF32(0,m)>32` 误当成
`Random()%32>32` 算的，**结论作废**。作弊影响很小，不是难度难的主因。）

#### overlay 补丁（v3 决策层，2026-12-01 起现行）

> v2 的「调随机参数」路线已废弃（方向反了：按键稀疏≠打不死人），
> 现行方案 = **AI 决策层**（设计文档 `md/curdesign/ai格斗设计/游戏设定/困难度_v3.md`）。

`patches/src__input.go` = 引擎 `src/input.go` 的副本，改三处：

    // Update 签名带 char，level>0 时由决策层接管
    func (ai *AiInput) Update(level float32, char *Char)
    if char != nil && level > 0 && ai.tfDecide(level, char) { return }
    // 调用点同步传 char
    sys.aiInput[idx].Update(aiLevel, char)

决策层（tfDecide）按状态出输入，难度 = 决策参数（t=(level-1)/7 线性插值）：

| level | attackCooldown | attackChance | aggression | comboLen | 真机验收（站桩 P1） |
|---|---|---|---|---|---|
| 1 简单 | 420帧(7s) | 8% | 0（不靠近） | 1 | **70s 存活、0 被命中** ✅ |
| 3 一般 | 306帧 | 31% | 0.29 | 2~3 | — |
| 6 困难 | ~139帧 | 66% | 0.71 | 5 | 17 次命中、72s KO |
| 8 地狱 | 16帧(0.27s) | 96% | 1 | 7 | 17 次命中、64s KO（含 44% 作弊必杀） |

作弊曲线（v3.3，`m=31/(1-0.45t)`）：lv1 **0%** / lv3 12.5% / lv6 31.5% / lv8 **44.2%**
—— 高难度的「必杀技通道」（常规随机键搓不出完整指令）。

低难度晃动**绝不朝向对手**（8 方向随机游走会漂移凑近后蹭死人，实测踩过）。

★ **`RandF32(0,m)` 上界是 m+1**（Random()∈[1,IMax]），`P(>32)=(m+1-32)/(m+1)`——
原版 lv1「作弊」实为 ~3%/帧 = 每秒 1.8 条完整招式 = 「简单档 15s 打死站桩玩家」的
全部根源（m=32 时仍 3%，必须 m≤31，实测踩过）。

`patches/src__char.go` = 引擎 `src/char.go` 的副本，改两处：

    // ① getAILevel() 钳 0 —— Ailevel trigger 恒 0，关闭所有 char 包内置 AI
    //    （Hinako-AI.st 等 var(59) 门；内置 AI 绕过 AiInput，不关它决策层管不住）
    // ② 作弊概率 = 0.11*t：level1 恒 0、level8 ≈11%
    if sys.roundState() == 2 && RandF32(0, float32(32.0/(1.0-0.11*((sys.aiLevel[i]-1.0)/7.0)))) > 32 {

**三条 AI 输入源必须全部接管**（随机 jam / char 内置 AI / 作弊出招），详见设计文档 §10。

⚠️ `level` 是 float32，算式里要显式 `float64(level)`，否则编译报
`mismatched types float32 and float64`。

⚠️ **v2 踩坑记录（历史保留）**：v2 第一版把作弊概率写成 `m = 32 + level*3`，
level1 变 8.6%（比原版 1.5% 高 5.7 倍，方向反了）；v2 抖动参数「调弱」实测反而更强
（time 变短 → 攻击距离内小碎步蹭人）。教训：改概率类公式低端必须一起核对；
参数只在控制「攻击意愿」时才影响击杀时间。

### 3.5 推荐的定制形态

**形态 A —— 外部补丁（最小侵入）**
只替换一个文件、只改一处。例如把 AI 难度曲线拉开（`patches/src__input.go` = 引擎 `src/input.go` 的副本）：

    // 引擎原版
    chance, time = int32((-11.25*level+165)*7), 30
    // ↓ overlay 补丁：低难度更稀疏，level8 不变
    chance, time = int32((165.0-11.25*float64(level))*(1.0+0.35*float64(8.0-float64(level)))*7), 30

⚠️ `level` 是 float32，算式里要用 `float64(level)` 显式转换，否则编译报
`mismatched types float32 and float64`。

**形态 B —— 注入新文件（能力扩展）**
新增 `src/zz_custom.go`（overlay 的 Replace key 可以是不存在的路径），
在 `init()` 里注册钩子或改引擎全局状态，再配合替换一两个小文件把钩子接进流程。

⚠️ 新增文件的符号**必须被引用**（否则 linker 剔除 → 产物与基线完全相同，
你会误判 overlay 没生效）。最省事的做法是留一个 `var _ = yourFunc`。

**形态 C —— 混合**：新增文件承载大部分逻辑，只替换极小的调用点把它接进引擎。

---

## 三点五、路径配置（.env）

所有绝对路径集中在 `tools/ikemen-go-web/.env`，换机器只改这个文件：

    ENGINE=D:/.../Toon-WebMUGEN-2.0/ikemen-go-web     引擎源码仓根（bin/ 在它下面）
    source_dir=D:/.../ikemen-go-web/                   引擎源码目录（src/ 的父目录）
    replaced_with=D:/.../tools/ikemen-go-web/patches/ overlay 补丁目录

读取逻辑在 `tools/ikemen-go-web/env.cjs`（两个脚本共用）：
**环境变量 > .env 文件 > 内置默认**；路径统一转绝对路径并去尾分隔符
（Windows/POSIX 混写不会出问题）。

| 脚本 | 用到的键 |
|---|---|
| `make-patches.cjs` | source_dir（读引擎源码）、replaced_with（写补丁） |
| `overlay-build.mjs` | ENGINE（编译产物目录）、replaced_with（补丁目录）、OVERLAY_JSON（映射输出） |

补丁文件命名规则：`patches/` 下的文件名 = **引擎内相对路径**，目录分隔符写成 `__`
（如 `src__input.go` → 引擎仓 `src/input.go`）。

    node tools/ikemen-go-web/make-patches.cjs           # 从引擎源码重新生成补丁
    node tools/ikemen-go-web/overlay-build.mjs           # 组装 overlay 并编译
    node tools/ikemen-go-web/overlay-build.mjs --deploy  # 编译并覆盖 ikemen.wasm（自动备份）

## 四、验证清单（换引擎后必查）

- [ ] `node overlay-build.mjs` 编译成功、无警告
- [ ] 产物 sha256 与戳记里的一致
- [ ] `cmp` 基线产物 vs overlay 产物：**必须不同**（否则 overlay 没生效）
- [ ] 引擎仓 `git status` 只有那一个已知脏文件（没被 overlay 弄脏）
- [ ] PC 端实机：`node serve.cjs 8105` → 探针起对局截图，确认角色/血条/特效正常
- [ ] 联机相关（2.4 新特性）：观战、胜者留场房间
- [ ] 部署 APK 后手机实机再验一遍（wasm 在 APK 里，漏 `cap sync` 就是旧引擎）
- [ ] 保留 `ikemen.wasm.bak-*` 以便一键回退

---

## 五、相关技能

- `.zcode/skills/build-engine-wasm/` —— 装 Go + 编译 wasm 的完整流程（本目录方案的底层）
- `.zcode/skills/ikemen_go_build/` —— 编**原生 exe**（`Ikemen_GO.exe`，给 `serve.cjs --go` 档用，走 MSYS2）
- `.zcode/skills/h5-app-install/` —— 编译 APK 并装手机（wasm 换新后必跑）
