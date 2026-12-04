---
name: browser-skill-test
description: 用 browser-skill（bsk CLI）驱动 Toon-Fighting-web 真实页面走完整游戏流程（登录→切故事→设难度→生存→选人→过场→战斗→站桩），并处理 Agent Window 失焦导致的 1fps 卡死/遮罩关不掉、target policy 的 unchanged sync 不返回 observation 全文、虚拟手柄浮层遮挡选人屏按钮等实测坑。当用户要求「用 browser-skill 走一遍流程 / bsk 驱动页面 / 浏览器自动化测战斗流程」时使用。
---

# browser-skill-test（bsk 驱动 Toon-Fighting 全流程）

## Purpose

用 [browser-skill] 的 `bsk` CLI 驱动**用户真实浏览器里的真实页面**，走完
「登录 → 切故事 → 设难度 → 进模式 → 选人 → 过场 → 战斗 → 站桩」全链路，
并在过程中排掉这套组合特有的坑（Agent Window 失焦 → 页面 1fps → 遮罩关不掉 →
所有交互超时；手柄浮层盖住页脚按钮；unchanged sync 不给 observation 全文）。

**核心心法**：`bsk` 的 Agent Window 是**离屏窗口**，页面会因 `document.hidden`
被浏览器降到 1fps，所有 click/press/screenshot 随之失效。**每次操作前都要把
Agent Window 重新激活到前台**——这是整套流程能不能跑通的总开关。

## Input

必须提供：

1. **服务端口**：一个已启动的 `serve.cjs` 实例（例：`node serve.cjs 8200 --conn`；
   8100 是用户自己占的端口，不要动）
2. **目标流程**：要走的链路（例：登录→末日故事→困难简单→生存模式→选人→过场→战斗→站桩）
3. **浏览器实例**：多浏览器时必须用 `bsk browsers --json` 拿到的 `instance_id`
   显式 `--browser <id>` 绑定，**不得省略选择器或换用别的实例**

可选提供：

4. 故事名（默认取列表第一个）、难度档位（默认不改）、是否关虚拟手柄（默认关）
5. 目标角色 / 站桩时长

## Process

### Step 1 — 起服务（不开浏览器）

```bash
node serve.cjs <port> --conn          # 后端默认 http://localhost:60002
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:<port>/dist/index.html   # 期望 200
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:<port>/ikemen.wasm         # 期望 200
```

⚠️ 服务要**常驻**（`run_in_background` 或 `(node … &)` 分离启动），
Git Bash 会话结束会把它带走 → 页面 404 → 表现为「元素全 null」。

### Step 2 — 会话与实例绑定

```bash
bsk browsers --json                 # 拿 instance_id（不要凭猜）
bsk session start --browser <instance_id> --json     # 保留 session_id
bsk navigate "http://127.0.0.1:<port>/dist/index.html" --session <sid>
bsk cooperate sync --session <sid>                   # 拿 context_id
```

`control_policy` 默认 `target`（推荐）。`--policy strict` 只在明确要单步授权时用。

### Step 3 — 【总开关】Agent Window 前台激活

**每次 bsk 操作前都要做**。用 PowerShell 激活 bsk 的 Agent Window
（标题通常是 `TOON·FIGHTING - Google Chrome`）：

```bash
# 先列出所有可见窗口，找到 Agent Window 的 handle
powershell -NoProfile -Command "
Add-Type @'
using System; using System.Runtime.InteropServices;
public class W { [DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); }
'@
[W]::ShowWindow([IntPtr]<handle>, 9) | Out-Null
[W]::SetForegroundWindow([IntPtr]<handle>) | Out-Null"
```

⚠️ handle 每次会话不同，用上面的 EnumWindows 脚本重新取，不要写死。
激活后 `document.hidden` 变 false → 页面恢复 60fps → 交互恢复。

### Step 4 — 走流程（逐段）

| 段 | 入口 | 关键点 |
|---|---|---|
| 登录 | 首页 | `--conn` 模式登录态常已在（看「故事联动已连接 · admin」），**不要重复登录** |
| 切故事 | 「切换故事」→ 故事卡 | 选完会弹「角色实体绑定」面板 → 点「← 会话列表」返回 |
| 设难度 | 「设置」→「战斗开场」→「游戏难度」 | `bsk select @eN --value "1"`（选 value 不是 label） |
| 进模式 | 「生存」/「对战」 | 生存模式**难度不读设置**，走 `survival.json` 的 `ai` 段（`ai.start/step/max`） |
| 选人 | 选人屏 | **先关虚拟手柄**（`#uitog`），否则页脚按钮点不动（见 Step 5①） |
| 开打 | 「✔ 确定队员」→「开 始」 | 生存模式对手是系统随机，我方确定后直接 phase3 |
| 战斗 | — | 难度徽章在敌方血条上方，文本形如「简单(1)」 |

**推荐直接用模板的组合方法**（已实测跑通全链）：

```python
from bsk_flow import Flow
f = Flow(session='mojd', tab_id='2109959235', win_handle='526432')
f.snapshot()
f.close_pad()                    # 关手柄（幂等）
f.pick_and_fight('e:LinYu')      # 选人→确定→开 始
f.snapshot(); f.dump()
```

角色 key 用 `data-r` 值，**带 `e:` 前缀**（`e:LinYu` / `e:ChenAyiKFM`）。

### Step 5 — 三个必查的实测坑

**① 虚拟手柄浮层遮挡页脚按钮**
`#pad.selmode{z-index:60; bottom:92px}`（style.css）盖住 `#select .foot`
里的「✔ 确定队员」→ bsk 报 `The pointer target is covered or unavailable`。

**必须用 `#uitog` 关手柄**（不是选人屏顶栏那个「🎮 手柄」按钮——那个点了没用）：

