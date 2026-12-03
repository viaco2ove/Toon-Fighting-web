# 指派设备 + 建映射 · 操作卡

## 概念先对齐

```
槽位 Slot  ── 需要一个输入源 ──> 才运行
          ── 还需要至少一条映射 ──> 才对按键有反应
```

两件缺一，屏幕上的表现都是"冷却 / 未映射设备"，但成因不同。

## A. 设备页指派

### A1. 找到可用输入源

| 设备条目 | DevicePath | 备注 |
| --- | --- | --- |
| All Keyboards (Merged) | `aggregate://keyboards` | **首选**，一个条目覆盖所有键盘 |
| 单个键盘 | HID 路径 | 有多个键盘时才需要用 |
| 鼠标 | HID 路径 | 摇杆类映射常用 |
| Consumer Control | HID 路径 | 媒体键，一般不用 |

### A2. 选一种指派方式

**方式一：芯片开关（推荐先试）**

1. 设备页，找到目标设备行
2. 行内有"使用方 1 / 2 / 3"芯片，`AutomationId = Devices_UsedBy_1`（`_2`、`_3` 对应 2、3 号槽位）
3. 点它 → 期望芯片高亮并固定
4. 立刻读 XML 验证

**方式二：拖拽**

1. 按住设备行标题
2. 拖到左侧栏对应槽位卡片上方，出现高亮框后松开
3. 鼠标事件序列：
   - `SetCursorPos(x1,y1)` → `mouse_event(0x0002)` 按下
   - 25 步线性插值到 `(x2,y2)`，每步 `mouse_event(0x0001)` + `Start-Sleep -Milliseconds 45`
   - `SetCursorPos(x2,y2)` → `mouse_event(0x0004)` 松开

> 坐标 = 窗口 rect 左上角 + 控件相对坐标。脚本开头必须 `SetProcessDPIAware()`。

### A3. 落盘验证（必做）

```powershell
$f = "C:\Users\$env:USERNAME\Apps\PadForge\PadForge.xml"
$t0 = (Get-Item $f).LastWriteTime
# … 点击/拖拽 …
Start-Sleep -Seconds 2
$x = [xml](Get-Content $f -Raw)
"mtime 变化: $((Get-Item $f).LastWriteTime -ne $t0)"
"DeviceSlotConfigs: [" + $x.PadForgeSettings.AppSettings.SelectSingleNode('DeviceSlotConfigs').InnerText + "]"
```

- 方括号内非空 → 成功，进 B
- 仍为空 → 指派未落盘。停下，回到 SKILL.md Notes 排查，不要在空指派上继续做映射

## B. 建映射

1. 进槽位页 `Nav_PadN`
2. `MappingsTab` → `TabController`
3. 在手柄示意图上点 **A 键**（`PictureHint` 层），进入"等待输入"状态
4. 按一下键盘键（`Space` 最安全，不与系统快捷键冲突）
5. 界面回到列表，A 键旁出现键帽
6. 重复：左摇杆上/下/左/右 → `W`/`S`/`A`/`D`
7. 切到 `Section_Sticks` 检查死区（默认 0.15 左右即可）

**只建 4~5 条就够验证链路**，别一上来铺满。

## C. 三级验收

```powershell
# 1) 配置层
$f = "C:\Users\$env:USERNAME\Apps\PadForge\PadForge.xml"
$dsc  = ([xml](Get-Content $f -Raw)).PadForgeSettings.AppSettings.SelectSingleNode('DeviceSlotConfigs').InnerText
$en   = ([xml](Get-Content $f -Raw)).PadForgeSettings.AppSettings.SelectSingleNode('SlotEnabled').InnerText
"DeviceSlotConfigs=[$dsc]  SlotEnabled=[$en]"
Get-Content "$env:USERPROFILE\Apps\PadForge\diagnostics.log" -Tail 3   # poll hz 应 > 0

# 2) 系统层
Get-PnpDevice -PresentOnly | Where-Object FriendlyName -match 'Xbox|DualSense|Switch Pro' | Select Status,Class,FriendlyName
Start-Process joy.cpl        # 手动按已映射的键，看数值是否动

# 3) 页面层
# 打开 pad-test.html → 先在页面上点一下 → 再按键 → 看 getGamepads() 是否有值
```

## D. 失败对照表

| 现象 | 判断 | 处理 |
| --- | --- | --- |
| `DeviceSlotConfigs` 空 | 指派没落盘 | 换另一种指派方式；确认脚本是提权运行的 |
| 槽位"运行中"但 `joy.cpl` 无反应 | 没有映射 | 回 B 建映射 |
| `joy.cpl` 有数值但页面拿不到 | 浏览器手势策略 | 先在页面上点一下再按键 |
| 页面完全看不到设备 | 系统里没有设备 | 回 `pad-forge-install` 查驱动 |
| `poll hz=0 idle=1` 长期不变 | 引擎没有任何在线指派设备 | 指派失败，回 A3 |
| 键盘条目点了没反应 | 槽位类型不是 Xbox 系 | 键鼠只支持 Xbox 及变体 |