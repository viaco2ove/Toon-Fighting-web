<script setup>
// 根组件：全组件常驻 + .on 类切换（旧版 DOM 语义）
// 旧版 CSS/探针按 getElementById + classList 控显隐 —— 条件渲染（v-if）会让
// 元素从 DOM 消失、探针与引擎桥接全挂。所以这里所有屏**始终挂载**，
// 显隐交给 appStore.screen → 各组件 :class="{on}"（与旧版 classList 行为一致）。
import { onMounted } from 'vue';
import { useAppStore } from './stores/app.js';
import { boot as bootChain } from './composables/useBoot.js';
import HomeScreen from './components/HomeScreen.vue';
import SelectScreen from './components/SelectScreen.vue';
import SurvPickModal from './components/SurvPickModal.vue';
import PackPickModal from './components/PackPickModal.vue';
import StoryScreen from './components/StoryScreen.vue';
import SettingsScreen from './components/SettingsScreen.vue';
import BattleHud from './components/BattleHud.vue';
import VirtualPad from './components/VirtualPad.vue';

const app = useAppStore();
onMounted(() => bootChain());
</script>

<template>
  <div>
    <!-- 引擎画布底层（旧 #stage） -->
    <div id="stage"><canvas id="ikemen-canvas" width="640" height="480" tabindex="0"></canvas></div>
    <HomeScreen @open-story="app.openStory('list')" @open-bind="app.openStory('rostering')"
      @open-settings="app.screen = 'settings'" @mode="app.enterMode" />
    <SelectScreen />
    <SurvPickModal />
    <PackPickModal :on="false" />
    <StoryScreen :on="app.screen === 'story'" @back="app.screen = 'home'" />
    <SettingsScreen :on="app.screen === 'settings'" @back="app.screen = 'home'" />
    <BattleHud />
    <VirtualPad />
  </div>
</template>
