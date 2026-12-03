<script setup>
// 主界面（旧 #home，l.1160-1199）：id 全保留，probe-home 零改动。
// 文案数据接 packStore/connStore —— 探针读的是 DOM 文本，必须响应式回填。
import { computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { useAppStore } from '../stores/app.js';
import { usePackStore } from '../stores/pack.js';
import { useConnStore } from '../stores/conn.js';
import { setFocusables, resetFocusNav, setCancelHandler } from '../composables/useFocusNav.js';

const emit = defineEmits(['open-story', 'open-pack-pick', 'open-bind', 'mode', 'open-settings']);
const app = useAppStore();
const pack = usePackStore();
const conn = useConnStore();

/* ===== PS4 式焦点导航（2026-12-03 用户需求）=====
   摇杆推上/下 = 在主界面各操作块之间移动焦点
   推左/右     = 同一块内左右移动（块内多按钮时）
   轻拳(A/X)   = 确定（点击焦点元素）
   重拳(B/C)   = 取消（主界面无处可退 → 无操作） */

/** 主界面可聚焦项：分组 = 视觉卡片，行 = 卡片序号（每个卡片一行），
 *  列 = 卡片内按钮序号（模式按钮那一行有 4 个）。 */
function collectFocusables() {
  const root = document.getElementById('home');
  if (!root) return [];
  const items = [];
  const add = (el, group, row, col) => {
    if (el) items.push({ el, group, row, col });
  };
  // 卡片 1：当前故事（行 0）
  add(root.querySelector('#home-story'), 'story', 0, 0);
  // 卡片 2：资产集（行 1）
  add(root.querySelector('#home-pack-pick'), 'pack', 1, 0);
  // 卡片 3：角色实体绑定（行 2）
  add(root.querySelector('#home-bind'), 'bind', 2, 0);
  // 卡片 4：四个模式按钮（行 3，同一行横排）
  const btns = root.querySelectorAll('.btns .modebtn');
  btns.forEach((b, i) => add(b, 'modes', 3, i));
  return items;
}

function refreshHomeFocus() {
  if (app.screen !== 'home') return;
  setFocusables('home', collectFocusables(), true);
}

onMounted(async () => {
  await nextTick();
  refreshHomeFocus();
  setCancelHandler(() => false, 'home'); // 主界面无处可退
});
watch(() => app.screen, async (s) => {
  if (s === 'home') { await nextTick(); refreshHomeFocus(); }
  else resetFocusNav();
});
onBeforeUnmount(() => resetFocusNav());

const storyName = computed(() => {
  if (conn.sessionId && conn.storyName) {
    return conn.storyName + (conn.roster ? '（' + conn.roster.storyChars.length + ' 个角色已绑定）' : '');
  }
  return conn.on ? '未绑定（点击选择会话）' : '联动离线 · 可离线游玩全部模式';
});
const packName = computed(() => {
  if (pack.cur) return pack.cur.name || pack.cur.dir;
  return pack.list.length ? '未选择资产集' : '加载中…';
});
const packMeta = computed(() => {
  if (!pack.cur) return '';
  const n = (pack.packChars && pack.packChars.length) || 0;
  return n ? n + ' 个角色' : '';
});
/** 联动状态点/文案（probeConn 写 store，这里响应式渲染——命令式写会被 Vue 回滚） */
const connText = computed(() => conn.on
  ? ('故事联动已连接' + (conn.user ? ' · ' + conn.user.name : ''))
  : '联动离线 · 可离线游玩');
</script>

<template>
  <div id="home" :class="{ on: app.screen === 'home' }">
    <div class="stage">
      <div class="brand">
        <h1>TOON·<i>FIGHTING</i></h1>
        <div class="conn"><span class="dot" id="home-conn-dot" :class="conn.on ? 'on' : 'off'"></span><span id="home-conn-text">{{ connText }}</span></div>
      </div>
      <div class="card">
        <div class="row-t"><b>当前故事</b><span class="lnk" id="home-story-link" @click="$emit('open-story')">从会话列表切换 ›</span></div>
        <div class="storyval">
          <div class="nm free" id="home-story-name">{{ storyName }}</div>
          <button class="sw" id="home-story" @click="$emit('open-story')">切换故事</button>
        </div>
      </div>
      <div class="card">
        <div class="row-t"><b>资产集绑定</b></div>
        <div class="pack" id="home-pack" role="button" @click="$emit('open-pack-pick')">
          <span class="pn free" id="home-pack-name">{{ packName }}</span>
          <span class="pv" id="home-pack-meta">{{ packMeta }}</span>
          <span class="ch act" id="home-pack-pick" role="button" title="选择本地的资产集文件夹">选择资产集文件夹</span>
        </div>
        <div class="packstat" id="home-pack-stat">点击「选择资产集文件夹」登记本地资产集，登记后自动绑定到当前故事会话。</div>
      </div>
      <div class="card">
        <div class="row-t"><b>角色的实体绑定</b></div>
        <div class="pack" id="home-bind" role="button" @click="$emit('open-bind')">
          <span class="pn free" id="home-bind-name">为故事角色绑定 MUGEN 实体资产</span>
          <span class="ch">点击进入 ›</span>
        </div>
      </div>
      <div class="btns">
        <button class="modebtn practice" data-mode="practice" @click="$emit('mode', 'practice')">练 习<small>TRAINING · 假人站桩</small></button>
        <button class="modebtn versus" data-mode="versus" @click="$emit('mode', 'versus')">对 战<small>VERSUS · 正式对决</small></button>
        <button class="modebtn survival" data-mode="survival" @click="$emit('mode', 'survival')">生 存<small>SURVIVAL · 连胜续关</small></button>
        <button class="modebtn" id="home-settings" @click="$emit('open-settings')">设 置<small>SETTINGS · 键位 性能 账号</small></button>
      </div>
    </div>
  </div>
</template>
