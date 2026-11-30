<script setup>
// 主界面（旧 #home，l.1160-1199）：id 全保留，probe-home 零改动。
// 文案数据接 packStore/connStore —— 探针读的是 DOM 文本，必须响应式回填。
import { computed } from 'vue';
import { useAppStore } from '../stores/app.js';
import { usePackStore } from '../stores/pack.js';
import { useConnStore } from '../stores/conn.js';

const emit = defineEmits(['open-story', 'open-pack-pick', 'open-bind', 'mode', 'open-settings']);
const app = useAppStore();
const pack = usePackStore();
const conn = useConnStore();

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
