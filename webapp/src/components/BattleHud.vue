<script setup>
// 战斗层 HUD 组件：保留旧 DOM id（facebar/speech/rann/countdown/tools/hud/aibad/
// warn/keyecho/headav/ready/cover），探针零改动。数据接线在迁移后期逐块完成。
// 生存败北三选项面板（#survend，2026-11-30 新增）：继续挑战/重新选人/放弃
import { watch, nextTick } from 'vue';
import { useSurvEndStore } from '../stores/survEnd.js';
import { useEngErrStore } from '../stores/engErr.js';
import { pushFocusables, popFocusables, setCancelHandler } from '../composables/useFocusNav.js';
const survEnd = useSurvEndStore();
const engErr = useEngErrStore();
// 探针观测点（项目 __tf* 惯例）：headless 可 __tfSurvEnd.on=true 模拟弹窗
window.__tfSurvEnd = survEnd;

// ★ 2026-12-04 用户需求：失败弹窗要能用实体手柄/键盘/虚拟手柄选择。
//   弹窗打开 → 把 2/3 个按钮注册成焦点网格（取消键=放弃/选人）；关闭 → 清焦点。
watch(() => [survEnd.on, survEnd.kind], async ([on]) => {
  // applyPad 只听 screen 变化，弹窗开/关要主动刷一次（virtual pad 显隐/导航模式）
  try { window.__tfApplyPad && window.__tfApplyPad(); } catch { /* */ }
  if (!on) { popFocusables(); return; }
  await nextTick();
  const ids = survEnd.kind === 'lose'
    ? ['survend-retry', 'survend-reshuffle', 'survend-quit']
    : ['survend-next', 'survend-reshuffle'];
  const items = [];
  ids.forEach((id, i) => {
    const el = document.getElementById(id);
    if (el) items.push({ el, group: 'survend', row: 0, col: i });
  });
  if (items.length) pushFocusables('survend', items, true);
  // 取消（B/Esc）= 放弃（lose）/ 选人（win）
  setCancelHandler(() => {
    try { (survEnd.kind === 'lose' ? survEnd.giveUp() : survEnd.reshuffle()); } catch { /* */ }
    return true;
  }, 'survend');
});
</script>

<template>
  <div>
    <div id="hud"><b>P1</b> ←↑↓→ 移动 · <b>Z</b> 轻腿 · <b>X</b> 中腿 · <b>A</b> 轻拳 · <b>S</b> 中拳 · <b>A/S/D</b> 组合 · <b>Enter</b> 确认</div>
    <div id="facebar"></div>
    <div id="aibad"></div>
    <div id="speech"></div>
    <div id="rann"><div><span class="rann-big" id="rann-big"></span><span class="rann-sub" id="rann-sub"></span></div></div>
    <!-- 局结算台词横幅（battleLayer.showVictoryNarr 控制）：整场结束后的引擎胜者画面（Victory Screen）
         窗口内盖住 "Winner!" 英文文字区，由**胜者角色**说本局感言（头像+名字+台词+朗读，
         agent 预生成 → 失败回落手写 win/lose 池；与结算面板共用同一句） -->
    <div id="vnarr"></div>
    <div id="tools">
      <button id="btn-menu">菜 单</button>
      <button id="btn-change">换人重打</button>
    </div>
    <div id="skills"></div>
    <div id="countdown"><div class="num" id="cd-num"><i class="s3">3</i><i class="s2">2</i><i class="s1">1</i><i class="go">开打！</i></div></div>
    <div id="bmenu">
      <div class="box">
        <h2 id="bm-title">菜 单</h2>
        <div class="sub" id="bm-sub"></div>
        <div id="bm-practice" style="display:none">
          <div class="pane-title">对手行为（练习模式 · 即时生效）</div>
          <div id="bm-dummy"></div>
        </div>
        <div class="pane-title" style="margin-top:12px">当前角色招式</div>
        <div id="bm-moves"></div>
        <div class="stfoot">
          <span class="hint" id="bm-hint"></span>
          <button id="bm-close">关 闭</button>
        </div>
      </div>
    </div>
    <div id="warn"></div>
    <div id="survend" :class="{ on: survEnd.on }">
      <div class="box">
        <div class="t" :style="survEnd.kind === 'win' ? 'color:var(--gold)' : ''">{{ survEnd.title || (survEnd.kind === 'win' ? '挑战成功' : '挑战失败') }}</div>
        <div class="d" id="survend-msg">{{ survEnd.msg }}</div>
        <div v-if="survEnd.kind === 'lose'" class="btns">
          <button class="primary" id="survend-retry" @click="survEnd.continueRetry()">继续挑战</button>
          <button id="survend-reshuffle" @click="survEnd.reshuffle()">重新选人</button>
          <button id="survend-quit" @click="survEnd.giveUp()">放 弃</button>
        </div>
        <div v-else class="btns">
          <button class="primary" id="survend-next" @click="survEnd.nextStage()">下一局{{ survEnd.autoIn > 0 ? '（' + survEnd.autoIn + '秒后自动）' : '' }}</button>
          <button id="survend-reshuffle" @click="survEnd.reshuffle()">选 人</button>
        </div>
        <div class="hint">「{{ survEnd.kind === 'win' ? '下一局' : '继续挑战' }}」用原编队重打 · 进度已保留{{ survEnd.autoIn > 0 ? ' · 倒数中，点击任意按钮取消自动' : '' }}</div>
      </div>
    </div>
    <!-- 引擎异常面板（用户设计 2026-12-02）：恢复战斗/重新选人/回主界面 -->
    <div id="engerr" :class="{ on: engErr.on }">
      <div class="box">
        <div class="t" style="color:#ff7b6b">对局异常</div>
        <div class="d" id="engerr-msg">引擎已退出（{{ engErr.reason || '原因未知' }}）· 可以恢复战斗，用原编队同关卡重开</div>
        <div class="btns">
          <button class="primary" id="engerr-recover" @click="engErr.recover()">恢复战斗</button>
          <button id="engerr-reshuffle" @click="engErr.reshuffle()">重新选人</button>
          <button id="engerr-quit" @click="engErr.giveUp()">回主界面</button>
        </div>
        <div class="hint">「恢复战斗」用原编队重打本局 · 生存进度已保留</div>
      </div>
    </div>
    <div id="keyecho"></div>
    <div id="headav"></div>
    <!-- 引擎血条头像覆盖层：盖住引擎自绘的左上/右上 MUGEN 头像格，换成角色头像（useHudAvatar.js） -->
    <div id="hudav"></div>
    <div id="focusTip">点一下画面，把键盘焦点交给游戏</div>
    <div id="ready">
      <div class="band">
        <div class="tx">加载中<i>.</i><i>.</i><i>.</i></div>
        <div class="bar"><i></i></div>
        <div class="sync">同步中</div>
        <div class="johnny"><i></i></div>
        <div class="sasuke"><i></i></div>
      </div>
      <div class="sub">首次要等引擎把 sff / snd 拉下来，之后会快很多</div>
      <!-- 需求①（2026-12-05）：加载期就显示本局第 1 句（2026-12-06 起由 P1 角色说：
           头像+名字+台词，揭幕再显示 P2 叫阵第 2 句不同文案），生存与对战都走同一条链 -->
      <div id="loadnarr"></div>
    </div>
    <div id="cover">
      <div class="t">游戏已暂停</div>
      <div class="d" id="cover-d">窗口不在前台，浏览器正在降频</div>
      <div class="k">点这里回到游戏</div>
    </div>
  </div>
</template>
