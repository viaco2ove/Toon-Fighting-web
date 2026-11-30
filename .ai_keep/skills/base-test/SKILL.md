---
name: base-test
description: Toon-Fighting-web 的三条基础链路回归测试（CDP 探针）：①登录→生存→选人→过场→战斗→输掉→继续挑战/重新选人/放弃 ②登录→生存→选人→过场→战斗→赢局→下一局/选人 ③登录→选择故事→回主界面→角色绑定→进入角色绑定界面。每一步截图分析。当用户要求「跑基础测试 / 回归三条链路 / 自检游戏流程 / base-test」时使用。
---

# base-test

## Purpose

对 Toon-Fighting-web（Vue 版，/dist/ 入口）做**端到端基础链路回归**：用单个 CDP Edge 实例驱动真实页面，把三条用户指定的游戏流程各走一遍，每一步截图并分析是否异常。输赢局用 `window.__tfInjectResult(w)` 调试钩子注入结算（引擎真打一局要数分钟，注入只验 UI 链路）。
使用 [browser-skill]技能 逐个步骤进行测试处理遇到问题要及时处理。
并不是能进入界面就算能用 而是这个步骤上的全部功能都可用才是能用。
例如
- 角色头像没出来，资产头像也没出来，说明这个步骤功能不可用。
- 过场是否正常，是否可用返回上级界面
- 加载中效果是否正常
- 界面业务是否符合预期
## Input

必须提供：

1. **测试服务地址**：一个已启动的 serve.cjs 实例（默认探针打 `http://127.0.0.1:8105`；没有就先 `node serve.cjs 8105 --conn`，8100 是用户自己占的端口不要动）
2. **CDP 端口**：探针参数 `[cdpPort]`（默认各自不同：9515 输掉链 / 9517 赢局链 / 9518 绑定链）

可选提供：

3. `--conn` 联动后端在线时，登录/会话/绑定链路走真后端；离线时链路①③的登录段会红（属预期，报告里注明即可）
4. 登录凭据：探针从仓库根 `.env` 读 `user_name`/`user_psw`，**不写进脚本、不外泄**

## Process

### Step 1 — 环境预检（不开浏览器）

- `curl http://127.0.0.1:8105/dist/index.html` 返回 200（否则起 serve.cjs）
- `curl http://127.0.0.1:8105/api/conn/status` 确认后端是否在线（决定链路③能不能走完整）
- **Edge 卫生红线**：一次只开一个实例、固定 profileDir+cdpPort、结束必须 killEdge、不批量起窗口

### Step 2 — 链路①：输掉链（probe-vue-fullchain.mjs，18 断言）

```
node .cache/scripts/probe-vue-fullchain.mjs 9515
```

流程：主界面 → 设置→账号→登录（空表单拦截 + .env 凭据真实登录）→ 生存入口（有进度弹窗点重新开始）→ 选人（点第一张卡 → ok1 → btn-fight）→ 引擎起帧 → `__tfInjectResult(2)` 输掉 → 三选项面板（继续挑战/重新选人/放弃 + 进度落盘）→ 三个按钮逐个点、断言跳转 URL。

### Step 3 — 链路②：赢局链（probe-vue-winchain.mjs，14 断言）

```
node .cache/scripts/probe-vue-winchain.mjs 9517
```

流程：主界面 → 生存 → 选人 → 引擎起帧 → `__tfInjectResult(1)` 赢局 → 胜利面板（「生存挑战成功」+ 下一局/选人按钮 + ready.stage2 过场）→ 下一局 → 断言 `stage=2&auto=1` 续关 URL → 第 2 关再赢（文案「第 2 关通过」）→ 选人 → 回生存选人屏。

### Step 4 — 链路③：绑定链（probe-vue-bindchain.mjs，12 断言）

```
node .cache/scripts/probe-vue-bindchain.mjs 9518
```

流程：主界面 → 「切换故事」→ 会话列表（11 个会话）→ 点会话 → 角色实体绑定视图（.brow 行渲染）→ 返回主界面（故事卡显示已选故事）→ 「角色的实体绑定」卡片 → 直接进绑定视图 → sr-back 回会话列表。

### Step 5 — 截图分析（README 要求：每一步都要截图分析）

三个探针各自在关键节点 `s.shot()`，产物在 `.cache/shots/`：

- `vue-full-chain.png` / `vue-win-chain.png` / `vue-bind-chain.png`
- 每张截图用 Read 工具看一眼：面板是否居中、按钮是否齐全、文案是否正确（**不看图只看断言=没做完**）

### Step 6 — 自查

- [ ] 三个探针全 PASS（断言数 18/14/12）
- [ ] 每张截图人工分析过（面板布局/按钮/文案）
- [ ] 全链无 `[exception]`（探针 ⑦ 段断言）
- [ ] killEdge 收尾完成（检查 msedge 进程不残留）

## Output

默认产出：

| 文件 | 说明 |
| --- | --- |
| `.cache/scripts/probe-vue-fullchain.mjs` | 链路①输掉链探针（含登录段） |
| `.cache/scripts/probe-vue-winchain.mjs` | 链路②赢局链探针 |
| `.cache/scripts/probe-vue-bindchain.mjs` | 链路③绑定链探针 |
| `.cache/shots/vue-*.png` | 各链路截图（人工分析用） |

## Notes

- **注入结算的时序**：`__tfInjectResult` 必须等 `window.__tfFightReady=true` 之后调；面板断言在注入后 1.5s 读 DOM（survEnd store 是响应式的，Vue 渲染有 一帧延迟）。
- **起帧等待窗口**：首次开打引擎要拉 sff/snd，PC 冷启 40~80s，探针等待窗口给 120s；续关 reload 后有 HTTP 缓存会快很多。
- **survpick 弹窗分流**：有生存进度时入口先弹「继续/重新开始」，探针两条路都处理（点重新开始=stage1 与无进度路径行为一致）。
- **勿写死角色名**：选人卡用 `#kgrid button.k:not(.void)` 取第一张，断言不依赖具体角色（资产集切换后兜底池会变）。
- **探针模板字符串坑**：`\d \s \\.` 会被探针侧吃掉——正则改用 `split`/`indexOf`。
- **凭据红线**：登录凭据只在探针运行时从 `.env` 读，绝不写进脚本、日志、截图。
- **旧版本对照**：输掉三选项与赢局两选项是 2026-11-30 新功能（旧版输掉=6s 自动回主界面、赢了=3s 自动续关）；若探针红在这些断言，先确认 survEnd store / BattleHud #survend 面板还在。
