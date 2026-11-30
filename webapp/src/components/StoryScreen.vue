<script setup>
// StoryScreen：故事列表 + 角色实体绑定（旧 #story l.1581-1600 + openStory/renderSessions 平移）
import { ref, computed } from 'vue';
import { useAppStore } from '../stores/app.js';
import { useConnStore } from '../stores/conn.js';
import { probeConn, fetchSessions, fmtTime } from '../composables/useConn.js';

defineProps({ on: Boolean });
defineEmits(['back']);

const app = useAppStore();
const conn = useConnStore();

const view = ref('list'); // list | rostering           
// 状态行走 conn.statusText（openStory/probeConn 写 store）——组件不持有独立状态

const sessions = computed(() => conn.sessions || []);
const rostering = computed(() => view.value === 'rostering');

async function open() {
  view.value = 'list';
  status.value = '联动服务检测中…'; statusCls.value = 'hint';
  const ok = await probeConn();
  if (!ok) {
    status.value = '联动服务未连接，无法拉取会话。';
    statusCls.value = 'hint err';
    return;
  }
  status.value = '拉取会话列表…';
  const r = await fetchSessions();
  if (!r.ok) { status.value = '会话列表拉取失败：' + r.error; statusCls.value = 'hint err'; return; }
  status.value = '联动服务已连接 · ' + r.sessions.length + ' 个会话' + (r.cached ? '（缓存）' : '');
  statusCls.value = 'hint ok';
}
defineExpose({ open });
</script>

<template>
  <div id="story" :class="{ on, rostering }">
    <div class="stage">
      <div class="head">
        <a id="story-close" :style="{ display: rostering ? 'none' : '' }" @click="$emit('back')">← 返回主界面</a>
        <a id="sr-back" :style="{ display: rostering ? '' : 'none' }" @click="view = 'list'">← 返回主界面</a>
        <h1 id="story-title-el">{{ rostering ? '角色实体绑定' : '选择故事' }}</h1>
      </div>
      <div class="hint" id="story-status" :style="{ display: rostering ? 'none' : '' }">{{ conn.statusText }}</div>
      <div class="sesslist" id="sesslist" :style="{ display: rostering ? 'none' : '' }">
        <button v-for="s in sessions" :key="s.sessionId" class="sess" :class="{ on: conn.sessionId === s.sessionId }">
          <div class="ic">📖</div>
          <div style="min-width:0">
            <div class="t">{{ s.title || s.worldName || s.sessionId }}
              <span v-if="conn.sessionId === s.sessionId" class="cur">● 当前</span></div>
            <div class="d">{{ s.worldIntro || s.chapterTitle || '' }}</div>
          </div>
          <div class="meta">{{ (s.roles && s.roles.length) ? '角色 ' + s.roles.length : '' }}<br>{{ fmtTime(s.updateTime) }}</div>
        </button>
      </div>
      <div id="story-roster" :style="{ display: rostering ? '' : 'none' }">
        <div class="hint" id="story-sub"></div>
        <div id="charrows"></div>
        <div class="stfoot">
          <button id="sr-restore" class="ghost">恢 复</button>
          <button id="sr-save">保 存</button>
        </div>
      </div>
    </div>
    <span id="sr-hint" style="display:none"></span>
  </div>
</template>
