<script setup>
// SurvPickModal：生存进度弹窗（旧 #survpick l.1304-1316 + openSurvPick/survContinue/survRestart 平移）
// 探针观测点 window.__tfSurvPick 口径保留；按钮 id 不变（probe-surv-progress 零改动）
import { ref, computed } from 'vue';
import { useSurvPickStore } from '../stores/survPick.js';

const sp = useSurvPickStore();
const on = computed(() => sp.on);
const sub = computed(() => sp.sub);
const hasProgress = computed(() => sp.hasProgress);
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
