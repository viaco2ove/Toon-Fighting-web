// MUGEN 角色动态效果（旧 index.html l.4114-4165 平移）：
// /api/anim 拉 AIR 动作 0 帧序列循环播放；手机离线走 FFDecode 本地解码兜底。
// 画布代际号（WeakMap）：每块 canvas 独立计数，换角色/重渲染后旧循环自动作废。
import { usePackStore } from '../stores/pack.js';

const animCache = new Map();   // charId → Promise<frames|null>
const animGen = new WeakMap(); // canvas → 播放代际

function packQuery() {
  const d = usePackStore().curDir;
  return d ? '?pack=' + encodeURIComponent(d) : '';
}

/** 手机离线兜底：webview 本地解 SFF+AIR（旧 l.1722 ffDecodeAnim） */
async function ffDecodeAnim(charId) {
  try {
    if (!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) || !window.FFDecode) return null;
    const a = await window.FFDecode.anim(usePackStore().curDir || '', charId, 0);
    return a && a.ok && a.frames && a.frames.length ? a : null;
  } catch (e) { return null; }
}

export function loadAnim(charId) {
  if (!animCache.has(charId)) {
    const p = fetch('/api/anim/' + encodeURIComponent(charId) + '/0' + packQuery())
      .then((r) => r.json())
      .then((j) => {
        if (j && j.ok) return j;
        // 失败不缓存：手机上 pack 是异步就绪的（usePack 完成前 packQuery 为空，
        // 请求 404）——缓存了 null 的话，pack 挂载好后也不会重试，动画永远空白
        animCache.delete(charId);
        return ffDecodeAnim(charId);
      })
      .catch(() => { animCache.delete(charId); return ffDecodeAnim(charId); });
    animCache.set(charId, p);
  }
  return animCache.get(charId);
}

/** 在 canvas 上循环播放站立动画；代际号不匹配时自动停。有帧时自己显示 canvas。 */
export async function playAnim(charId, canvas) {
  if (!canvas || !canvas.isConnected) return;
  const gen = (animGen.get(canvas) || 0) + 1;
  animGen.set(canvas, gen);
  const data = await loadAnim(charId);
  if (!data || !canvas.isConnected) return;
  canvas.style.display = 'block';
  canvas.width = data.w; canvas.height = data.h;
  const ctx = canvas.getContext('2d');
  const imgs = data.frames.map((f) => {
    const im = new Image();
    im.src = 'data:image/png;base64,' + f.png;
    return im;
  });
  await Promise.all(imgs.map((im) => im.decode().catch(() => {})));
  if (animGen.get(canvas) !== gen || !canvas.isConnected) return;
  let i = 0;
  const step = () => {
    if (animGen.get(canvas) !== gen || !canvas.isConnected) return;
    const fr = data.frames[i];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (imgs[i].complete && imgs[i].naturalWidth) ctx.drawImage(imgs[i], 0, 0);
    canvas.dataset.frame = String(i);
    i = (i + 1) % data.frames.length;
    setTimeout(step, Math.max(40, fr.ms));
  };
  step();
}
