---
name: pc-up-collections
description: PC 端资产集上架与绑定故事：收口四件套+manifest 字节复核、index.json 幂等登记、直连后端写会话 tf_fight_bind（与前端 bindPackToSession / 手机 bind_story_session 同一契约）。当用户要求「把资产集上架到 PC 站点 / PC 绑定故事 / 校验资产集收口」时使用。
---

# pc-up-collections —— PC 端资产集上架 + 绑定故事

## 定位

PC 端（serve.cjs）**没有安装动作**：`/api/assetpacks` 每请求现扫
`workshops/toon-fighting-web/map_design/*`（读包内 pack.json）+ 合并
`assets/assetpacks/index.json` 登记簿。所以「更新到 PC 站点」= 包目录放对 +
元数据收口四件套（pack/story/roster/mapping）+ manifest 字节准确 + 登记簿；
「绑定故事」= 写后端插件数据 **tf_fight_bind**（前端 bindPackToSession、手机
bind_story_session 写的都是这一份，三端同契约）：

```json
{ "storyName": "通天传授-收徒系统", "sessionId": "gs_…", "manual": true, "worldId": 45, "packId": "tiantian-v1" }
```

`manual` 语义（2026-11-28 定死）：**用户亲手指定的绑定 = manual:true，跨故事保留**；
流程自动写的（故事匹配自愈/MCP）= manual:false，切故事时会被「包跟随故事」清掉重绑。

## 用法

```bash
T=".zcode/skills/pc-up-collections/templates/pc-pack.mjs"
node $T check   "workshops/toon-fighting-web/map_design/通天传授-收徒系统"   # 收口体检
node $T register "…/通天传授-收徒系统"                                       # 幂等登记 index.json
node $T bind    "…/通天传授-收徒系统"                                       # 写 tf_fight_bind（manual:true）
node $T bind    "…/通天传授-收徒系统" --auto                                # 流程自动语义
```

- `check`：四件套齐全、pack.json `stories` 声明（故事跟随依据）、manifest 逐字节复核
  （重算 vs 登记，≠0 报错退出）、index.json 已登记、（8100 在跑时）serve.cjs API 已列出。
  有问题 exitCode 1 并列 `problems`。
- `bind`：读包内 story.json 的 sessionId/worldId + pack.json 的 id → 登录 .env 账号 →
  `POST {backend}/plugin/data {op:'set', dataKey:'tf_fight_bind'}` → `op:'get'` 读回复核
  packId/sessionId 一致。手机端等价物见 [[h5-app-up-collections]]。
- `register`：幂等 upsert（id 或 dirName 命中即覆盖字段），notes 从 pack.json 摘。
  环境变量 `PC_PORT`（默认 8100）。

## 收口从哪来

新包的收口本体在 `char-assets-keyframes-generation` 技能的「⑤ 收口」步
（mk-tt-meta.cjs 同类脚本生成 mapping/roster/pack 三件套 + rebuild-pack-manifest.mjs
重建 manifest）。本技能只做**校验/登记/绑定**，不替代收口。

## 排查

| 症状 | 根因 → 处理 |
|---|---|
| check 报「缺 manifest.json」等 | 收口没做 → 先跑对应故事的收口脚本 + rebuild-pack-manifest.mjs |
| manifestByteErr > 0 | 改了包内文件没重建 manifest → `node .cache/scripts/rebuild-pack-manifest.mjs <包目录>`（资产集 manifest 按**真实字节数**登记） |
| bind 报「后端登录失败」 | .env 的 user_name/user_psw/game_app_service_url 失效 → 本地核对 .env（凭据只许在本地命令出现，不进文档/提交） |
| 绑定成功但游戏里「当前故事」还是旧包 | ① manual:false 被故事切换清掉（用户口径：自动写的必须让位）→ 用缺省 manual:true；② 手机端要另跑 h5-app-up-collections --bind（三端绑定是同一份数据的三个写入入口，互不同步） |
| API 未列出包 | serve.cjs 现扫磁盘理论上即时可见；检查 pack.json 是否 JSON 合法、stories 是否声明 |

## 红线

- `.env` 里的服务地址与凭据**禁止写进任何文档或提交**（本技能脚本在本地运行时读取）。
- `never modify review_*.md`；测试脚本一律放 `.cache/`。
