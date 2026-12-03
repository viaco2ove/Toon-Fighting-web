<script setup>
// 根组件：全组件常驻 + .on 类切换（旧版 DOM 语义）
// 旧版 CSS/探针按 getElementById + classList 控显隐 —— 条件渲染（v-if）会让
// 元素从 DOM 消失、探针与引擎桥接全挂。所以这里所有屏**始终挂载**，
// 显隐交给 appStore.screen → 各组件 :class="{on}"（与旧版 classList 行为一致）。
import { onMounted } from 'vue';
import { useAppStore } from './stores/app.js';
import { boot as bootChain } from './composables/useBoot.js';
import { installFloatingBtns } from './composables/useFloatingBtns.js';
import { schedulePreheat } from './composables/useEnginePreheat.js';
import HomeScreen from './components/HomeScreen.vue';
import SelectScreen from './components/SelectScreen.vue';
import SurvPickModal from './components/SurvPickModal.vue';
import PackPickModal from './components/PackPickModal.vue';
import StoryScreen from './components/StoryScreen.vue';
import SettingsScreen from './components/SettingsScreen.vue';
import BattleHud from './components/BattleHud.vue';
import VirtualPad from './components/VirtualPad.vue';
import FpsOverlay from './components/FpsOverlay.vue';
import VirtualKeyboard from './components/VirtualKeyboard.vue';

const app = useAppStore();
onMounted(() => { bootChain(); installFloatingBtns(); schedulePreheat(); });

// 选人屏菜单/页签分发（旧 l.4229-4245：menu-home/story/bind/settings + topbar 页签）
function onSelectMenu(what) {
  if (what === 'practice' || what === 'versus') { app.toSelect(what); return; }
  if (what === 'survival') { app.enterMode('survival'); return; }
  if (what === 'home') { app.screen = 'home'; return; }
  if (what === 'story') { app.openStory('list'); return; }
  if (what === 'bind') { app.openStory('rostering'); return; }
  if (what === 'settings') { app.screen = 'settings'; return; }
  if (what === 'direct') {
    // 直接开打：跳过选人用兜底编队（旧 menu-direct 口径）
    import('./composables/beginMatch.js').then(({ beginMatch }) => {
      app.screen = 'battle';
      beginMatch(['Lin'], ['Hinako'], 0);
    });
    return;
  }
}
</script>

<template>
  <div>
    <!-- 引擎画布底层（旧 #stage） -->
    <div id="stage"><canvas id="ikemen-canvas" width="640" height="480" tabindex="0"></canvas></div>
    <HomeScreen @open-story="app.openStory('list')" @open-bind="app.openStory('rostering')"
      @open-settings="app.screen = 'settings'" @mode="app.enterMode" />
    <SelectScreen @menu="onSelectMenu" />
    <SurvPickModal />
    <PackPickModal :on="false" />
    <StoryScreen :on="app.screen === 'story'" @back="app.screen = 'home'" />
    <SettingsScreen :on="app.screen === 'settings'" @back="app.screen = 'home'" />
    <BattleHud />
    <VirtualPad />
    <!-- 浮动帧数条（设置→个性化→帧数显示；C6 帧率专项） -->
    <FpsOverlay />
    <!-- 虚拟键盘（聚焦文本框自动弹出；输入框在键盘上方；屏蔽系统键盘） -->
    <VirtualKeyboard />
    <!-- 悬浮球双钮（旧 l.1388/1391）：横竖屏切换 + 手柄/技能键显隐（交互在 useFloatingBtns） -->
    <button id="rotbtn" aria-label="切换横竖屏"><span class="gl">⇅</span><span class="tx">竖屏</span></button>
    <button id="uitog" aria-label="显示或隐藏手柄与技能键"><span class="gl">🎮</span><span class="tx">手柄</span></button>
  </div>
</template>
