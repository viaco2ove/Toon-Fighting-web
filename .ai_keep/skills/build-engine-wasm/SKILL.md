---
name: build-engine-wasm
description: 在 Windows 上安装 Go 工具链并从上游源码编译 Ikemen GO 的 web wasm 引擎（ikemen.wasm），用于修改引擎 Go 源码后重新出引擎二进制。涵盖 Go 下载校验、GOPATH 模块缓存复用、离线/在线编译、构建戳记、部署到项目根与重编 APK。Use when the user asks to 编译引擎 wasm / build ikemen wasm / 重编引擎 / 改引擎 Go 源码后出二进制 / 引擎 wasm 部署到手机。
---

# build-engine-wasm（Ikemen GO web wasm 引擎编译）

## Purpose

把「改引擎 Go 源码 → 重新编译成 web wasm → 部署到项目与手机」这件上下文密集的事
固化成可重复流程。适用场景：

- 要改引擎行为（如 AI 难度、渲染、判定）——引擎 Go 源码在上游仓 `../Toon-WebMUGEN-2.0/ikemen-go-web`，
  改完必须重编 wasm 才能生效（运行时**不能**改 Go 代码）
- 上游源码更新后需要重新出二进制
- 换机器 / 新环境从零搭建 Go 工具链

**与 `ikemen_go_build` 的分工**：那个技能编**原生 exe**（`Ikemen_GO.exe`，走 MSYS2/MINGW64，
给 `serve.cjs --go` 档用）；本技能编 **web wasm**（浏览器/APK 用的 `ikemen.wasm`，
只需 Go、不需要 MSYS2）。

## Input

必填：

| 项 | 说明 | 默认 |
|---|---|---|
| 引擎源码仓路径 | 含 `src/`、`go.mod`、`tools/build-engine.sh` | `../Toon-WebMUGEN-2.0/ikemen-go-web` |
| Go 安装目录 | Windows 版 go1.20+ 的解压根（需含 `bin/go.exe`） | `D:\Go` |

可选：

| 项 | 说明 | 默认 |
|---|---|---|
| GOPATH | Go 模块缓存根（有缓存可离线编译） | `D:\go-workspace` |
| GOPROXY | 补缺失依赖用的代理 | `https://goproxy.cn,direct` |
| 部署目标 | 覆盖项目根 `ikemen.wasm` | 仅编译时不动 |

## Process

### Step 1 — 装 Go（缺失才做）

go.dev 直连常被重置，**用国内镜像**：

```bash
node -e "fetch('https://golang.google.cn/dl/?mode=json').then(r=>r.json()).then(j=>{
  console.log(j[0].version); const w=j[0].files.find(f=>f.os==='windows'&&f.arch==='amd64'&&f.kind==='archive');
  console.log(w.filename,(w.size/1048576).toFixed(1)+'MB',w.sha256);})"
```

- **版本选择**：go.mod 要求 `go 1.20+`；但构建命令带 `GOEXPERIMENT=arenas`
  （Go 1.24+ 已默认 arenas、1.25 移除该实验），**选 1.23.x 最稳**
- 下载后**必须校验 sha256**（`mode=json&include=all` 能拿到官方哈希）
- 解压到 `D:\Go`（解压 7.8 万个文件很慢，后台跑 + 轮询 `D:\Go\bin\go.exe` 出现）

### Step 2 — 环境变量（持久化）

```powershell
Set-ItemProperty -Path HKCU:\Environment -Name Path -Value ($env:Path + ';D:\Go\bin')
Set-ItemProperty -Path HKCU:\Environment -Name GOPATH -Value 'D:\go-workspace'
```

GOPATH 指向既有模块缓存目录时，**依赖全命中可离线编译**（`GOPROXY=off`）。

### Step 3 — 编译（核心命令）

```bash
cd <引擎仓>
export PATH="/d/Go/bin:$PATH" GOPATH="D:/go-workspace" GOPROXY="https://goproxy.cn,direct" GOFLAGS="-mod=mod"
GOEXPERIMENT=arenas GOOS=js GOARCH=wasm CGO_ENABLED=0 \
  go build -trimpath -buildvcs=false -o bin/ikemen-v2.wasm ./src
```

- `-buildvcs=false` **必需**：否则 Go 把 git revision + dirty 标志嵌进二进制，
  同一份源码能编出不同产物，「线上引擎是否这棵树编的」就永远答不上
- `CGO_ENABLED=0`、`GOOS=js GOARCH=wasm` 是 wasm 目标的三件套
- **只差一两个依赖时**（`module lookup disabled by GOPROXY=off`）说明缓存不全，
  放开 GOPROXY 用国内代理补一次即可
- 首次编译约 20~60s（依赖全命中时更快）

**推荐用引擎自带脚本**（[templates/build-engine-wasm.sh](templates/build-engine-wasm.sh)）：
它调 `tools/build-engine.sh`，额外生成**戳记文件** `bin/ikemen-v2.wasm.build.txt`
（engine sha256 + 每个源文件 sha256 + 构建命令 + go 版本 + git commit/dirty）——
以后能证明「部署的引擎是不是这棵树编的」。

