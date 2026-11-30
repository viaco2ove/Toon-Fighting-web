// 应用入口：挂载 Vue + Pinia
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import './style.css';
import { installEngineConsoleHook } from './composables/useCombatBridge.js';
import { installCapacitorFetchShim } from './composables/capacitorShim.js';
import { installBattleLayer } from './composables/battleLayer.js';
import { installPad } from './composables/usePadJoy.js';
import { installHeadAv } from './composables/battleExtras.js';
import { installPackPick, loadBaseChars } from './composables/usePackPick.js';
import { installWatchdog } from './composables/useWatchdog.js';
import { installBmenu } from './composables/useBmenu.js';
import { installStory } from './composables/useStory.js';
import { installSpeechHooks } from './composables/useSpeech.js';

// 装配顺序（与旧版一致）：fetch shim → TF_* console 拦截 → 战斗层信号 → Vue 挂载
installCapacitorFetchShim();
installEngineConsoleHook();
installBattleLayer();
installHeadAv();
loadBaseChars();

const app = createApp(App);
app.use(createPinia());
app.mount('#app');
// 手柄/资产集弹窗/菜单/故事面板事件依赖组件渲染出的 DOM —— 挂载后装配
installPad();
installPackPick();
installWatchdog();
installBmenu();
installStory();
installSpeechHooks();
