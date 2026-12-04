# probe-pc 案例：技能条跟随手柄显隐（2026-12-05）

## 背景

用户实锤：战斗中点悬浮球隐藏虚拟手柄后，技能条（泛技能按键）没跟着藏。修复=`applyPad()` 给 `#skills` 显隐加 `padShow` 闸 + `renderSkills()` 渲染后重同步。修复方（webapp）与探针分离，探针不改代码、只取证据。

## 断言设计

入口 `?auto=1&mode=practice&ai=0`（练习直启、双方人控、无结算跳转干扰），headless 里引擎真启动：

| 断言 | 判据 | 结果 |
| --- | --- | --- |
| T1. 战斗中技能条显示 | `#skills.on` + `button[data-sname]`>0 + `#pad.on` | PASS（4 个技能按钮=Lin 招式装载成功） |
| T2. 隐藏手柄→技能条一起隐藏 | 点 `#uitog` 后两者失 `on` + `localStorage toonfight:padshow-v1==='0'` | PASS |
| T3. 隐藏不删按钮（键盘功能仍在） | DOM 按钮>0 且 `__tfSkillKeyState().buttons`>0 | PASS |
| T4. 再点悬浮球→一起恢复 | 两者复 `on` + `store==='1'` | PASS |

`== RESULT: 4 pass / 0 fail ==`，截图 `.cache/shots-skillhide/t1|t2|t4.png`（t2 可见战斗画面右侧技能条与手柄全消失、facebar/菜单/悬浮球保留）。

## 写探针时踩的两个新坑（已写进 SKILL.md）

1. Node 内建 WebSocket 连 Chrome 报「open 永远超时」→ 根因①：Chrome 111+ 需要 `--remote-allow-origins=*`（undici 必发 Origin，旧 ws 库不发所以老脚本没踩过）。
2. 加了①仍失败、反复打印 connecting → 根因②：内建 WebSocket 是 undici EventTarget **没有 `.on()`**，`ws.on('open')` 抛 TypeError 被重试 catch 吞掉；改 `addEventListener` 即通。

定位手法：单独写 15 行最小诊断（连 about:blank，挂 `onopen=` 赋值打印事件）与探针对拍——诊断通、探针不通，diff 出 `.on` vs `addEventListener`。**对拍最小复现**是查这类「灵异失败」的最快路径。

## 脚本

探针本体曾在 `.cache/pc-headless-skillhide.mjs`（骨架=本技能 templates/pc-headless-probe.mjs）。