### Step 4 — 验证产物

```bash
ls -la bin/ikemen-v2.wasm          # 约 24.6MB
sha256sum bin/ikemen-v2.wasm
cat bin/ikemen-v2.wasm.build.txt   # 戳记
```

**与线上 wasm 对比**是重要的信息：源码树这期间若有更新，新编产物与线上
`ikemen.wasm` 必然不同（大小/hash 都变）——说明当前源码比线上版本新，
替换线上 wasm 前要考虑这个行为差异。

### Step 5 — 部署到项目

```bash
bash .cache/scripts/build-engine-wasm.sh --deploy
```

- 脚本会**备份**原 `ikemen.wasm`（`ikemen.wasm.bak-<时间戳>`）再覆盖
- `ikemen.wasm` 在 `android_h5/sync.mjs` 的 `rootFiles` 里 → **进 APK**
- ⚠️ 部署后必须重编 APK，否则手机上还是旧引擎（见 Step 6）

### Step 6 — 重编 APK（wasm 进了 APK 才需要）

```bash
node .zcode/skills/h5-app-install/deploy.mjs
```

`h5-app-install` 的四步流水线里 `sync.mjs` 会复制新的 `ikemen.wasm`，
但**必须接 `npx cap sync android`**（它才是把 `www/` 拷进 APK assets 的那步）。

## Output

| 产物 | 位置 |
|---|---|
| 编译好的 wasm | `<引擎仓>/bin/ikemen-v2.wasm`（≈24.6MB） |
| 构建戳记 | `<引擎仓>/bin/ikemen-v2.wasm.build.txt` |
| 部署后的引擎 | 项目根 `ikemen.wasm`（原文件备份为 `ikemen.wasm.bak-*`） |
| 编译脚本 | `.cache/scripts/build-engine-wasm.sh` |

## Reference Templates

- [templates/build-engine-wasm.sh](templates/build-engine-wasm.sh)：编译 + 戳记 + 可选部署的一键脚本
- [templates/env-setup.ps1](templates/env-setup.ps1)：Go 安装与用户环境变量持久化

## Examples

- [examples.md](examples.md)：「装 Go → 编译 wasm → 发现线上 wasm 与源码不同」的完整实录，
  含 sha256 校验、goproxy.cn 补依赖、引擎 AI 难度语义分析

## Notes

1. **运行时改不了引擎**——Go 源码改动必须重编 wasm 才生效（wasm 是构建期产物，不进 git）。
2. **go.dev 直连会被重置**，`golang.google.cn` 可用；`mirrors.aliyun.com/golang/?mode=json`
   返回的是 HTML，别用。
3. **`GOEXPERIMENT=arenas` 限定 1.23.x**：Go 1.24+ 该实验默认开启、1.25 移除，
   老版本引擎的构建脚本配新 Go 会报未知实验。
4. **`-buildvcs=false` 不能省**：Go 默认把 git revision 和 dirty 标志嵌进二进制。
5. **`-trimpath` 别去掉**：它去掉本机绝对路径，产物可复现。
6. **wasm 编译不需要 MSYS2/pacman**（那是原生 exe 的依赖）；只需要 Go。
7. **改引擎后验证成本高**：wasm 25MB 进 APK，每轮验证要重编 + 装手机 +
   起引擎 + 截图。批量改引擎逻辑前先在 Go 侧写单元测试或用 `go build` 的编译期检查。
8. **引擎 AI 难度语义（2026-11-30 实测）**：`src/input.go` 的
   `chance = (-11.25*level+165)*7` → level1=1076 帧/次、level8=525 帧/次（仅 2 倍差）；
   方向键抖动与难度无关（固定每 15 帧换随机方向）；
   `src/char.go` 另有「作弊出招」——概率 `RandF32(0, aiLevel/2+32) > 32`
   → level1 仍有 50%、level8 87.5% 概率直接执行任意招式。
   **结论：引擎原生 AI 不「聪明」，低难度也显得难打**——要真拉开难度需改这两处。
9. **Git Bash 里的 Windows 路径**：把 `D:/Go/bin` 直接拼进 PATH 后在 Git Bash 下
   找不到 go（`D:/Go/bin/go` 不是可执行路径）——脚本里用 `cygpath -u` 转成
   `/d/Go` 再拼（模板已内置）。
10. **难度值曾经失效（已修）**：命令行 quickvs 路径下 `loadStart` 收不到 `ai=` 参数
    → 回落到 config 的 `Options.Difficulty`（=5）。修法在
    `ikemen-fs/file/external/script/main.lua`（**CRLF 文件**，python 补丁要用 `\r\n` 匹配）。
11. **`ikemen-fs` 全量进 APK**（`android_h5/sync.mjs` 整目录复制），
    所以改 `ikemen-fs/file/external/script/*.lua` 同样要重编 APK 才在手机上生效。
