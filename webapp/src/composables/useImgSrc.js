// img.src 解析（原生 APK 专用）—— 旧 index.html l.1687-1760 平移。
//
// 背景：APK 的 webview 里没有同源 API 服务端，<img src="/api/portrait/xxx"> 这种
// 相对 src **不会经过 capacitorShim 的 fetch 劫持**（劫持只改 window.fetch），
// 直接打到 Capacitor 内置 server → 必然 404 → 所有头像/立绘退化成空白。
// 旧版的解法：先 fetch（走劫持 → 原生 MCP 7073）拿 blob，再 createObjectURL
// 赋给 img.src；PC 浏览器直通（不走这一层）。
//
// 这里还带离线兜底：原生服务解不出时，用 ff-decode.js 在 webview 里直接解
// 角色包的 SFF/AIR 出头像与立绘（不依赖 PC 在线）。
import { ref, reactive } from 'vue';

const IS_NATIVE = !!(typeof window !== 'undefined'
  && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

/** src → blob/objectURL 缓存（内存层，会话内有效） */
const IMG_OBJ_URLS = new Map();

// ---- IndexedDB 持久缓存层（2026-12-02 性能优化 B2）----
// 内存 Map 一 reload 就丢；IDB 层让 blob 跨会话存活：二次进选人屏头像秒出，
// ff-decode 的 SFF 离线解码结果也能持久化（真机价值最大——不再重复解 8~10MB 原图）。
// 更新机制：缓存版本（ver）在「选择故事」时 bump 一次（pickSession 调
// bumpImgCacheVer），此后所有记录按 ver 校验——切故事/换包后第一次访问重解析
// 覆盖写入新 ver（即「选故事时更新一次」），同会话内保持命中。
const IDB_NAME = 'toonfight-imgcache';
const IDB_STORE = 'imgs';
const VER_KEY = 'toonfight:imgcache-ver';
let CACHE_VER = '';
try { CACHE_VER = localStorage.getItem(VER_KEY) || ''; } catch { /* 私密模式 */ }

let _idbPromise = null;
function idb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('no idb'));
  if (!_idbPromise) {
    _idbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(IDB_STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('idb open 失败'));
    });
    _idbPromise.catch(() => { _idbPromise = null; }); // 失败允许下次重试
  }
  return _idbPromise;
}
async function idbGet(src) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(src);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(src, blob) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put({ ver: CACHE_VER, blob }, src);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** 缓存版本 bump（选故事/切包时调）：内存层立即失效，IDB 层按 ver 惰性失效 */
export function bumpImgCacheVer(v) {
  const nv = String(v || '');
  if (nv === CACHE_VER) return;
  CACHE_VER = nv;
  try { localStorage.setItem(VER_KEY, nv); } catch { /* 私密模式 */ }
  // 内存层里的旧 blob URL 一并作废（资产可能已更新，不能继续显示旧图）
  IMG_OBJ_URLS.clear();
  for (const k of Object.keys(SRC_CACHE)) delete SRC_CACHE[k];
  PENDING.clear();
}

/** dataURL/objectURL → Blob（把 ff-decode 兜底产物也纳入持久缓存） */
async function blobOfUrl(u) {
  try { const r = await fetch(u); return await r.blob(); } catch { return null; }
}

/** 离线兜底：从 /api/portrait|/api/pose 的 URL 反解 (pack, charId)，本地解码 */
async function ffDecodeImg(src) {
  if (!window.FFDecode) return null;
  const m = /^(?:\.\/|\/)?api\/(portrait|pose)\/([^/?]+)(?:\?(.*))?$/.exec(src);
  if (!m) return null;
  const charId = decodeURIComponent(m[2]);
  const pack = new URLSearchParams(m[3] || '').get('pack') || '';
  try {
    if (m[1] === 'pose') {
      const a = await window.FFDecode.anim(pack, charId, 0);
      if (a && a.ok && a.frames && a.frames.length) return 'data:image/png;base64,' + a.frames[0].png;
    }
    const r = await window.FFDecode.portrait(pack, charId);
    return r && r.url;
  } catch (e) { return null; }
}

/** 需要走 blob 通道的路径前缀（与 fetch 劫持保持一致） */
const NEEDS_BLOB = /^(?:\.\/|\/)?(?:api\/|packs\/)/;

/**
 * 解析 img 真正要用的 src。
 * 缓存三级（2026-12-02 B2）：内存 Map → IndexedDB（ver 校验）→ 现场解析
 * - PC 浏览器：原样返回（不走任何缓存层）
 * - 原生 APK：内存命中 → IDB 命中（同 ver）→ fetch/ff-decode 解析后写回两级缓存
 */
