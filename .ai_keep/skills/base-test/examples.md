# base-test 示例：2026-11-30 三链路回归实录

## 背景

用户在 Vue 迁移收尾阶段要求自检三条链路，并明确「每一步都要截图分析」：

```
登录-生存-选人-过场-进入战斗界面-输掉一局-提示和过场-选择 继续挑战/重新选人/放弃
登录-生存-选人-过场-进入战斗界面-赢一局-提示和过场-选择 下一局/选人
登录-选择故事-回到主界面-角色绑定-进入角色绑定界面
```

## 执行记录

### 环境预检

- 8105 已跑 `node serve.cjs 8105 --conn`，`/api/conn/status` 返回 `{"ok":true,"backendVersion":"1.0.37","user":{"name":"admin"}}`
- 单 Edge 实例、profileDir `.cache/edge-vfull-9515` 等固定复用，跑完 killEdge

### 链路①（probe-vue-fullchain.mjs 9515）→ 18/18 PASS

关键中间值：

- 登录段：空表单拦截提示「请填写账号与密码」→ .env 凭据登录「登录成功：admin」
- 起帧：`__tfFightReady=true`（120s 窗口，首次 ~40s）
- 输掉面板：`生存中止于第 1 关 · 历史最佳 1 关`，按钮 `[继续挑战, 重新选人, 放 弃]`
- 进度落盘：`toonfight:survival-v2` 的 `default` 分片 `{"stage":1,"best":0,"team":["Lin"]}`
- 三个跳转：继续挑战→`?mode=survival&stage=1&ai=3&auto=1`；重新选人→`?mode=survival`；放弃→主界面

### 链路②（probe-vue-winchain.mjs 9517）→ 14/14 PASS

- 胜利面板标题「生存挑战成功」+ `[下一局, 选 人]`
- 结算过场：`#ready.stage2`（img_12 佐助疾跑过渡）
- 下一局 → `?mode=survival&stage=2&ai=2&auto=1`（ai=2 = 第 2 关已乘系数）
- 第 2 关再赢：文案「生存第 2 关通过！ · 历史最佳 3 关」

### 链路③（probe-vue-bindchain.mjs 9518）→ 12/12 PASS

- 会话列表 11 个；点第一个 → 绑定视图 .brow 13 行
- 回主界面故事卡：「末世选择，从解析神明开始成神（13 个角色已绑定）」
- 主界面「角色的实体绑定」→ 直接进绑定视图（标题=角色实体绑定）

## 探针抓出的真实缺陷（本次回归的价值）

| 缺陷 | 症状 | 修复 |
| --- | --- | --- |
| `sel.mode` 不同步 | toSelect/boot `?mode=` 只写 shared.MODE，选人屏状态机停在 versus，生存 ok1 不直跳 phase3 | toSelect/boot 补 `sel.reset(mode)` |
| resolveSlots 漏生存 P2 | argv 无 `-p2`，选人屏路径引擎秒退（auto 直启正常，所以 ⑥a 全绿 ④ 全红——路径差异定位法） | 补 `survEnemies(out.p1)`（旧 l.4708） |
| survNarr 未导出 | useSpeech 动态 import 解构 undefined → `TypeError: n is not a function` | survival.js 补导出（旧 l.3844） |
| `__tfInjectResult` 未移植 | 探针无法注入结算 | installBattleLayer 补钩子（旧 l.6715） |
| conn.sessions null 崩 | app.openStory 读 `conn.sessions.length`，默认值 null → TypeError | 判空 `!conn.sessions || !conn.sessions.length` |
| installStory 双重绑定 | 命令式 addEventListener 与 Vue @click 同时存在，openStory 触发两次 | main.js 摘除 installStory，监听迁 StoryScreen 组件 |

## 截图分析记录

- `vue-full-chain.png`：输掉面板居中、三按钮横排、金色主按钮=继续挑战 ✓
- `vue-win-chain.png`：胜利面板金色标题「生存挑战成功」✓
- `vue-bind-chain.png`：绑定视图 .brow 三栏（toonflow 头像+名+职业 / 冒号 / 实体下拉）✓

## 排查技巧沉淀

- **「④ 红但 ⑥a 绿」路径差异定位**：同一页面 auto 直启能起帧、选人屏路径秒退 → 对比两条路径的 argv 构造差异（survEnemies 缺失让 P2 为空），不要先怀疑 wasm/引擎
- **异常哈希定位**：`index-Cd9VyZ6A.js:29:2603` 先比对当前 dist 的构建哈希——旧哈希=页面在跑旧代码（强刷/等新探针），别对着旧产物读压缩代码
- **截图超时**=窗口失焦（机制 3），重跑即可，不是代码问题
