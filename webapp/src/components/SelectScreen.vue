<script setup>
// SelectScreen：三栏街机选人屏（旧 #select l.1202-1318 + renderSelect l.4285-4569）
// DOM id 全保留（probe-select/probe-surv-progress 零改动）；渲染走响应式，
// 交互（pick/phase/随机/翻页）从旧 IIFE 原样平移进本组件。
import { computed, ref, onMounted } from 'vue';
import { useAppStore } from '../stores/app.js';
import { useSelectStore, PAGE_SIZE } from '../stores/select.js';
import { useSurvStore } from '../stores/surv.js';
import { poolByKey, packCharPool, resolveSlots } from '../composables/useSelectLogic.js';
import { survCfg, survEnemies } from '../composables/survival.js';
import { useSurvPickStore } from '../stores/survPick.js';

const app = useAppStore();
const sel = useSelectStore();
const surv = useSurvStore();
const sp = useSurvPickStore();

defineEmits(['menu', 'fight']);

// ---- 虚拟手柄的选人屏键位语义（usePadJoy 的 __tfPadSelPress 回调） ----
// A=轻拳（确定） B/C=重拳（取消） START=开始流程（phase3 开打，其余阶段推进确认）
onMounted(() => {
  window.__tfPadSelPress = (act) => {
    if (sp.on) { sp.cancel(); return; }
    if (act === 'start') selectStart();
    else if (act === 'a') lightPunch(sel.phase === 2 ? 2 : 1);
    else if (act === 'b' || act === 'c') heavyPunch();
  };
});

// ---- toast（旧 selToast） ----
const toast = ref('');
let toastTimer = 0;
function selToast(msg) {
  toast.value = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.value = ''; }, 2600);
}

// ---- 出场位 tiles ----
function slotEntry(side, i) {
  const pre = side === 1 ? 'p1' : 'p2';
  return poolByKey(sel.slots[pre][i]);
}
function slotOn(side, i) { return sel.activeSlot === (side === 1 ? 'p1' : 'p2') + '-' + i; }
function act(side, i) {
  if (sel.locked(side)) { selToast(side === 2 ? '先确定我方队员，再选对方' : '我方已确定，重拳（B）可取消确定'); return; }
  sel.activeSlot = (side === 1 ? 'p1' : 'p2') + '-' + i;
  sel.pageLock = false;
}

// ---- 中栏选人列表（一页 6 个） ----
const survival = computed(() => sel.mode === 'survival');
const actIdx = () => Number(sel.activeSlot.slice(-1));
const curKey = computed(() => {
  const pre = sel.activeSlot.startsWith('p1') ? 'p1' : 'p2';
  const arr = sel.slots[pre];
  return arr[actIdx()] || arr.slice(0, sel.teamSize).find(Boolean) || null;
});
const totalPages = computed(() => Math.max(1, Math.ceil(sel.pool.length / PAGE_SIZE)));
const pageItems = computed(() => {
  // 手动翻页不跟随（pageLock）；选中项在其它页时自动翻过去
  if (!sel.pageLock) {
    const idx = sel.pool.findIndex((x) => x.key === curKey.value);
    if (idx >= 0) sel.page = Math.floor(idx / PAGE_SIZE);
  }
  sel.page = Math.max(0, Math.min(sel.page, totalPages.value - 1));
  return sel.pool.slice(sel.page * PAGE_SIZE, sel.page * PAGE_SIZE + PAGE_SIZE);
});
function setPage(d) { sel.pageLock = true; sel.page = Math.max(0, sel.page + d); }

// ---- 交互：pick / 随机 / 顺序 / 两段式（旧 l.4581-4695 原样） ----
function pick(key) {
  const s = sel.sideNumOf;
  if (sel.locked(s)) {
    selToast(s === 2 ? '对手先锁着：先在我方名单下方点【确定队员】' : '我方已确定，重拳（B）可以取消确定继续选人');
    return;
  }
  sel.pageLock = false;
  const pre = s === 1 ? 'p1' : 'p2';
  const arr = sel.slots[pre];
  const i = actIdx();
  const ri = s + ':' + i;
  const ridx = sel.randSlots.indexOf(ri);
  if (ridx >= 0) sel.randSlots.splice(ridx, 1);
  if (arr[i] === key) { arr[i] = null; selToast('已取消，可重新选择'); return; }
  if (arr.some((x, k) => k !== i && x === key)) { selToast('该角色已在本队其他出场位，先取消再选'); return; }
  arr[i] = key;
  if (i < sel.teamSize - 1 && !arr[i + 1]) sel.activeSlot = pre + '-' + (i + 1);
  const e = poolByKey(key);
  selToast('已选择：' + (e ? e.r + ' · ' + e.id : key));
}
const qSelected = computed(() => sel.randSlots.includes(sel.sideNumOf + ':' + actIdx()));

