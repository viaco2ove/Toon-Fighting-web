// 战斗层增强组合式函数：headav（TF_HEAD 悬浮头像）+ speech（打字机气泡）
// 旧 index.html l.6740-6869（headav）与 l.6285-6400（speech showSpeech）平移
import { onTfSignal } from './useCombatBridge.js';
import { useConnStore } from '../stores/conn.js';
import { useBattleStore } from '../stores/battle.js';
import { usePackStore } from '../stores/pack.js';
import { useSettingsStore } from '../stores/settings.js';
import { resolveImgSrc } from './useImgSrc.js';

// ---- headav：坐标包（游戏像素）→ CSS 像素换算（contain-fit） ----
// headPos 导出：combatCast（近程/弹道伤害判定）读引擎实时坐标用
export const headPos = { 1: null, 2: null };
const headCam = { zoom: 1, gw: 320, gh: 240 };
/** 游戏像素/米 与 胸口抬升（旧 l.5477-5478 口径，combatCast 判定用） */
export const PX_PER_M = 55;
export const CHEST_LIFT = 46;

/** 头像 URL 链（旧 l.6516 faceInfo 口径）：
 *  toonflow 故事角色 → /api/role-avatar（webp 动图）→ MUGEN /api/portrait（静态 png）
 *  OSS 相对路径必须包代理（直接 <img src> 打本站 404，2026-12-01 实锤）
 *  ★ 2026-12-01：按【实际开打的 charId】反查故事角色，不再按 roster 的 side 查
 *    （选人屏选的 P2 与故事预设的 P2 不是一回事，见 battleLayer.faceInfo 注释） */
export function faceSrcFor(side) {
  const conn = useConnStore();
  const battle = useBattleStore();
  const pack = usePackStore();
  const charId = side === 1 ? (battle.curP1 || '') : (battle.curP2 || '');
  const storyChars = (conn.roster && conn.roster.storyChars) || [];
  const c = storyChars.find((x) => x.charId === charId) || null;
  const roleMeta = c ? ((conn.storyRoles || []).find((r) => r.name === c.name) || c) : null;
  let src = null;
  if (roleMeta && roleMeta.avatarPath) {
    const ava = roleMeta.avatarPath;
    if (/^data:image/i.test(ava)) src = ava;
    else src = '/api/role-avatar/' + ava.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/') + '?v=3';
  }
  if (!src && charId) {
    const q = pack.curDir ? '?pack=' + encodeURIComponent(pack.curDir) : '';
    src = '/api/portrait/' + encodeURIComponent(charId) + q;
  }
  return src || '';
}

/** 引擎当前的游戏坐标尺寸（TF_HEAD 的 g= 包带来；首包之前是 320×240 默认值）。
 *  引擎血条头像覆盖层（useHudAvatar.js）换算血条布局坐标要用。 */
export function headGame() {
  return { gw: headCam.gw, gh: headCam.gh };
}

export function headScale() {
  const cv = document.getElementById('ikemen-canvas');
  if (!cv) return { sx: 1, sy: 1, ox: 0, oy: 0 };
  const r = cv.getBoundingClientRect();
  const engAspect = cv.width / cv.height;
  let w = r.width, h = r.height;
  if (r.width / r.height > engAspect) w = h * engAspect; else h = w / engAspect;
  return { sx: w / headCam.gw, sy: h / headCam.gh, ox: r.left + (r.width - w) / 2, oy: r.top + (r.height - h) / 2 };
}

/** TF_HEAD:g=<zoom>,<gameW>,<gameH>|1:<x>,<y>|2:<x>,<y>（每 4 帧一包） */
export function onHeadPos(payload) {
  if (window.__tfMatchSettled) return; // 结算后引擎还会吐包——别把摘掉的挂回来
  for (const part of String(payload).split('|')) {
    const g = /^g=([\d.]+),(\d+),(\d+)$/.exec(part.trim());
    if (g) {
      headCam.zoom = Math.max(0.01, parseFloat(g[1]) || 1);
      headCam.gw = Number(g[2]) || 320;
      headCam.gh = Number(g[3]) || 240;
      continue;
    }
    const m = /^(\d+):(-?[\d.]+),(-?[\d.]+)/.exec(part.trim());
    if (!m) continue;
    headPos[Number(m[1])] = { x: parseFloat(m[2]), y: parseFloat(m[3]) };
  }
  layoutHeadAvatars();
}

export function layoutHeadAvatars() {
  const el = document.getElementById('headav');
  if (!el) return;
  const st = useSettingsStore();
  if (st.battle.headAvatar === false) { el.classList.remove('on'); el.innerHTML = ''; return; }
  for (const side of [1, 2]) {
    const p = headPos[side];
    let node = el.querySelector('.ha[data-side="' + side + '"]');
    if (!p) { if (node) node.remove(); continue; }
    const sc = headScale();
    if (!node) {
      node = document.createElement('div');
      node.className = 'ha';
      node.dataset.side = String(side);
      node.innerHTML = '<div class="pic"><img alt="" onerror="this.remove()"></div>';
      el.appendChild(node);
    }
    node.style.left = Math.round(sc.ox + p.x * sc.sx) + 'px';
    node.style.top = Math.round(sc.oy + p.y * sc.sy - 102 * sc.sy) + 'px';
    const img = node.querySelector('img');
    const src = faceSrcFor(side);
    // 原生 APK：<img src="/api/..."> 不过 fetch 劫持 → 必须先解析成 blob URL
    if (src && (!img.src || !img.src.endsWith(src))) {
      resolveImgSrc(src).then((s) => {
        if (s && img.isConnected) img.src = s;
      });
    }
  }
  el.classList.add('on');
}

// ---- speech：打字机逐字气泡（旧 showSpeech 口径：side 1=P1 左 2=P2 右） ----
let speechTimer = 0;
export function showSpeech(side, text, stream) {
  const el = document.getElementById('speech');
  if (!el || !text) return;
  clearTimeout(speechTimer);
  const sideCls = side === 1 ? 'p1' : 'p2';
  const bub = document.createElement('div');
  bub.className = 'bubble ' + sideCls + ' on';
  el.appendChild(bub);
  if (stream) {
    // 打字机：55ms/字（旧口径）
    let i = 0;
    const tick = () => {
      i += 1;
      bub.textContent = text.slice(0, i);
      if (i < text.length) speechTimer = setTimeout(tick, 55);
      else speechTimer = setTimeout(() => bub.classList.remove('on'), 4000);
    };
    tick();
  } else {
    bub.textContent = text;
    speechTimer = setTimeout(() => bub.classList.remove('on'), 4000);
  }
  // 最多同时 2 条（旧版语义：新的顶掉最老的）
  while (el.children.length > 2) el.firstElementChild.remove();
}

/** 装配 headav 信号（App 挂载后调一次） */
export function installHeadAv() {
  onTfSignal('head', onHeadPos);
}
