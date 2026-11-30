<script setup>
// PackPickModal：资产集选择器（旧 #packpick，l.1566-1576）
defineProps({ on: Boolean });
defineEmits(['close']);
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
