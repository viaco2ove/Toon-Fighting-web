<script setup>
// SelectScreen：三栏街机选人屏（旧 #select l.1202-1318 + renderSelect l.4285-4569）
// DOM id 全保留（probe-select/probe-surv-progress 零改动）；渲染走响应式，
// 交互（pick/phase/随机/翻页）从旧 IIFE 原样平移进本组件。
import { computed, ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useAppStore } from '../stores/app.js';
import { useSelectStore, PAGE_SIZE } from '../stores/select.js';
import { usePackStore } from '../stores/pack.js';
import { useSurvStore } from '../stores/surv.js';
import { useSettingsStore } from '../stores/settings.js';
import { poolByKey, packCharPool, resolveSlots } from '../composables/useSelectLogic.js';
import { survCfg, survEnemies, preloadSurvival, survStageNow } from '../composables/survival.js';
import * as survProg from '../composables/survivalProgress.js';
import { useSurvPickStore } from '../stores/survPick.js';
import { playAnim, loadAnim } from '../composables/useEntityAnim.js';
import { useImgSrcMap, resolveImgSrc } from '../composables/useImgSrc.js';
import { padOn } from '../composables/usePadJoy.js';
import { shared } from '../state/shared.js';
import {
  setFocusables, resetFocusNav, setCancelHandler, focusIndex,
} from '../composables/useFocusNav.js';

const app = useAppStore();
const sel = useSelectStore();
// 原生 APK：<img src="/api/..."> 不过 fetch 劫持 → 必须先 fetch→blob→objectURL
const imgSrc = useImgSrcMap();
const st = useSettingsStore();
const surv = useSurvStore();
const sp = useSurvPickStore();

const emit = defineEmits(['menu', 'fight']);

// ---- 顶部菜单/页签（旧 openSelect l.4175-4190 口径；@menu 由 App.vue 接收分发） ----
const menuOpen = ref(false);
function toggleMenu() { menuOpen.value = !menuOpen.value; }
function onMenu(what) {
  menuOpen.value = false;
  if (what === 'practice' || what === 'versus' || what === 'survival') {
    if (what === 'survival') { app.enterMode('survival'); return; }
    app.toSelect(what);
    return;
  }
  emit('menu', what); // home/story/bind/settings/direct 交给 App 分发
}
// 点下拉外任意处收起
function onDocClick(e) {
  const wrap = document.getElementById('menuwrap');
  if (menuOpen.value && wrap && !wrap.contains(e.target)) menuOpen.value = false;
}
onMounted(() => document.addEventListener('click', onDocClick, true));
onBeforeUnmount(() => document.removeEventListener('click', onDocClick, true));

// ---- 虚拟手柄的选人屏键位语义（usePadJoy 的 __tfPadSelPress 回调） ----
// A=轻腿（确定） B/C=重拳（取消） START=开始流程（phase3 开打，其余阶段推进确认）
// ★2026-12-03 PS4 式焦点导航：方向键在「操作按钮/参数」与「角色格子」间移动焦点，
//   轻腿 = 轻腿确认当前焦点（先角色格子、再操作按钮），重拳 = 取消当前阶段/退出选人
onMounted(() => {
  window.__tfPadSelPress = (act) => {
    if (sp.on) { sp.cancel(); return true; }
    if (act === 'start') { selectStart(); return true; }
    if (act === 'a' || act === 'x') {
      // 轻腿：焦点在角色格子 → 选人；焦点在按钮 → 点它
      const ok = lightPunch(sel.phase === 2 ? 2 : 1);
      if (ok) return true;
      // 轻腿没选到人（没焦点）→ 激活焦点元素
      const r = activateFocusedSafe();
      return r;
    }
    if (act === 'b' || act === 'c' || act === 'y' || act === 'z') {
      // 重拳：取消当前阶段（未锁定 → 取消选中角色）；再按 → 回主界面
      const ok = heavyPunch();
      if (ok) return true;
      return false;
    }
    return false;
  };
  // 重拳兜底：焦点导航系统的 cancel 处理器
  setCancelHandler(() => {
    if (sp.on) { sp.cancel(); return true; }
    const ok = heavyPunch();
    if (ok) return true;
    // 选人屏取消 → 回主界面
    app.screen = 'home';
    return true;
  }, 'select');
});

