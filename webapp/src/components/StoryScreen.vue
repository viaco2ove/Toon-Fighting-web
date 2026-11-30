<script setup>
// StoryScreen：故事列表 + 角色实体绑定（旧 #story l.1581-1600 + openStory/pickSession）
// 显隐/视图全走 app store（storyView + screen）——命令式 classList 会被 Vue 重渲染回滚。
// 绑定编辑器 #charrows 仍由 renderRosterEditor 命令式渲染（结构性复杂 DOM，行为同旧版）。
import { computed, watch, onMounted } from 'vue';
import { useAppStore } from '../stores/app.js';
import { useConnStore } from '../stores/conn.js';
import { fmtTime } from '../composables/useConn.js';
import { renderRosterEditor, renderHomeStory, saveRoster } from '../composables/useStory.js';
import { composeRoster } from '../composables/useStory.js';

defineProps({ on: Boolean });
defineEmits(['back']);

const app = useAppStore();
const conn = useConnStore();

const sessions = computed(() => conn.sessions || []);
const rostering = computed(() => app.storyView === 'rostering');
const rosterChars = computed(() => (conn.roster && conn.roster.storyChars) || []);

// 进入 rostering 视图时渲染绑定编辑器（结构性 DOM 命令式渲染，id 保留给探针）
watch(rostering, (on) => {
  if (on) renderRosterEditor();
});
// 保存后回主界面要刷新故事卡文案
function backHome() {
  app.screen = 'home';
  app.storyView = 'list';
  renderHomeStory();
}

// sr-save / sr-restore（原 installStory 里的监听，2026-11-30 迁入组件——
// main.js 摘除 installStory 后这里是唯一挂点）
function restoreRoster() {
  if (!conn.roster || !conn.sessionId) return;
  const n = conn.roster.storyChars.length;
  const ok = window.confirm('从资产集重新读取角色资产绑定？\n当前 ' + n + ' 个角色的实体绑定会被重置为资产集默认（含随机），\n战绩保留。确认前不会写服务器，重读后需点【保存】生效。');
  if (!ok) return;
  const charsForRestore = conn.roster.storyChars.map((c) => ({
    name: c.name, roleType: c.roleType, avatarPath: c.avatarPath || '', description: c.description || '',
  }));
  const oldWin = new Map(conn.roster.storyChars.map((c) => [c.name, { win: c.win, lose: c.lose }]));
  const nextR = composeRoster(charsForRestore, null);
  for (const c of nextR.storyChars) {
    const w = oldWin.get(c.name);
    if (w) { c.win = Number(w.win || 0); c.lose = Number(w.lose || 0); }
  }
  conn.roster = nextR;
  renderRosterEditor();
  conn.statusText = '已从资产集重新读取绑定（未保存）——确认无误后点【保 存】生效。';
  conn.statusCls = 'hint warn';
}
onMounted(() => {
  const srSave = document.getElementById('sr-save');
  if (srSave) srSave.addEventListener('click', () => saveRoster());
  const srRestore = document.getElementById('sr-restore');
  if (srRestore) srRestore.addEventListener('click', restoreRoster);
});
</script>

<template>
  <div id="story" :class="{ on, rostering }">
    <div class="stage">
      <div class="head">
        <a id="story-close" :style="{ display: rostering ? 'none' : '' }" @click="backHome">← 返回主界面</a>
        <a id="sr-back" :style="{ display: rostering ? '' : 'none' }" @click="app.storyView = 'list'">← 会话列表</a>
        <h1 id="story-title-el">{{ rostering ? '角色实体绑定' : '选择故事' }}</h1>
      </div>
      <div class="hint" id="story-status" :class="conn.statusCls" :style="{ display: rostering ? 'none' : '' }">{{ conn.statusText }}</div>
      <div class="sesslist" id="sesslist" :style="{ display: rostering ? 'none' : '' }">
        <button v-for="s in sessions" :key="s.sessionId" class="sess" :class="{ on: conn.sessionId === s.sessionId }"
          @click="app.pickSessionById(s.sessionId)">
          <div class="ic">📖</div>
          <div style="min-width:0">
            <div class="t">{{ s.title || s.worldName || s.sessionId }}
              <span v-if="conn.sessionId === s.sessionId" class="cur">● 当前</span></div>
            <div class="d">{{ s.worldIntro || s.chapterTitle || '' }}</div>
          </div>
          <div class="meta">{{ (s.roles && s.roles.length) ? '角色 ' + s.roles.length : '' }}<br>{{ fmtTime(s.updateTime) }}</div>
        </button>
        <div v-if="!sessions.length" class="hint" style="padding:20px;text-align:center">暂无会话（联动未连接或后端没故事）</div>
      </div>
      <div id="story-roster" :class="{ flexon: rostering }" :style="{ display: rostering ? '' : 'none' }">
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