function randomOne() {
  const s = sel.sideNumOf;
  if (sel.locked(s)) { selToast(s === 2 ? '先确定我方队员，再选对方' : '我方已确定，重拳（B）可取消确定'); return; }
  sel.pageLock = false;
  const arr = sel.slots[s === 1 ? 'p1' : 'p2'];
  const i = actIdx();
  const key = s + ':' + i;
  if (arr[i] && sel.randSlots.includes(key)) {
    arr[i] = null;
    sel.randSlots.splice(sel.randSlots.indexOf(key), 1);
    selToast('已取消随机结果，可重新选择');
    return;
  }
  const free = sel.pool.filter((e) => !arr.some((x, k) => k !== i && x === e.key));
  const src = free.length ? free : sel.pool;
  const e = src[Math.floor(Math.random() * src.length)];
  arr[i] = e.key;
  if (!sel.randSlots.includes(key)) sel.randSlots.push(key);
  selToast('随机抽到：' + e.r + ' · ' + e.id + '（再点「？」可取消）');
}

function rotateOrder(s) {
  if (sel.mode === 'survival' && s === 2) return;
  const arr = sel.slots[s === 1 ? 'p1' : 'p2'];
  const idxs = [];
  for (let i = 0; i < sel.teamSize; i++) if (arr[i]) idxs.push(i);
  if (idxs.length < 2) { selToast('先选至少两位队员再调出场顺序'); return; }
  const vals = idxs.map((i) => arr[i]);
  vals.push(vals.shift());
  idxs.forEach((i, k) => { arr[i] = vals[k]; });
  selToast('出场顺序已修改 ⇄');
}

function lightPunch(s) {
  if (s === 1) {
    if (sel.phase === 1) {
      if (!sel.filled(1)) { selToast('我方还没有选人，先在中间名单里挑一个'); return; }
      sel.phase = sel.mode === 'survival' ? 3 : 2;
      sel.activeSlot = sel.mode === 'survival' ? 'p1-0' : 'p2-0';
      sel.randSlots = []; sel.page = 0; sel.pageLock = false;
      selToast(sel.mode === 'survival' ? '我方已确定：对手由系统按资产集随机' : '我方已确定，现在选对方的角色');
    } else {
      sel.phase = 1; sel.activeSlot = 'p1-0'; sel.randSlots = []; sel.page = 0; sel.pageLock = false;
      selToast('已取消确定，回到我方继续选人');
    }
    return;
  }
  if (sel.phase === 2) {
    if (!sel.filled(2)) { selToast('对手还没选人，先在中间名单里挑一个'); return; }
    sel.phase = 3;
    selToast('双方已确定，按【开始】开打');
  } else if (sel.phase < 2) selToast('先确定我方队员');
  else selToast('已确定，重拳（B）可以取消确定');
}

function onFight() {
  if (sel.phase !== 3) { selToast('先点【确定队员】把双方确定下来'); return; }
  const rs = resolveSlots();
  app.beginMatchFromSelect(rs);
}

// START 的选人屏语义 = 开始流程（旧 l.4692 selectStart）：
// phase3 → 开打；否则推进确认（phase2 确定对方 / phase1 确定我方）
function selectStart() {
  if (sel.phase >= 3) { onFight(); return; }
  lightPunch(sel.phase === 2 ? 2 : 1);
}

