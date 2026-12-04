<script setup>
// SurvPickModal：生存进度弹窗（旧 #survpick l.1304-1316 + openSurvPick/survContinue/survRestart 平移）
// 探针观测点 window.__tfSurvPick 口径保留；按钮 id 不变（probe-surv-progress 零改动）
import { ref, computed, watch, nextTick } from 'vue';
import { useSurvPickStore } from '../stores/survPick.js';
import { pushFocusables, popFocusables, setCancelHandler } from '../composables/useFocusNav.js';

const sp = useSurvPickStore();
window.__tfSurvPickStore = sp; // 探针观测点（headless 可模拟弹窗）
const on = computed(() => sp.on);
const sub = computed(() => sp.sub);
const hasProgress = computed(() => sp.hasProgress);

// ★ 2026-12-05 用户实锤：生存弹窗手柄/键盘全无效。弹窗打开→焦点网格给
//   继续/重新开始/取消（取消键=B/Esc），关闭→恢复底屏（主界面）网格。
watch(() => sp.on, async (v) => {
  try { window.__tfApplyPad && window.__tfApplyPad(); } catch { /* */ }
  if (!v) { popFocusables(); return; }
  await nextTick();
  await new Promise((r) => setTimeout(r, 30));
  const ids = ['survpick-continue', 'survpick-restart', 'survpick-cancel'];
  const items = [];
  ids.forEach((id, i) => {
    const el = document.getElementById(id);
    if (el && el.getClientRects().length) items.push({ el, group: 'survpick', row: 0, col: i });
  });
  setCancelHandler(() => { sp.cancel(); return true; }, 'survpick');
  if (items.length) pushFocusables('survpick', items, true);
});
</script>

<template>
  <div id="survpick" :class="{ on }" @click.self="sp.cancel()">
    <div class="box">
      <h2>生存模式</h2>
      <div class="sub" id="survpick-sub" v-html="sub"></div>
      <div class="sp-btns">
        <button class="sp-btn primary" id="survpick-continue" v-show="hasProgress" @click="sp.continue()">继 续</button>
        <button class="sp-btn" id="survpick-restart" @click="sp.restart()">重新开始</button>
      </div>
      <div class="sp-foot">
        <button id="survpick-cancel" @click="sp.cancel()">取 消</button>
      </div>
    </div>
  </div>
</template>
