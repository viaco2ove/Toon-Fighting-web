<script setup>
// PackPickModal：资产集选择器（旧 #packpick，l.1566-1576）
import { watch, nextTick } from 'vue';
import { pushFocusables, popFocusables, setCancelHandler } from '../composables/useFocusNav.js';
const props = defineProps({ on: Boolean });
const emit = defineEmits(['close']);

// ★ 2026-12-05：弹窗手柄/键盘可操作（列表项是命令式生成的 button，打开后延迟收集）
watch(() => props.on, async (v) => {
  try { window.__tfApplyPad && window.__tfApplyPad(); } catch { /* */ }
  if (!v) { popFocusables(); return; }
  await nextTick();
  await new Promise((r) => setTimeout(r, 250)); // 等 usePackPick 异步填充列表
  const items = [];
  [...document.querySelectorAll('#packpick-list button')].forEach((el, i) => {
    if (el.getClientRects().length) items.push({ el, group: 'pack', row: 0, col: i });
  });
  const close = document.getElementById('packpick-close');
  if (close) items.push({ el: close, group: 'pack', row: 1, col: 0 });
  setCancelHandler(() => { emit('close'); return true; }, 'packpick');
  if (items.length) pushFocusables('packpick', items, true);
});
</script>

<template>
  <div id="packpick" :class="{ on }">
    <div class="box">
      <h2>选择资产集</h2>
      <div class="sub">资产集是一套「角色映射 + 场景 + 文案」，装在终端本地，不上传后端。</div>
      <div class="storylist" id="packpick-list"></div>
      <div class="stfoot">
        <span class="hint">选择后会同步角色池与主题文案。</span>
        <button id="packpick-close" @click="$emit('close')">关 闭</button>
      </div>
    </div>
  </div>
</template>