export async function resolveImgSrc(src) {
  if (!src || !IS_NATIVE || !NEEDS_BLOB.test(src)) return src;
  const hit = IMG_OBJ_URLS.get(src);
  if (hit) return hit;
  // ① IDB 持久缓存：命中且版本一致 → 重建 objectURL（blob 在 IDB 里活着）
  try {
    const rec = await idbGet(src);
    if (rec && rec.blob && rec.ver === CACHE_VER) {
      const u = URL.createObjectURL(rec.blob);
      IMG_OBJ_URLS.set(src, u);
      return u;
    }
  } catch { /* IDB 不可用（隐私模式/老 WebView），继续现场解析 */ }
  let u = null;
  let idbBlob = null;
  try {
    const r = await fetch(src);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    idbBlob = await r.blob();
    u = URL.createObjectURL(idbBlob);
  } catch (e) {
    // 原生服务解不出（包里没有 avatar/*.png、PC 端 serve.cjs 不在线）→ webview 本地解码兜底
    u = await ffDecodeImg(src);
    if (u) idbBlob = await blobOfUrl(u); // dataURL/objectURL → Blob，也纳入持久缓存
  }
  if (u) {
    IMG_OBJ_URLS.set(src, u);
    if (idbBlob) { try { idbPut(src, idbBlob); } catch { /* 持久化失败不影响本次显示 */ } }
  }
  return u || src;
}

/** Vue 组合式：返回一个 ref，模板上绑到 <img :src>，自动完成原生 blob 解析 */
export function useImgSrc(srcGetter) {
  const resolved = ref('');
  let last = null;
  const apply = async (src) => {
    if (src === last) return;
    last = src;
    resolved.value = '';
    if (!src) return;
    const s = await resolveImgSrc(src);
    if (last === src) resolved.value = s;   // 期间换了源就不写回
  };
  if (srcGetter && typeof srcGetter === 'function') {
    apply(srcGetter());
  } else {
    apply(srcGetter);
  }
  return { resolved, apply };
}

/**
 * 响应式 src 缓存表：给「多张图、src 随状态变」的场景用。
 *   const imgSrc = useImgSrcMap();
 *   <img :src="imgSrc.get(avaChain(e)[0])">
 * 原生环境下第一次取到的是同步的原 src（PC 直通），随后异步换成 blob URL。
 */
const SRC_CACHE = reactive({});   // key(原 src) → 解析后的 src
const PENDING = new Set();

export function useImgSrcMap() {
  // 预热：把一批 src 丢进去解析
  const warm = (list) => {
    for (const src of list || []) {
      if (!src || SRC_CACHE[src] || PENDING.has(src)) continue;
      PENDING.add(src);
      resolveImgSrc(src).then((s) => {
        PENDING.delete(src);
        if (s) SRC_CACHE[src] = s;
      });
    }
  };
  const get = (src) => {
    if (!src) return '';
    if (SRC_CACHE[src]) return SRC_CACHE[src];
    if (!PENDING.has(src)) {
      PENDING.add(src);
      resolveImgSrc(src).then((s) => {
        PENDING.delete(src);
        if (s) SRC_CACHE[src] = s;
      });
    }
    // 原生 APK：解析完成前先不给 src。
    // 给原 src 会立刻打到 Capacitor 内置 server → 404 → <img> 触发 error →
    // 组件的 onerror 回退逻辑把图 display:none 隐藏了；等 blob URL 换上时图已经是隐藏态，
    // 头像就永远不显示（2026-12-01 真机实锤）。
    if (IS_NATIVE) return '';
    // PC 浏览器：原 src 直接可用，同步返回
    return src;
  };
  return { get, warm, cache: SRC_CACHE };
}

/** 批量处理 DOM 里的 img[data-src]（旧版 setImgChain 的 Vue 版入口） */
export async function hydrateImgSrcs(root) {
  if (!root) return;
  for (const img of root.querySelectorAll('img[data-src]')) {
    const real = await resolveImgSrc(img.getAttribute('data-src'));
    if (img.isConnected) img.src = real;
  }
}

/** 探针观测点：当前是否原生环境 + 已缓存的 blob 数 */
if (typeof window !== 'undefined') {
  window.__tfImgSrc = () => ({ native: IS_NATIVE, cached: IMG_OBJ_URLS.size });
}