// ---- 面板填充数据（旧 fillPanel 的响应式版） ----
function panelData(side) {
  const pre = side === 1 ? 'p1' : 'p2';
  const arr = sel.slots[pre];
  if (survival.value && side === 2) {
    const team = survEnemies(sel.slots.p1.filter(Boolean).map((k) => (poolByKey(k) || {}).id).filter(Boolean));
    const rnd = team[0] || null;
    if (rnd) {
      const sc = survCfg();
      const oppName = sc && sc.boss ? sc.boss.title : '系统随机';
      return {
        vac: false, rnd: true,
        name: oppName + (team.length > 1 ? ' · ' + team.length + ' 人编队' : ''),
        ent: team.length > 1 ? team[0].id + ' 等 ' + team.length + ' 人' : rnd.id,
        job: team.length > 1 ? '依次上场' : '按资产集抽取',
        m1: oppName + (team.length > 1 ? ' · ' + team.length + ' 人编队' : ''),
        m2: team.map((e) => e.id).join('、'),
        m3: team.length > 1 ? '依次上场 · 胜+1 续关' : '胜+1 续关',
      };
    }
    return { vac: true, vacText: '对手随机' };
  }
  let want = sel.activeSlot.startsWith(pre) ? arr[actIdx()] : null;
  if (!want) want = arr.slice(0, sel.teamSize).find(Boolean) || null;
  const e = poolByKey(want);
  if (e) {
    return { vac: false, rnd: false, name: e.r, ent: e.id, job: e.job || '—',
      m1: e.r, m2: e.id, m3: (e.job || '—') + ' · 第 ' + (arr.indexOf(want) + 1) + ' 位出场' };
  }
  return {
    vac: true,
    vacText: want === '?' ? '随机位 · 开打时抽一个' : '空位 · 点中间选人列表',
    name: want === '?' ? '？ 随机' : '空位',
  };
}
const p1d = computed(() => panelData(1));
const p2d = computed(() => panelData(2));

// ---- 名字条（旧 bar()） ----
function barOf(side) {
  if (survival.value && side === 2) {
    return '<span class="role">系统随机</span><span class="ent">按资产集抽取</span><span class="job">胜+1 续关</span>';
  }
  const pre = side === 1 ? 'p1' : 'p2';
  const arr = sel.slots[pre];
  const first = arr.slice(0, sel.teamSize).find(Boolean);
  const e = poolByKey(first);
  if (!e) {
    return '<span class="role" style="color:#5a6478">' + (side === 1 ? '我方未选' : (survival.value ? '对手随机生成' : '对手未选')) + '</span>';
  }
  return '<span class="role">' + e.r + '</span><span class="ent">' + e.id + '</span>' +
    (e.job ? '<span class="job">' + e.job + '</span>' : '');
}
const bar1 = computed(() => barOf(1));
const bar2 = computed(() => barOf(2));

// ---- p2cap / survbar ----
const p2cap = computed(() => {
  if (!survival.value) return '对手';
  const sStage = Number(new URLSearchParams(location.search).get('stage') || 1);
  const sc = survCfg();
  return '对手' + (sStage > 1 ? ' · 第 ' + sStage + ' 关' : '') + (sc && sc.boss ? ' · ' + sc.boss.title : '（随机）');
});
</script>

