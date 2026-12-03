<script setup>
// 浮动帧数条（系统设置→个性化配置→帧数显示，[C6 帧率专项]）
// 双口径（口径依据 md/curdesign/ai格斗设计/性能优化/帧率优化.md §2.2）：
//   逻辑 = TF_TL 的 f= 帧号差分（引擎 tick 率 —— 游戏快慢的真相，仅战斗期有数据，
//          rs≠2 期间也继续打印所以 KO 定格/宣告期不断流）
//   画面 = rAF 回调计数（呈现可调度率，≤逻辑；菜单期 TF_TL 不打时作为唯一读数）
// 拖动/位置记忆复用悬浮球的 attachDrag 范式（toonfight:fpspos-v1，resize 不出界）。
// 显隐走 .on 类切换（全组件常驻原则，不用 v-if 杀探针）。
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { useSettingsStore } from '../stores/settings.js';
import { onTfSignal } from '../composables/useCombatBridge.js';
import { attachDrag } from '../composables/useFloatingBtns.js';

const st = useSettingsStore();
const POS_KEY = 'toonfight:fpspos-v1';

const shown = ref('--');   // 主数字：战斗期=逻辑帧率，其它=画面率
const sub = ref('');       // 小字：逻辑 x · 画面 y

let rafN = 0, rafLast = 0, rafRate = 0;
let rafId = 0, timer = 0;
let tlSamples = [];        // 最近 ~2s 的 {t, f}（f=引擎帧号）
let offTl = null;

const tickRaf = () => { rafN++; rafId = requestAnimationFrame(tickRaf); };

function sample() {
  const now = performance.now();
  // 画面率：1s 窗 rAF 增量
  rafRate = Math.round(rafN - rafLast);
  rafLast = rafN;
  // 逻辑率：最近 2s 窗内 TL 首尾差分（样本跨度 ≥0.5s 才算，抗 TL 打印抖动）
  tlSamples = tlSamples.filter((s) => now - s.t < 2000);
  let lg = null;
  if (tlSamples.length >= 2) {
    const a = tlSamples[0], b = tlSamples[tlSamples.length - 1];
    const dt = (b.t - a.t) / 1000;
    if (dt >= 0.5 && b.f >= a.f) lg = Math.round((b.f - a.f) / dt);
  }
  shown.value = lg == null ? String(rafRate) : String(lg);
  sub.value = '逻辑 ' + (lg == null ? '--' : lg) + ' · 画面 ' + rafRate;
}

onMounted(() => {
  const el = document.getElementById('fpsbar');
  if (el) {
    attachDrag(el, POS_KEY); // 无点按动作：轻点不做事，拖动才挪位置
    try {
      const p = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      if (p && p.l && p.t) { el.style.right = 'auto'; el.style.left = p.l; el.style.top = p.t; }
    } catch { /* 私密模式 */ }
  }
  offTl = onTfSignal('tl', (payload) => {
    const m = /f=(\d+)/.exec(payload || '');
    if (m) tlSamples.push({ t: performance.now(), f: Number(m[1]) });
  });
  rafId = requestAnimationFrame(tickRaf);
  timer = setInterval(sample, 1000);
  sample();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  clearInterval(timer);
  if (offTl) offTl();
});
</script>

<template>
  <div id="fpsbar" :class="{ on: st.fpsShow }" aria-label="帧数显示">
    <div class="big">{{ shown }}</div>
    <div class="sub">{{ sub }}</div>
  </div>
</template>

<style scoped>
/* 默认锚点在两颗悬浮球下方（#rotbtn 34% / #uitog 34%+56px），z-index 同族 96 */
#fpsbar{position:fixed;right:12px;top:calc(34% + 106px);z-index:96;display:none;flex-direction:column;
  align-items:center;gap:2px;padding:6px 10px;min-width:66px;border-radius:10px;cursor:grab;
  background:rgba(10,10,16,.6);border:1px solid rgba(255,255,255,.4);color:#ffe9e0;backdrop-filter:blur(3px);
  box-shadow:0 4px 14px rgba(0,0,0,.5);touch-action:none;user-select:none;-webkit-user-select:none;
  -webkit-tap-highlight-color:transparent;line-height:1.1}
#fpsbar.on{display:flex}
#fpsbar:active{cursor:grabbing}
#fpsbar .big{font-size:16px;font-weight:900;font-variant-numeric:tabular-nums;letter-spacing:.02em}
#fpsbar .sub{font-size:9px;color:#c9b98a;letter-spacing:.02em;white-space:nowrap}
</style>