/** 激活焦点元素（包一层，避免 SelectScreen 未装时抛错） */
function activateFocusedSafe() {
  try {
    const el = document.querySelector('.tfnav-focus');
    if (el) { el.click(); return true; }
  } catch { /* 忽略 */ }
  return false;
}

/* ===== 选人屏焦点网格 =====
   行 0：顶部（菜单 / 模式页签 / 人数）
   行 1：出场位 + 确认按钮
   行 2：角色格子（.k）
   行 3：底部（开打按钮）
   列：同一行内从左到右 */
function collectSelFocusables() {
  const root = document.getElementById('select');
  if (!root) return [];
  const items = [];
  const add = (el, group, row, col) => { if (el) items.push({ el, group, row, col }); };
  // 顶部操作条
  const menuBtn = root.querySelector('#btn-selmenu');
  if (menuBtn) add(menuBtn, 'top', 0, 0);
  root.querySelectorAll('.topbar .tb').forEach((b, i) => add(b, 'top', 0, i + 1));
  root.querySelectorAll('.chip[data-n]').forEach((b, i) => add(b, 'top', 0, i + 10));
  // 出场位（左右两栏）
  root.querySelectorAll('.slot').forEach((s, i) => add(s, 'slots', 1, i));
  // 确认/取消按钮
  root.querySelectorAll('#btn-p1ok,#btn-p2ok,#btn-fight,#qbtn').forEach((b, i) => add(b, 'acts', 1, 50 + i));
  // 角色格子（中间栏，网格：按视觉位置算行列）
  const grid = root.querySelector('.stage') || root;
  root.querySelectorAll('button.k').forEach((b) => {
    const r = b.getBoundingClientRect();
    const row = Math.round(r.top / 90);
    const col = Math.round(r.left / 90);
    add(b, 'chars', 2 + row, col);
  });
  return items;
}

async function refreshSelFocus() {
  if (app.screen !== 'select') return;
  await nextTick();
  setFocusables('select', collectSelFocusables(), true);
}

