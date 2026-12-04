# examples：末世包九关故事线（2026-11-29 实战）

## Input

- 用户要求：「生成（生存）模式，选 3 人时也要 1 次一人上场；survival.json 设置敌人有些局 1 人、
  有些局 3 人（依次上场）；要有一定故事线，每场不同开场白（多个可能），结束语（胜利/失败）（多个可能）」
- 资产集：`workshops/toon-fighting-web/map_design/末世选择，从解析神明开始成神/`（pack id=moshi-v1）
- 底账：roster.json 13 角色（林羽=player 主角，苏晚晴/林悦=同伴）；mapping.charPool 19 个可用，
  charPoolExcluded 排除 MasterRyu/98-kim；旧 survival.json 有 mini/mid/final Boss（老雷/甄选使/神选者）与 defaultNarration。

## 设计决策

- **rounds: 9**（原 infinite）——有故事线就要有终点：打满 9 关触发「已通关全部 9 关」结算。
- **阵营划分**：林羽/苏晚晴/林悦不做敌人；敌人从猎手与甄选阵营选（Leona/K'/小铃铛/白术/裁定者/神选者/
  赵大川/江浩/陈阿姨/亲卫 Hinako——Hinako 是无故事归属的摔跤彩蛋，可当无名亲卫）。
- **编队节奏混排**：1 单人教学（Leona）→ 2 双人（K'+小铃铛）→ 3 小Boss 老雷 → 4 单人设伏（白术）→
  5 三人围攻（赵大川+江浩+陈阿姨，「名单收买昔日邻居」的剧情钩子）→ 6 中Boss 甄选使 →
  7 双人终审（裁定者+K'）→ 8 三人亲卫（Hinako+Leona+小铃铛，神幕编号亲卫）→ 9 最终Boss 神选者。
- **台词**：每关 intro/win/lose 各 2~3 候选数组；引用世界观词（光幕/名单/红叉/终审/神幕/零一七号）与
  Boss 口头禅；胜败语气分明（胜=推进剧情，败=留活口/嘲讽）。Boss 关同样多候选。

## Output

- `survival.json` 重写（UTF-8，写后 `\uFFFD` + JSON.parse 校验通过）
- 回归探针 `.cache/scripts/probe-surv-team.mjs`（即 templates 的实参数版）

## 验证（10/10）

| 断言 | 结果 |
|---|---|
| 3 人开打 turns（tmode1/2=2）+ p1/p3/p5 三人 | PASS |
| stage1 敌方单人 Leona（无 p4/p6） | PASS |
| 开场白实显「第 1 关 · 街口…」（stage1 候选数组随机） | PASS |
| stage5 敌方三人编队（赵大川/江浩/陈阿姨） | PASS |
| auto 续关整队恢复（p1a/p1b）+ stage2 敌编队（K'/小铃铛） | PASS |
| 引擎起帧（3 次 real boot） | PASS |

## 顺手修掉的存量 bug 与两个竞态（本案例的真正难点）

1. **续关链丢人**（存量）：win URL 写 `p1/p1b/p1c`，auto 直启只读 `p1` → 选 3 人打通一关后
   第 2/3 人静默丢失。修：写 `p1/p1a/p1b` + auto 块整队恢复，敌编队 `survEnemies` 组队，
   ai 缺省 `survAiNow()`。
2. **preloadSurvival 布尔闩竞态**：loadPacks 里未 await 的首次调用先占 `survCfgLoaded` 闩，
   auto 块 `await preloadSurvival()` 拿到的是「已 latch 但 fetch 还在飞」的空配置 → 敌方编队全随机。
   修：**缓存 Promise**（`survCfgPromise`），await 同一个在途请求。
3. **survEnemies 每关缓存竞态**：选人屏首次渲染时 SURV_CFG 未到（t+2s 才到）先随机一支并缓存，
   配置到达后的重渲染与开打 resolveSlots 全命中缓存 → 敌方还是随机队。修：**配置到达时清缓存**
   （`survOppTeam = null`）。定位手段：探针在开打前 dump `window.__tfSurvCfg()`——状态显示
   loaded+stages 齐全但 argv 是随机队，才把怀疑点从「配置没加载」转到「缓存」。

## 经验

- 探针脚本里 `K'` 这类撇号角色名必须放双引号字符串（单引号闭合直接语法错误）；
- speech 断言等**揭幕**再读（`#ready` 撤 on +2.5s），只等 frames>10 会读在 battleIntro 之前；
- 本地测试服务器起在空闲端口（8109），带原始中文的 curl URL 会把 serve.cjs 打挂（非法请求行
  未捕获）——测包内文件用 node fetch 拼接而不是手敲中文 URL。

## 2026-12-01 追加实测（难度乘法 + 文案源三态）

- **AI 难度是乘法不是平移**（旧「−2/0/+3/+5 偏移」口径已废弃）：简单×0.3/一般×0.5/困难×1/地狱×1.5，
  round 后 clamp [1,8]。**下限钳 1 不是 0**——AI=0 是人控，写 0 等于没对手。
  引擎侧三处 overlay 补丁（方向抖动/按键频率/作弊出招概率）已实测分档：同一关 level1 命中 2 次 vs
  level8 命中 7 次（命中比 0.29），「简单」是真变简单。验证探针 `.cache/scripts/probe-vue-ai-diff.mjs`。
- **续关链丢难度档**：`_goto`/win URL 的 `ai` 必须写 `survAiAt(stage+1)`（已乘系数），写 survival.json
  原始曲线值的话 auto 直启恢复的就是错档。
- **文案源三态实测**：`narrSource: "agent"` 放 stages.N 或 bosses.k，系统设置切 auto 后该关旁白走
  后端；手写候选永远兜底（agent 出错静默跳过）。结算面板在手写态显示 survival.json 旁白原文
  （如「废楼安静了。你把名单残页折好…」），探针断言别再假设默认文案「第 N 关通过」——**旁白优先于
  默认文案是设计行为**。
- **探针转义连环坑再+1**：模板字符串里 `\\n` 会被吃成字面换行直接语法错误——
  split 换行用 `String.fromCharCode(10)`，或把断言挪到 Node 侧 fetch 不经 eval。