```python
f.click('#uitog', '关手柄')
# 验证：get-html 里 id="pad" 的 class 不再含 'on'
```

⚠️ 关手柄后**页面会重排、ref 全部失效**，后续操作必须重新 sync 取新 ref。
症状对照：按钮在 observation 里**没有** `[disabled]` 却报 "not actionable" → 就是被盖住了。

**② 失焦遮罩关不掉（`#cover`）**
页面在后台 → `visibilitychange` 开遮罩 → 浏览器降到 1fps → 遮罩上的按钮
`no visible geometry`、click 全超时、screenshot 超时。
- 现象：sync 的 observation 里 `L1 mask cover=100%` + 「游戏已暂停」
- **解法**：Step 3 的前台激活（根治）；`bsk press Enter` 只能关掉已响应时的遮罩
- 产品侧已加兜底：`useWatchdog.js` 的 `pointerdown`/`keydown` 捕获会关遮罩

**③ `kind: "unchanged"` 的 sync 不返回 observation 全文**
页面没变化时 sync 只回 `context_id`/`observation_id`，**没有 `observation.text`**。
- 这是**正常行为**：ref 仍然有效，直接用上次的 `@eN` 操作即可
- 要重新拿文本：`bsk snapshot --session <sid>`（**每次拿全文用 snapshot，别用 sync**）
- 提取 ref 时不要假设 `observation` 键存在

**④ `bsk click` 报 ok ≠ 点到目标**
`click ok tab=… target=@e271 at=(368, 299)` 只说明 CDP 派发了事件。
**必须验证业务结果**（选人后看「我方 N 角色」是否出现、难度是否变等）。
误判会导致后续步骤全错（例如以为选好了、其实 P1 还是空位 → ok1 是 disabled →
报 "not actionable"，看起来像遮挡，其实是 disabled）。

**⑤ `bsk` 成功时 stdout 为空**
`click`/`select` 成功 → 无输出；失败 → 输出 `{"error": {...}}` JSON。
判定函数应按「输出里没有 error」判断，不要只查 `action.status == 'ok'`。

**⑥ `#uitog` 是 toggle，重点会把手柄打开**
手柄本来就关着时再点 `#uitog` → 打开 → 又盖住按钮 → 报 "covered"。
**做成幂等**：先 `get-html` 看 `id="pad"` 的 class 含不含 `on`，含才点。

**⑦ 再点已选角色会取消选择**
`pick()` 里 `if (arr[i] === key) { arr[i] = null; … }`。
所以「选人」步骤要先判重（看 observation 有没有「我方 1 …」），已选就别再点。

**⑧ 每步之后页面重排 → ref 全失效**
关手柄、选角色、确定队员之后，DOM 结构都变了，旧的 `@eN` 指向别的节点。
**每步之后重新 `bsk snapshot` 取新 ref**（不要依赖 sync 的 unchanged 缓存）。

### Step 6 — 战斗态采样

引擎信号（`TF_TL` / `TF_HIT` / `TF_HEAD`）走 wasm → `console.log`，
用 `bsk debug start` 起 capture + `bsk debug console` 读。
- `TF_HIT:v=<pn>,d=<伤害>` —— `pn` 是**掉血的角色号**（`v=1` = P1 掉血）
- `TF_TL:f=<帧号>,rs=<回合状态>` —— `rs=2` 是战斗中
- `TF_HEAD:...|1:<x>,<y>|2:<x>,<y>` —— 两角色坐标
- ⚠️ `bsk debug start/stop` 有内部状态残留问题（stop 报「找不到」而 start 报
  「有残留」），此时改用 `bsk debug status` 核对，必要时换 tab 重建 capture

### Step 7 — 收尾

```bash
bsk session stop <sid>
```

⚠️ 用户 tab（borrow 来的）会保留；不要用 stop/start 共享 daemon 来「清理」。

## Output

| 文件 | 说明 |
|---|---|
| `.cache/bsk_flow.py` | 流程驱动 helper（focus + sync + click 封装） |
| `.cache/bsk-obs.json` | 最近一次完整 observation 存档（unchanged 时回查用） |

产出**不是**报告，是**页面状态证据**（每个环节的 observation 文本 + 截图）。

## Reference Templates

- [templates/bsk-flow-template.py](templates/bsk-flow-template.py)：
  focus+sync+click 的 Python 驱动骨架，含 unchanged sync 的 ref 缓存处理
- [templates/win-activate-template.ps1](templates/win-activate-template.ps1)：
  枚举可见窗口 + 激活 Agent Window 的 PowerShell 脚本

## Examples

参见 [examples.md](examples.md)：2026-12-01 那次「登录→末日故事→困难简单→生存模式→
选人→过场→战斗→站桩」的完整实录，含每个坑的实际报错与解法。

## Notes

1. **适用**：Toon-Fighting-web（Vue 版 `/dist` 入口）。旧版根 `index.html` 入口不适用。
2. **`--conn` 与登录**：后端默认 `localhost:60002`；登录态通常已在页面里，
   看到「故事联动已连接 · admin」就别再点登录。
3. **难度语义**：设置里的难度 ≠ 生存模式实际难度。生存走 `survival.json`
   的 `ai: {start, step, max}`，第 N 关 = `start + step*(N-1)`。
4. **`bsk select` 用 value**：`--value "1"` 不是 `"简单(1)"`。
5. **产品缺陷线索**：本技能跑通即意味着 ①手柄遮挡 ②失焦遮罩 已被绕开；
   这两条是真实 bug，应在产品侧修复而不是靠技能规避。
6. **不要**用 `bsk tab borrow` 去动用户正在用的标签页，除非用户明确要求。
