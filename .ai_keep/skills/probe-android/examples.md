# probe-android 案例：生存弹窗「手柄可见+可操作」真机验证（2026-12-05）

## 背景

用户实锤：生存模式继续弹窗（#survpick z76）盖住虚拟手柄（navmode z75），且弹窗按钮实体手柄/键盘全无效。修复三件套=层级抬 90 + 焦点网格栈 push/pop + WebView 可见性判定改 `getClientRects`。PC 侧验证走 probe-pc（4/4），本案例是真机侧终验。

## 断言设计（骨架=templates/phone-probe.mjs）

前置：熄屏防护 → force-stop 重启 APK → connectFresh（socket 自愈）→ 观测点 `window.__tfSurvPickStore.on=true` 模拟弹窗（不开真对局）。

| 断言 | 判据 | 结果 |
| --- | --- | --- |
| S1. 弹窗打开→手柄显示且在弹窗之上 | `elementFromPoint` 命中 pad 内元素 + `padZ(90) > modalZ(76)` | PASS |
| S2. 焦点=继续 + 摇杆右移焦点变化 | `.tfnav-focus` id 由 `survpick-continue` 变化 | PASS |
| S3. 手柄 A=取消 → 弹窗关闭+主界面焦点恢复 | modal 失 `on` + home 焦点存在 | PASS |

`== RESULT: 3 pass / 3 ==`（原探针 3 断言全绿），截图 `.cache/shots-modals/survpick-pad-open.png`（手柄浮在弹窗之上、继续按钮金框）。

## 关键手法

- 可见性/命中判定用 `elementFromPoint` + `getClientRects().length`，**不用 offsetParent**（WebView fixed 容器恒 null——PC 探针在同一断言上会假绿，真机才暴露）。
- 虚拟摇杆注入 = 中心点 + 偏移 40px 的 pointerdown/move/up 序列（`pushJoy('right')`）。
- 虚拟手柄 A 键 = pad 按钮的 pointerdown/up（bubbles:true）。
- 结束还原：force-stop + `screen_off_timeout 30000` + `stayon false` + forward 清理。

## 脚本

探针本体曾在 `.cache/phone-verify-modals.mjs`（已归档 `_trash_bin`；骨架=本技能 templates/phone-probe.mjs）。
