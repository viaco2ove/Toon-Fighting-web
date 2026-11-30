// 资产集 store：对齐旧版 PACKS 对象（index.html l.1843）+ toonfight:pack-v1
// 字段结构与旧版一一对应，保证旧数据平滑续用
import { defineStore } from 'pinia';

const PACK_KEY = 'toonfight:pack-v1';

export const usePackStore = defineStore('pack', {
  state: () => ({
    /** 资产集列表（GET /api/assetpacks 的 packs） */
    list: [],
    /** 当前选中资产集（{dir, id, name, ...}） */
    cur: null,
    /** 当前包 mapping.json（charPool/stories 等） */
    mapping: null,
    /** 资产集 roster.json（角色条目：defCharacterAssets/roleType/profession） */
    roster: null,
    /** 会话绑定 {storyName, sessionId, worldId, packId, manual} */
    bound: null,
    /** 当前包入口 def 表 {charId: defPath}（/api/packs/:dir/files 的 defs） */
    packDefs: {},
    /** 当前包自带的可跑角色（/api/packs/:dir/files 的 pool） */
    packChars: [],
    /** 角色资产元信息 {charId: {profession, roleType, keyframeMode, ...}} */
    charMeta: {},
    /** VFS 里已挂载的包 dir（''=未挂载） */
    mounted: '',
    /** select.def 是否已按资产集注入过（防重复注入） */
    selectDefInjected: false,
    /** 待绑定目录 —— 旧版 pendingBind 语义保留 */
    pendingBind: null,
  }),
  getters: {
    /** 探针 window.__tfPackDir 的口径：当前包 dir 或 '' */
    curDir: (s) => (s.cur && s.cur.dir) || '',
  },
  actions: {
    async load() {
      let r = null;
      try { r = await fetch('/api/assetpacks', { signal: AbortSignal.timeout(8000) }).then((x) => x.json()); } catch { /* 纯本地模式 */ }
      this.list = (r && r.ok && Array.isArray(r.packs)) ? r.packs : [];
      return this.list;
    },
    async usePack(dir) {
      const p = this.list.find((x) => x.dir === dir) || null;
      this.cur = p;
      if (p) { try { localStorage.setItem(PACK_KEY, p.dir); } catch { /* 私密模式 */ } }
      return await this.mountPack(p.dir);
    },
    async mountPack(dir) {
      let r = null;
      try {
        r = await fetch('/api/packs/' + encodeURIComponent(dir) + '/files', { signal: AbortSignal.timeout(8000) }).then((x) => x.json());
      } catch { return { ok: false, error: '网络失败' }; }
      if (!r || !r.ok || !r.files) return { ok: false, error: (r && r.error) || '拿不到资产集清单' };
      try { globalThis.ikemenVfsMount('pack:' + dir, r.baseUrl, r.files); }
      catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
      this.mounted = dir;
      if (r.defs && typeof r.defs === 'object') this.packDefs = r.defs;
      if (Array.isArray(r.pool)) this.packChars = r.pool.slice();
      return { ok: true, count: Object.keys(r.files).length };
    },
  },
});
