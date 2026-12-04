# Examples

## 例 1：登录→末日故事→简单→生存→选人→过场→战斗→站桩（2026-12-01 实录）

### Input

```
服务：node serve.cjs 8200 --conn
流程：登录 → 末日故事 → 困难简单 → 生存模式 → 选人 → 过场 → 战斗 → 站桩
浏览器：bsk browsers → instance_id=c31385fe（chrome 158，扩展 0.5.0）
```

### Output（页面状态证据）

```
故事列表：末世选择，从解析神明开始成神 ● 当前（13 名角色已绑定，packId=moshi-v1）
设置→战斗开场→游戏难度：combobox = "1"（简单(1)）
选人屏：我方 1 林羽（实体 LinYu）· 对手 系统随机 · 2 人编队
战斗 HUD：P1 · LinYu（LinYu） / P2 · LaoLeiKFM（LaoLeiKFM） / 难度 简单(1)
技能条：解析扫击 y / 解析突刺 x / 战术突进 f f / 战术撤离 b b / 🔁换组 1/2
```

### 关键设计点 / 踩坑实录

**① Agent Window 失焦 → 页面 1fps → 全链路超时（最大的坑）**

现象：`bsk screenshot` 报 `viewport screenshot timed out`；
`bsk click` 报 `target element has no visible geometry`；
sync 的 observation 里 `L1 mask cover=100%` + 「游戏已暂停 · 页面已切到后台」。

根因：`useWatchdog.js` 的 `visibilitychange` 监听在 `document.hidden` 时开
`#cover` 遮罩，而 bsk 的 Agent Window 是**离屏窗口** → 永远 hidden →
浏览器把帧循环压到 1fps → 页面连 click 都发不进去。

解法（本次实测有效）：
```powershell
# EnumWindows 找到标题含「TOON·FIGHTING」的 Chrome 窗口
[EW]::ShowWindow($h, 9); [EW]::SetForegroundWindow($h)
```
激活后 `document.hidden=false` → 遮罩自动消失 → 页面恢复 60fps。

**② 虚拟手柄浮层遮挡「确定队员」按钮**

现象：`bsk click @e121` 报
`The pointer target is covered or unavailable`（不是 disabled、不是不可见）。

根因（style.css）：`#pad.selmode{z-index:60; bottom:92px}` —— 虚拟手柄浮在
选人屏页脚（`#select .foot`，bottom:14px height:66px）**上方**，把
「✔ 确定队员」整块盖住。CSS 注释里写着「z-index 40 的 #select 挡住了
战斗用的 z-index 35」，于是手柄抬到 60 —— 结果挡住了自己人。

**关键：关手柄要用 `#uitog`，不是选人屏顶栏那个「🎮 手柄」按钮。**
实测点顶栏那个按钮无效（`#pad` 的 class 不变）；点 `#uitog` 后
`id="pad"` 的 class 从 `selmode on` 变成 `selmode`，「✔ 确定队员」立刻可点。

⚠️ `#uitog` 是 **toggle**：手柄本来就关着时再点会**打开**，又盖住按钮。
所以必须幂等（先 `get-html` 看 class 是否含 `on`，含才点）。

（这是产品缺陷，应在 CSS 侧修，不是绕过。）

**③ `kind: "unchanged"` 的 sync 不返回 observation 全文**

现象：
```json
{"kind":"unchanged","context_id":"8f9c5bc3...","observation_id":"8aeb..."}
```
没有 `observation` 键 → 解析脚本 `d['observation']['text']` 直接 KeyError。

结论：**这是正常行为，不是 bug**。页面没变化时 bsk 省流量，只回 id。
此时 **ref 仍然有效**，直接用上次的 `@eN` 操作即可（实测点击成功）。
**要重新拿全文，用 `bsk snapshot`（不是 sync）** —— snapshot 每次都返回完整 VOM。

**④ `bsk click` 报 ok ≠ 点到目标**