// 角色池/阶段变化 → 焦点网格要重建（格子 DOM 会变）
watch(() => [sel.pool.length, sel.phase, sel.activeSlot, sel.teamSize], async () => {
  if (app.screen === 'select') await refreshSelFocus();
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
// 全部角色一次性渲染 + 容器滚动（2026-12-01 用户要求：不分页、格子变小、
// 手机竖屏横屏都直接看到 15 个）。分页器与翻页状态保留在 store 里但不再使用。
watch(() => sel.pool.length, () => { sel.page = 0; });
const pageItems = computed(() => sel.pool);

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

// [P0-3 性能优化] 选人确定时后台定向预拉已选角色与舞台到 VFS 内存，掩盖开打时 20~30MB 磁盘/HTTP IO
function prefetchSelected(includeP2) {
  try {
    if (typeof window.ikemenVfsPrefetchPrefix !== 'function') return;
    const rs = resolveSlots();
    const ids = new Set(rs.p1 || []);
    if (includeP2) (rs.p2 || []).forEach((id) => ids.add(id));
    const prefixes = ['stages/kfm'];
    for (const id of ids) if (id) prefixes.push('chars/' + id + '/');
    window.ikemenVfsPrefetchPrefix(prefixes);
  } catch { /* 预取失败不影响开打 */ }
}

function lightPunch(s) {
  if (s === 1) {
    if (sel.phase === 1) {
      if (!sel.filled(1)) { selToast('我方还没有选人，先在中间名单里挑一个'); return false; }
      sel.phase = sel.mode === 'survival' ? 3 : 2;
      sel.activeSlot = sel.mode === 'survival' ? 'p1-0' : 'p2-0';
      sel.randSlots = []; sel.page = 0; sel.pageLock = false;
      selToast(sel.mode === 'survival' ? '我方已确定：对手由系统按资产集随机' : '我方已确定，现在选对方的角色');
      prefetchSelected(sel.mode === 'survival');
    } else {
      sel.phase = 1; sel.activeSlot = 'p1-0'; sel.randSlots = []; sel.page = 0; sel.pageLock = false;
      selToast('已取消确定，回到我方继续选人');
    }
    return true;
  }
  if (sel.phase === 2) {
    if (!sel.filled(2)) { selToast('对手还没选人，先在中间名单里挑一个'); return false; }
    sel.phase = 3;
    selToast('双方已确定，按【开始】开打');
    prefetchSelected(true);
  } else if (sel.phase < 2) { selToast('先确定我方队员'); return false; }
  else { selToast('已确定，重拳（B）可以取消确定'); return false; }
  return true;
}

function onFight() {
  if (sel.phase !== 3) { selToast('先点【确定队员】把双方确定下来'); return; }
  const rs = resolveSlots();
  app.beginMatchFromSelect(rs);
}

// 重拳 B/C（旧 l.4666 原样平移）：phase>=2=取消确定回我方；否则取消最后一位出场角色
function heavyPunch() {
  if (sel.phase >= 2) {
    sel.phase = 1; sel.activeSlot = 'p1-0'; sel.randSlots = []; sel.page = 0; sel.pageLock = false;
    selToast('重拳：已取消确定，回到我方选人');
    return true;
  }
  const s = sel.sideNumOf;
  const pre = s === 1 ? 'p1' : 'p2';
  const arr = sel.slots[pre];
  let last = -1;
  for (let i = 0; i < sel.teamSize; i++) if (arr[i]) last = i;
  if (last < 0) { selToast('已选人列表是空的，没有可取消的角色'); return false; }
  const who = arr[last];
  arr[last] = null;
  const ri = sel.randSlots.indexOf(s + ':' + last);
  if (ri >= 0) sel.randSlots.splice(ri, 1);
  sel.activeSlot = pre + '-' + last;
  const we = poolByKey(who);
  selToast('重拳：取消最后一位（' + (we ? we.r : '随机位') + '）');
  return true;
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

// ---- 实体动画（旧 l.4387-4403 fillPanel 的 mug 段 + l.4337 slot 大图） ----
// curKey/编队变化 → 三块 canvas 重新播放；无实体时藏 canvas 露出空位文案。
// Vue 常驻渲染下命令式 DOM 写会被回滚，所以 canvas 显隐也交给响应式 v-show。
const mugE = computed(() => poolByKey(curKey.value));
function syncCanvas(canvasId, entry) {
  const cv = document.getElementById(canvasId);
  if (!cv) return;
  if (!entry) { cv.style.display = 'none'; return; }
  playAnim(entry.id, cv);
  // 无动作帧 → loadAnim null → canvas 不会显示；此时露出静态链路（img 由模板控制）
}
watch(mugE, (e) => syncCanvas('muganim', e), { immediate: true });
watch(() => poolByKey(sel.slots.p1[0]) || null, (e) => syncCanvas('p1anim', e), { immediate: true });
watch(() => poolByKey(sel.slots.p2[0]) || null, (e) => syncCanvas('p2anim', e), { immediate: true });
// slot 大图的静态回落：无动画帧时显示 img（旧 showEntity → loadAnim 兜底口径）
watch(mugE, async (e) => {
  const cv = document.getElementById('muganim');
  const none = document.getElementById('mugnone');
  if (!cv || !none) return;
  if (!e) { none.style.display = ''; return; }
  none.style.display = 'none';
  const d = await loadAnim(e.id);
  if (mugE.value !== e) return; // 期间又换了角色
  if (!d) none.style.display = ''; // 没帧：回到「选一个角色查看引擎实体」占位
}, { immediate: true });

// ---- 选人卡头像三级链（旧 l.4094-4097 avaUrlFor + setImgChain 平移） ----
// ava（会话 avatarPath）→ 原型 t_*.webp → MUGEN /api/portrait；onerror 退下一级
const TF_SLUG = {
  '林羽': 'linyu', '苏晚晴': 'suwanqing', '林悦': 'linyue', '老雷': 'laolei',
  '裁判': 'caipan', '赵大川': 'zhaodachuan', '陈阿姨': 'chenayi', '江浩': 'jianghao',
  '白术': 'baizhu', '甄选使': 'zhenxuanshi',
};
function tfAvatarUrl(name) {
  return TF_SLUG[name]
    ? 'md/curdesign/ai格斗设计/界面设计/prototype/assets/select/t_' + TF_SLUG[name] + '.webp' : null;
}
function mugPortraitUrl(charId) {
  const pack = usePackStore();
  const q = pack.curDir ? '?pack=' + encodeURIComponent(pack.curDir) : '';
  return '/api/portrait/' + encodeURIComponent(charId) + q;
}
// OSS 相对路径（/1/game/scene/<uuid>.webp）必须包 /api/role-avatar 代理——
// 直接 <img src> 会打到本站 404（旧 l.1668 rolePortraitUrl 口径）；data: 原样
function roleAvatarSrc(ava) {
  if (!ava) return null;
  if (/^data:image/i.test(ava)) return ava;
  return '/api/role-avatar/' + ava.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/') + '?v=3';
}
function avaChain(e) {
  return [roleAvatarSrc(e.ava), tfAvatarUrl(e.r), mugPortraitUrl(e.id)].filter(Boolean);
}
function figChain(e) {
  // 实体形象：站立立绘 → MUGEN 头像（旧 l.4456 setImgChain(fi,[stand,face])）
  const pack = usePackStore();
  const q = pack.curDir ? '?pack=' + encodeURIComponent(pack.curDir) : '';
  return ['/api/pose/' + encodeURIComponent(e.id) + q, mugPortraitUrl(e.id)];
}
async function faceErr(e, ev) {
  const img = ev.target;
  // 原生 APK：blob 解析完成前 src 是空的，error 事件不代表真的加载失败
  if (!img.getAttribute('src')) return;
  const chain = avaChain(e);
  const cur = img.dataset.ci ? Number(img.dataset.ci) : 0;
  const next = cur + 1;
  // 退级时必须异步等 resolveImgSrc 拿到 blob URL 再写 img.src；
  // 不能同步写 imgSrc.get()（原生解析前会返回 '' 把 DOM 写死成破图且不再触发重绘）
  if (next < chain.length) {
    img.dataset.ci = String(next);
    const u = await resolveImgSrc(chain[next]);
    if (u) img.src = u;
    else img.style.display = 'none';
  } else {
    img.style.display = 'none'; // 全挂：隐藏不破图（界面永不出现红叉）
  }
}
async function figErr(e, ev) {
  const img = ev.target;
  if (!img.getAttribute('src')) return;
  const chain = figChain(e);
  const cur = img.dataset.ci ? Number(img.dataset.ci) : 0;
  const next = cur + 1;
  if (next < chain.length) {
    img.dataset.ci = String(next);
    const u = await resolveImgSrc(chain[next]);
    if (u) img.src = u;
    else img.style.display = 'none';
  } else {
    img.style.display = 'none';
  }
}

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
  // ★ 关数走唯一口径 survStageNow（通道 → URL → 存档进度 → 1）：
  //   整页跳转进选人屏（结算「选人」/换人重打/重开 app）时通道已清空，回落存档进度
  //   而不是第 1 关（2026-12-05 用户实锤：赢了第二关点选人，被扔回第一关）
  const sStage = survStageNow();
  const sc = survCfg();
  return '对手' + (sStage > 1 ? ' · 第 ' + sStage + ' 关' : '') + (sc && sc.boss ? ' · ' + sc.boss.title : '（随机）');
});

// 生存进度条（旧 l.3925 renderSurvBar 平移）：生存模式显示「下一关：第 N 关 · 历史最佳 M 关 · 原编队 K 人」
const survBarText = computed(() => {
  if (!survival.value) return '';
  const { survProgress, survStoryName } = survProg;
  const rec = survProgress();
  const nm = (rec && rec.storyName) || survStoryName();
  if (!rec) return (nm ? '「' + nm + '」' : '') + '尚无生存进度 · 从第 1 关开始';
  const bits = [];
  if (nm) bits.push('「' + nm + '」');
  bits.push('下一关：第 ' + rec.stage + ' 关');
  if (rec.best) bits.push('历史最佳 ' + rec.best + ' 关');
  if (rec.team && rec.team.length) bits.push('原编队 ' + rec.team.length + ' 人');
  return bits.join(' · ');
});
// 进度记录变化时同步探针观测点（旧口径 window.__tfSurvProgress）
watch(survBarText, () => {
  try {
    const { survProgress } = survProg;
    window.__tfSurvProgress = survProgress();
  } catch (e) { /* 无进度 */ }
}, { immediate: true });
</script>

<template>
  <div id="select" :class="{ on: app.screen === 'select' }">
    <div class="arcade">
      <h1 id="sel-title">TOON·FIGHTING</h1>
      <div id="menuwrap">
        <button class="menubtn" id="btn-selmenu" @click.stop="toggleMenu">≡ 菜 单</button>
        <div class="menudd" id="selmenudd" :class="{ open: menuOpen }">
          <button id="menu-home" @click="onMenu('home')">🏠 回主界面</button>
          <button id="menu-story" @click="onMenu('story')">📖 切换故事</button>
          <button id="menu-bind" @click="onMenu('bind')">🔗 角色实体绑定</button>
          <button id="menu-direct" @click="onMenu('direct')">⚔ 直接开打</button>
          <button id="menu-settings" @click="onMenu('settings')">⚙ 系统设置</button>
        </div>
      </div>
      <div class="topbar">
        <button class="tb" :class="{ on: sel.mode === 'practice' }" data-m="practice" @click="onMenu('practice')">练 习</button>
        <button class="tb" :class="{ on: sel.mode === 'versus' }" data-m="versus" @click="onMenu('versus')">对 战</button>
        <button class="tb" :class="{ on: sel.mode === 'survival' }" data-m="survival" @click="onMenu('survival')">生 存</button>
        <span class="cnt" id="teamsz">人数
          <button class="chip" :class="{ on: sel.teamSize === 1 }" data-n="1" @click="sel.reset(sel.mode, 1)">1 人</button>
          <button class="chip" :class="{ on: sel.teamSize === 3 }" data-n="3" @click="sel.reset(sel.mode, 3)">3 人</button>
        </span>
        <button class="padtog" id="padtog" :class="{ on: padOn }">🎮 手柄</button>
      </div>
      <div class="stage">
        <aside class="panel p1" id="panelp1" :class="{ locked: sel.locked(1), active: !sel.locked(1), idle: sel.locked(1) }">
          <div class="phead"><span class="title"> 我方</span>
            <button class="swp" id="btn-swp" @click="rotateOrder(1)">⇄ 顺序</button></div>
          <div class="slots" id="p1slots">
            <div v-for="i in sel.teamSize" :key="'s1-' + i" class="slot" :class="{ on: slotOn(1, i - 1) }"
              :data-side="1" :data-idx="i - 1" @click="act(1, i - 1)">
              <span v-if="slotEntry(1, i - 1)" class="od">{{ i }}</span>
              <div class="th"><img v-if="slotEntry(1, i - 1)" :src="imgSrc.get(avaChain(slotEntry(1, i - 1))[0])" alt="" @error="faceErr(slotEntry(1, i - 1), $event)"><span v-else>?</span></div>
              <span class="lb">{{ slotEntry(1, i - 1) ? slotEntry(1, i - 1).r : 'P' + i + ' 空位' }}</span>
            </div>
          </div>
          <button class="okbtn" id="ok1" :class="sel.phase === 1 ? (sel.filled(1) ? '' : ' off') : 'cancel'"
            :disabled="sel.phase === 1 ? !sel.filled(1) : false" @click="lightPunch(1)">
            <b>{{ sel.phase === 1 ? '✔' : '↺' }}</b> {{ sel.phase === 1 ? '确定队员' : '取消确定' }}<i>轻腿</i>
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
            <span class="pgt">共 {{ sel.pool.length }} 个角色</span>
          </div>
          <div class="rozlist" id="kgrid">
            <button v-for="e in pageItems" :key="e.key" class="k" :class="{ sel: curKey === e.key }" :data-r="e.key" @click="pick(e.key)">
              <span v-if="sel.slots.p1.indexOf(e.key) >= 0" class="ord">{{ sel.slots.p1.indexOf(e.key) + 1 }}</span>
              <!-- 头像三级链（旧 l.4094-4097）：会话 avatarPath → 原型 t_*.webp → MUGEN /api/portrait -->
              <img class="face" :class="{ ava: !!avaChain(e).length }" :src="imgSrc.get(avaChain(e)[0])" alt="" @error="faceErr(e, $event)">
              <div class="fig"><img :src="imgSrc.get(figChain(e)[0])" alt="" @error="figErr(e, $event)"></div>
              <span class="nm">{{ e.r }}</span>
              <span class="sub"><em>{{ e.id }}</em></span>
            </button>
          </div>
        </main>
        <aside class="panel p2" id="panelp2" :class="{ sysrand: survival, locked: sel.locked(2), active: !sel.locked(2), idle: sel.locked(2) }">
          <div class="phead"><span class="title" id="p2cap">{{ p2cap }}</span>
            <button class="swp" id="btn-swp2" @click="rotateOrder(2)">⇄ 顺序</button></div>
          <div class="slots" id="p2slots">
            <div v-for="i in sel.teamSize" :key="'s2-' + i" class="slot" :class="{ on: slotOn(2, i - 1) }"
              :data-side="2" :data-idx="i - 1" @click="act(2, i - 1)">
              <span v-if="slotEntry(2, i - 1)" class="od">{{ i }}</span>
              <div class="th"><img v-if="slotEntry(2, i - 1)" :src="imgSrc.get(avaChain(slotEntry(2, i - 1))[0])" alt="" @error="faceErr(slotEntry(2, i - 1), $event)"><span v-else>?</span></div>
              <span class="lb">{{ slotEntry(2, i - 1) ? slotEntry(2, i - 1).r : 'P' + i + ' 空位' }}</span>
            </div>
          </div>
          <button class="okbtn" id="ok2" :class="sel.phase === 2 ? (sel.filled(2) ? '' : ' off') : 'cancel'"
            :disabled="sel.phase !== 2 || !sel.filled(2)" @click="lightPunch(2)">
            <b>{{ sel.phase === 2 ? '✔' : '·' }}</b> {{ sel.phase === 2 ? '确定队员' : (survival ? '对手由系统随机' : '等待我方确定') }}<i>轻腿</i>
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
        <!-- ★ 困难度 v3：生存模式也显示难度（困难系数要乘用户难度），并提示公式。
             ★ 2026-12-05：练习模式不显示——练习 P2 永远 ai=0（假人行为由战斗菜单
             假人区控制：站桩/跳跃/防守/自由攻击），显示一个不生效的难度是误导
             （曾因此被误报「练习站桩但 P2 攻击我」，实为引擎 AI 接管）。 -->
        <div class="diff" id="difficulty" v-if="sel.mode !== 'practice'"><b>难度</b>
          <select id="ai-sel" :value="String(st.battle.difficulty)"
            @change="st.battle.difficulty = Number($event.target.value); st.save()">
            <option value="1">简单(1)</option>
            <option value="3">一般(3)</option>
            <option value="6">困难(6)</option>
            <option value="8">地狱(8)</option>
          </select>
          <i v-if="survival" class="diff-tip" title="生存难度 = 关卡难度 × 困难系数(简单0.3/一般0.5/困难1/地狱1.5)">生存=关卡×系数</i>
        </div>
        <button id="btn-fight" :disabled="sel.phase !== 3" @click="onFight">{{ sel.phase === 3 ? '开 始' : '待 确 定' }}</button>
      </div>
      <div class="survbar" id="survbar" :class="{ on: survival }">
        <div class="sb-info">
          <span class="sb-tag">生存进度</span>
          <span class="sb-text" id="survbar-text">{{ survBarText || '—' }}</span>
        </div>
      </div>
    </div>
    <div class="toast" id="sel-toast" :class="{ on: !!toast }">{{ toast }}</div>
  </div>
</template>
