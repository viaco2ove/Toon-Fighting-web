# build-engine-wasm 示例

## 案例一：装 Go + 编译 wasm（2026-11-30 实录）

**触发**：用户反馈「简单级别(1) 也很难，难度值是真实起效果的吗？」→ 排查发现
难度链路与引擎 AI 语义都需要动引擎源码 → 用户说「先帮我下载 go」。

### Input

- 引擎仓：`../Toon-WebMUGEN-2.0/ikemen-go-web`
- 目标：装 Go 工具链（Windows），编译 web wasm 引擎

### 关键决策点

**① 版本选 1.23.4，不是最新版**

go.mod 要求 `go 1.20`，但构建命令带 `GOEXPERIMENT=arenas`：
Go 1.24 起 arenas 实验默认开启、**Go 1.25 已移除该实验** → 新版 Go 配旧构建脚本会报未知实验。
1.23.x 是「arenas 可用 + 生态稳定」的交集。

**② 下载源用 golang.google.cn**

go.dev 直连 `curl` 报 `Recv failure: Connection was reset`，node fetch 也 `fetch failed`。
国内镜像实测：

| 源 | 结果 |
|---|---|
| `https://golang.google.cn/dl/?mode=json` | ✓ JSON，最新 1.27.4 |
| `https://golang.google.cn/dl/go1.23.4.windows-amd64.zip` | ✓ 200，79,384,718 字节 |
| `https://mirrors.aliyun.com/golang/?mode=json` | ✗ 返回 HTML（是目录页不是 API） |

**③ sha256 必须校验**

`mode=json&include=all` 能拿到历史版本的官方哈希，和本地算的一致：
`16c59ac9196b63afb872ce9b47f945b9821a3e1542ec125f16f6085a1c0f3c39` ✓

**④ GOPATH 复用既有缓存**

机器上有 `D:\go-workspace\pkg\mod`（旧 GOMODCACHE），里面 `go-gl/gl@v0.0.0-20231021071112-07e5d0ea2e71`
与 go.mod 要求完全一致 → 设 `GOPATH=D:\go-workspace` 后绝大多数依赖**离线命中**。

**⑤ 只差一个依赖时放开 GOPROXY**

`GOPROXY=off` 编译报：
```
go: downloading github.com/ebitengine/oto/v3 v3.2.0
src\audio_js.go:10:2: module lookup disabled by GOPROXY=off
```
说明缓存缺这一个 → 换 `GOPROXY=https://goproxy.cn,direct` 重跑，22.7s 编译成功。

### Output

- `D:\Go\`（go1.23.4）+ 用户环境变量 PATH/GOPATH
- `<引擎仓>/bin/ikemen-v2.wasm`（24,579,579 字节）+ `.build.txt` 戳记

### 意外发现

新编的 wasm 与线上 `ikemen.wasm` **不是同一份**：

| | 大小 | sha256 |
|---|---|---|
| 线上（11-14） | 25,250,696 | `04d95d26…` |
| 新编（当前源码） | 24,579,579 | `dfe38b0d…` |

→ 源码树在这期间有更新。**替换线上 wasm 前要考虑这个行为差异**（新版引擎可能有未验证的变更）。

## 案例二：排查「难度值没生效」（同会话的上游任务）

这条链路是本次编译 wasm 的动因，也是「改引擎前必须先搞清的事实」。记录如下：

### 难度传递断了（已修，非引擎源码问题）

`main.f_commandLine` → `loadStart` 时，`start.f_buildLoadStartParams()` 的 `t` 是**空表**
→ `addParam("ai", t.ai)` 因 `v == nil` 直接跳过 → loadStart 收不到 `ai=`
→ `start.f_difficulty()` 回落到 config 的 `Options.Difficulty`（`user-config.ini` 里 **= 5**）
→ **用户选的 1/3/6/8 全被覆盖成固定 5**。

修法（`ikemen-fs/file/external/script/main.lua`，**CRLF 文件**）：

```lua
local t_cmdAi = nil
for _, v in ipairs(t) do
    if v.ai and v.ai > 0 then t_cmdAi = v.ai; break end
end
if t_cmdAi then table.insert(t_params, 'ai=' .. tostring(t_cmdAi)) end
```

探针实测：`cmdAi=1` / `cmdAi=8` 正确进入 loadStart 参数。

### 引擎 AI 难度的真实语义（读源码得出）

`src/input.go:1948`：
```go
chance, time = int32((-11.25*level+165)*7), 30
```
| level | 每按一次键的间隔 |
|---|---|
| 1 | 1076 帧（≈18s） |
| 5 | 761 帧（≈12.7s） |
| 8 | 525 帧（≈8.8s） |

→ **只有 2 倍差距**；而且**方向键抖动与难度无关**（`chance, time = 15, 60` 固定，
每 15 帧换随机方向）。

`src/char.go:13391` 的「作弊出招」：
```go
if sys.roundState() == 2 && RandF32(0, sys.aiLevel[i]/2+32) > 32 {
    cheat = Rand(0, int32(len(root.cmd[...].Commands))-1)
}
```
→ level1 概率 32.5/32.5 = **50%**，level8 = 36/32 = **87.5%**。

**结论：引擎原生 AI 不「聪明」，只是随机乱按 + 高概率作弊出招**
→ 这就是「简单(1) 也很难」的真正原因，与难度传递 bug 叠加。

### 要真正拉开难度需要改引擎的两处

| 位置 | 现状 | 想要的 |
|---|---|---|
| `src/input.go` 方向抖动 | `chance,time = 15,60` 固定 | 随 level 递减（低难度少动方向） |
| `src/input.go` 按键频率 | level1→1076 | 指数拉开（level1 数千帧、level8 数百帧） |
| `src/char.go:13391` 作弊概率 | level1 仍有 50% | 低难度趋近 0（level1 约 5%） |

改完 → `bash .cache/scripts/build-engine-wasm.sh --deploy` → 重编 APK → 实机验证。