`click ok tab=… target=@e271 at=(368, 299)` 只说明 CDP 派发了事件。
实测踩到：点了「林羽」后 P1 仍是空位 → 接着点 ok1 报 "not actionable"，
看起来像遮挡，实际是 **disabled**（`filled(1)` 为假）。

症状对照表：

| 现象 | 真因 |
|---|---|
| observation 里带 `[disabled]` | 按钮 disabled（前置条件没满足） |
| 没有 `[disabled]` 但报 "not actionable / covered" | 被别的元素盖住（手柄） |
| 没有 `[disabled]` 且报 "no visible geometry" | 元素在 fixed+backdrop-filter 里 / 页面 1fps |

**⑤ bsk 成功时 stdout 为空**

`click` 成功 → 无输出；失败 → `{"error": {...}}` JSON。
第一版模板按 `action.status == 'ok'` 判断，导致**成功的点击被标成失败**。

**⑥ 每步之后页面重排 → ref 失效**

关手柄、选角色、确定队员之后 DOM 都变了，旧的 `@eN` 指向别的节点。
**每步之后重新 snapshot 取新 ref**。用 `data-r` 属性选角色可以绕过
（`button.k[data-r="e:LinYu"]`，注意 **`e:` 前缀**）。

**⑦ 再点已选角色会取消选择**

`pick()` 里 `if (arr[i] === key) { arr[i] = null; … }` → 点第二次 = 取消。
「选人」步骤要先判重（看 observation 有没有「我方 1 …」）。

**④ 新 tab 是绕过僵局的捷径**

原 tab 卡在「遮罩关不掉 + click 全超时」后，`bsk tab create` 开新 tab、
`bsk navigate` 进去 —— **新 tab 加载后遮罩没出现**（没有历史的后台状态），
流程得以继续。（旧 tab 的死循环状态不会被继承。）

**⑤ 生存模式的难度不读设置**

`webapp/src/composables/survival.js:61 survAiNow()`：
```js
const start = Number(aiCfg.start ?? 1), step = Number(aiCfg.step ?? 1), max = Number(aiCfg.max ?? 8);
return clampAi(start + step * (sc.stage - 1), max);
```
末日故事 `survival.json` 的 `ai: {start:1, step:1, max:8}` → 第 1 关 ai=1。
所以设置里的「简单(1)」与生存第 1 关刚好一致，但**两者是不同来源**，
调到 4 也只影响「对战/练习」，生存仍按 `ai.start + step*(N-1)` 走。

**⑥ 难度徽章位置确认**

敌方血条上方，文本形如「简单(1)」（`#aibad`）。

### 最终验证（模板跑通全链）

```
手柄已是关闭状态，跳过
  v 选角色
    选人生效? True
  v 确定队员
  v 开 始
pick_and_fight: True
--- 战斗态 ---
  StaticText "P1 · LinYu（LinYu）"
  StaticText "P2 · XiaoLingdangKFM（XiaoLingdangKFM）"
  StaticText "难度"
  StaticText "简单(1)"
```

### 本次遗留的产品缺陷（已改代码，未部署手机）

| 缺陷 | 位置 | 改法 |
|---|---|---|
| 失焦遮罩永久挡页 | `webapp/src/composables/useWatchdog.js` | 加 `pointerdown`/`keydown` 捕获兜底关遮罩 |
| 手柄浮层遮挡页脚按钮 | `webapp/src/style.css` `#pad.selmode` | 未修（待定方案） |

⚠️ 这两条是**真实 bug**，技能只是绕开。技能跑通 = 这两个缺陷被规避，
不代表产品没问题。

### 附带发现

- **Agent Window 标题会变**：「TOON·FIGHTING - Google Chrome」/「Ikemen GO - Google Chrome」
  /「新标签页」——所以激活脚本不能写死标题，且必须用 **EnumWindows**（同一 Chrome
  进程的第二个顶层窗口不在 `Get-Process | MainWindowHandle` 里）。
- **`bsk window resize` 不支持 `--tab-id`**（参数位置限制），且 resize 后
  视口仍可能不变（浏览器约束）。
