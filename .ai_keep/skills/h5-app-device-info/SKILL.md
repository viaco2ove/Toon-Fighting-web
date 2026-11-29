---
name: h5-app-device-info
description: 获取连接中手机的 Toon-Fighting 相关信息：USB/WiFi 设备清单与选择（数据线优先）、型号/安卓版本、手机 wlan IP（WiFi 直连 PHONE_HOST 候选）、app 安装与前后台状态、MCP 端口（run-as 读 prefs）与服务可达性 + get_config 全量。当用户要求「看手机设备信息 / 手机 IP / MCP 端口 / app 状态」时使用。
---

# h5-app-device-info —— 手机设备信息采集

## 用法

```bash
node .zcode/skills/h5-app-device-info/templates/device-info.mjs          # 人类可读
node .zcode/skills/h5-app-device-info/templates/device-info.mjs --json   # 纯 JSON（程序消费）
ADB_SERIAL=<serial> node …                                               # 指定设备
PHONE_HOST 不可用时先看本技能，再决定 h5-app-up-collections / h5-app-debug 用哪条通道
```

## 采集内容

| 段 | 字段 | 来源 |
|---|---|---|
| 设备清单 | serial / state / transport(usb/wifi) / ← 已选 | `adb devices -l` |
| 设备参数 | 品牌/型号/Android 版本/SDK/ABI | `adb shell getprop` |
| 手机 IP | wlan0/wlan/ap/eth 的 IPv4（兜底 `ip route` 的 src） | `adb shell ip -4 addr show` |
| App | installed / versionName / versionCode / **debuggable** / 进程 pid / 前后台 | `pm path`、`dumpsys package`、`pidof`、`dumpsys activity activities` |
| MCP | 端口候选、/health、ping、**get_config 全量**（enabled/port/backendUrl/user/loggedIn/boundPackId/boundSessionId） | adb forward + HTTP |

## 选择规则（数据线优先）

1. `ADB_SERIAL` 显式指定 → 只认它；
2. 否则选第一个 **transport=usb 且 state=device** 的设备；
3. 没有有线设备才退回网络 adb（`<ip>:5555` 形态的 serial），并在 `chooseReason` 说明；
4. 全都没有 → 报「无 device 状态的设备」（检查数据线/授权弹窗/`adb kill-server` 后重试）。

## MCP 端口探测链（按序）

1. 环境变量 `MCP_PORT`；
2. **debug 包 `run-as` 直读 `shared_prefs/toon_mcp.xml`**（enabled/port 是设置面板真正生效值——
   输入框显示值≠生效值的教训见 [[android-mcp-service]]）；
3. 默认 7073。

对每个候选：`adb forward tcp:<p> tcp:<p>` → `GET /health` → `POST /mcp` ping →
`tools/call get_config`。任一成功即定端口；全部失败自动 1.5s 后重试一轮（app 冷启动
MCP 服务可能还没起来）。

## 与其它技能的衔接

- 拿到 `phoneIps` + MCP 端口后，同一 WiFi 下可免数据线直连：
  `PHONE_HOST=<ip> MCP_PORT=<p> node h5-app-up-collections/templates/push-pack.mjs …`
- `config.boundPackId/boundSessionId` 与 `get_config` 的语义见
  [[h5-app-up-collections]]（绑定查询）；devtools 调试通道见 [[h5-app-debug]]
  （`adb shell "cat /proc/net/unix" | grep devtools` 取最新 socket 再 forward——
  **每次 app 重启都变**）。

## 坑（都实踩过）

- Windows `adb.exe` 输出 **CRLF**：一切按行解析前先 `replace(/\r/g,'')`，否则 `\tdevice$`
  这类行尾正则永远匹配不上（「明明有设备却说没有」）。
- `local.properties` 的 `sdk.dir` 是 **Java properties 转义**（`C\:\\Users\\…`），
  要 `replace(/\\(.)/g,'$1')` 反转义；解析出的 adb 不存在时回落 PATH。
- `run-as` 读 prefs 仅 debuggable 包可用（release 会报错 → 脚本标记 `from: '读不到'` 并回默认端口探测）。
- `dumpsys activity activities` 的 mResumedActivity 判断前台只对**当前 resumed** 的窗口有效；
  分屏/画中画可能误报。