<template>
  <div id="select" :class="{ on: app.screen === 'select' }">
    <div class="arcade">
      <h1 id="sel-title">TOON·FIGHTING</h1>
      <div id="menuwrap">
        <button class="menubtn" id="btn-selmenu">≡ 菜 单</button>
        <div class="menudd" id="selmenudd">
          <button id="menu-home" @click="$emit('menu', 'home')">🏠 回主界面</button>
          <button id="menu-story" @click="$emit('menu', 'story')">📖 切换故事</button>
          <button id="menu-bind" @click="$emit('menu', 'bind')">🔗 角色实体绑定</button>
          <button id="menu-direct" @click="$emit('menu', 'direct')">⚔ 直接开打</button>
          <button id="menu-settings" @click="$emit('menu', 'settings')">⚙ 系统设置</button>
        </div>
      </div>
      <div class="topbar">
        <button class="tb" data-m="practice" @click="$emit('menu', 'practice')">练 习</button>
        <button class="tb" data-m="versus" @click="$emit('menu', 'versus')">对 战</button>
        <button class="tb" data-m="survival" @click="$emit('menu', 'survival')">生 存</button>
        <span class="cnt" id="teamsz">人数
          <button class="chip" data-n="1" @click="sel.reset(sel.mode, 1)">1 人</button>
          <button class="chip" data-n="3" @click="sel.reset(sel.mode, 3)">3 人</button>
        </span>
        <button class="padtog on" id="padtog">🎮 手柄</button>
      </div>
      <div class="stage">
        <aside class="panel p1" id="panelp1" :class="{ locked: sel.locked(1), active: !sel.locked(1), idle: sel.locked(1) }">
          <div class="phead"><span class="title"> 我方</span>
            <button class="swp" id="btn-swp" @click="rotateOrder(1)">⇄ 顺序</button></div>
          <div class="slots" id="p1slots">
            <div v-for="i in sel.teamSize" :key="'s1-' + i" class="slot" :class="{ on: slotOn(1, i - 1) }"
              :data-side="1" :data-idx="i - 1" @click="act(1, i - 1)">
              <span v-if="slotEntry(1, i - 1)" class="od">{{ i }}</span>
              <div class="th"><img v-if="slotEntry(1, i - 1)" :src="slotEntry(1, i - 1).ava || ''" alt=""><span v-else>?</span></div>
              <span class="lb">{{ slotEntry(1, i - 1) ? slotEntry(1, i - 1).r : 'P' + i + ' 空位' }}</span>
            </div>
          </div>
          <button class="okbtn" id="ok1" :class="sel.phase === 1 ? (sel.filled(1) ? '' : ' off') : 'cancel'"
            :disabled="sel.phase === 1 ? !sel.filled(1) : false" @click="lightPunch(1)">
            <b>{{ sel.phase === 1 ? '✔' : '↺' }}</b> {{ sel.phase === 1 ? '确定队员' : '取消确定' }}<i>轻拳</i>
          </button>
          <div class="portrait" id="p1port">
            <canvas id="p1anim"></canvas>
            <img id="p1img" alt="" style="display:none">
            <div class="vacant" id="p1vac" v-show="p1d.vac"><span class="q">？</span><span class="t">{{ p1d.vacText || '空位' }}</span></div>
            <div class="plate">
              <div class="nm" id="p1name">{{ p1d.name || ' ' }}</div>
              <div class="jobs"><span class="ent" id="p1ent">{{ p1d.ent || ' ' }}</span><span class="job" id="p1job">{{ p1d.job || '—' }}</span></div>
            </div>
          </div>
          <div class="meta">
            <div class="row"><span class="k">角色</span><span class="v" id="p1m1">{{ p1d.m1 || '—' }}</span></div>
            <div class="row"><span class="k">实体</span><span class="v ent" id="p1m2">{{ p1d.m2 || '—' }}</span></div>
            <div class="row"><span class="k">职业·出场</span><span class="v" id="p1m3">{{ p1d.m3 || '—' }}</span></div>
          </div>
        </aside>
        <main class="mid">
          <div class="hlab" style="text-align:center"> 角色（引擎实体）</div>
          <div class="mugfig" id="mugfig"><canvas id="muganim"></canvas><div class="mnone" id="mugnone">选一个角色查看引擎实体</div></div>
          <div class="minfo" id="minfo"></div>
          <div class="phasebar" id="phasebar">
            <span :class="sel.phase === 1 ? 'on' : 'done'"><em>①</em> 我方选人</span>
            <span :class="sel.phase === 2 ? 'on' : sel.phase === 3 ? 'done' : ''"><em>②</em> {{ survival ? '对手随机' : '对方选人' }}</span>
            <span :class="sel.phase === 3 ? 'on' : ''"><em>③</em> 开始</span>
          </div>
          <div class="listrow">
            <button class="qbtn" id="qbtn" :class="{ sel: qSelected }" :disabled="survival" @click="randomOne">
              <b>？</b> {{ qSelected ? '已随机' : '随机' }}<span>{{ qSelected ? '点一下取消' : '抽一个，可取消' }}</span>
            </button>
            <div class="pager" id="pager" v-show="sel.pool.length > PAGE_SIZE">
              <button class="pg" :disabled="sel.page === 0" @click="setPage(-1)">‹</button>
              <span class="pgt"><b>{{ sel.page + 1 }}</b> / {{ totalPages }}<i>· 共 {{ sel.pool.length }} 个角色</i></span>
              <button class="pg" :disabled="sel.page >= totalPages - 1" @click="setPage(1)">›</button>
            </div>
          </div>
          <div class="rozlist" id="kgrid">
            <button v-for="e in pageItems" :key="e.key" class="k" :class="{ sel: curKey === e.key }" :data-r="e.key" @click="pick(e.key)">
              <span v-if="sel.slots.p1.indexOf(e.key) >= 0" class="ord">{{ sel.slots.p1.indexOf(e.key) + 1 }}</span>
              <img class="face" :src="e.ava || ''" alt="">
              <div class="fig"><img :src="e.ava || ''" alt=""></div>
              <span class="nm">{{ e.r }}</span>
              <span class="sub"><em>{{ e.id }}</em></span>
              <span v-if="e.job" class="jobline">{{ e.job }}</span>
            </button>
            <button v-for="i in Math.max(0, PAGE_SIZE - pageItems.length)" :key="'v' + i" class="k void" disabled></button>
          </div>
        </main>
        <aside class="panel p2" id="panelp2" :class="{ sysrand: survival, locked: sel.locked(2), active: !sel.locked(2), idle: sel.locked(2) }">
          <div class="phead"><span class="title" id="p2cap">{{ p2cap }}</span>
            <button class="swp" id="btn-swp2" @click="rotateOrder(2)">⇄ 顺序</button></div>
          <div class="slots" id="p2slots">
            <div v-for="i in sel.teamSize" :key="'s2-' + i" class="slot" :class="{ on: slotOn(2, i - 1) }"
              :data-side="2" :data-idx="i - 1" @click="act(2, i - 1)">
              <span v-if="slotEntry(2, i - 1)" class="od">{{ i }}</span>
              <div class="th"><img v-if="slotEntry(2, i - 1)" :src="slotEntry(2, i - 1).ava || ''" alt=""><span v-else>?</span></div>
              <span class="lb">{{ slotEntry(2, i - 1) ? slotEntry(2, i - 1).r : 'P' + i + ' 空位' }}</span>
            </div>
          </div>
          <button class="okbtn" id="ok2" :class="sel.phase === 2 ? (sel.filled(2) ? '' : ' off') : 'cancel'"
            :disabled="sel.phase !== 2 || !sel.filled(2)" @click="lightPunch(2)">
            <b>{{ sel.phase === 2 ? '✔' : '·' }}</b> {{ sel.phase === 2 ? '确定队员' : (survival ? '对手由系统随机' : '等待我方确定') }}<i>轻拳</i>
          </button>
          <div class="portrait" id="p2port">
            <canvas id="p2anim"></canvas>
            <img id="p2img" alt="" style="display:none">
            <div class="vacant" id="p2vac" v-show="p2d.vac"><span class="q">？</span><span class="t">{{ p2d.vacText || '空位' }}</span></div>
            <div class="plate">
              <div class="nm" id="p2name">{{ p2d.name || ' ' }}</div>
              <div class="jobs"><span class="ent" id="p2ent">{{ p2d.ent || ' ' }}</span><span class="job" id="p2job">{{ p2d.job || '—' }}</span></div>
            </div>
          </div>
          <div class="surnote">生存模式：对手由系统按资产集随机生成<br>胜利 +1 续关，失败回主界面</div>
          <div class="meta">
            <div class="row"><span class="k">角色</span><span class="v" id="p2m1">{{ p2d.m1 || '—' }}</span></div>
            <div class="row"><span class="k">实体</span><span class="v ent" id="p2m2">{{ p2d.m2 || '—' }}</span></div>
            <div class="row"><span class="k">职业·出场</span><span class="v" id="p2m3">{{ p2d.m3 || '—' }}</span></div>
          </div>
        </aside>
      </div>
      <div class="foot">
        <div class="namebar" id="bar1" v-html="bar1"></div>
        <div class="namebar" id="bar2" v-html="bar2"></div>
        <div class="diff" id="difficulty"><b>难度</b>
          <select id="ai-sel">
            <option value="1">简单</option>
            <option value="3" selected>一般</option>
            <option value="6">困难</option>
            <option value="8">地狱</option>
          </select>
        </div>
        <button id="btn-fight" :disabled="sel.phase !== 3" @click="onFight">{{ sel.phase === 3 ? '开 始' : '待 确 定' }}</button>
      </div>
      <div class="survbar" id="survbar">
        <div class="sb-info">
          <span class="sb-tag">生存进度</span>
          <span class="sb-text" id="survbar-text">—</span>
        </div>
      </div>
    </div>
    <div class="toast" id="sel-toast" :class="{ on: !!toast }">{{ toast }}</div>
  </div>
</template>
