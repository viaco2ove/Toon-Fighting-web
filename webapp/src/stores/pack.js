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
    /** 全部资产集的角色列表 { dir: [charId...] }（/api/assetpacks 的 packChars） */
    packCharsByDir: {},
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
      // 角色资产元信息 char.json（charMeta）：职业 / roleType / 关键帧模式 / **genericSkills 泛技能**
      // —— 服务端随资产集列表一起下发（旧 l.1892 PACKS.charMeta = r.charMeta）。
      // 漏了这一段 → genericMovesFor 永远空 → 泛技能条永远不出（2026-12-01 实锤）。
      if (r && r.charMeta && typeof r.charMeta === 'object') this.charMeta = r.charMeta;
      // 每个资产集自带的可跑角色：服务端给的是 { dir: [charId...] } 映射，
      // 而本 store 的 packChars 语义是【当前包的】角色数组 —— 只在切包时取对应那份
      if (r && r.packChars && typeof r.packChars === 'object') this.packCharsByDir = r.packChars;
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
      // baseUrl 根绝对化：服务端给的是 './workshops/...'（页面相对路径），
      // 旧版页面在根路径没问题，Vue 版页面在 /dist/ 下会解析成 /dist/workshops/ → 404。
      // 根绝对化对两宿主都安全：PC=仓库根直出；手机 capacitorShim 的正则
      // 对 /packs/ 前缀同样重写到 MCP 服务。
      const base = String(r.baseUrl || '');
      const absBase = (/^https?:/i.test(base) || base.startsWith('/')) ? base : '/' + base.replace(/^\.\//, '');
      try { globalThis.ikemenVfsMount('pack:' + dir, absBase, r.files); }
      catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
      this.mounted = dir;
      if (r.defs && typeof r.defs === 'object') this.packDefs = r.defs;
      if (Array.isArray(r.pool)) this.packChars = r.pool.slice();
      // mapping.json / roster.json（旧 l.1988-1992 口径）：旁白（versus 段）、
      // charPool、roster 职业条目都从这里来 —— 迁移漏项（2026-12-01 实锤：
      // mapping 永远 null → 泛技能/旁白/绑定职业标签全部退化）
      try {
        const m = await fetch('/api/packs/' + encodeURIComponent(dir), { signal: AbortSignal.timeout(8000) }).then((x) => x.json());
        const meta = m && m.ok ? m.meta : null;
        this.mapping = meta && meta.mapping ? meta.mapping : null;
        this.roster = meta && meta.roster ? meta.roster : null;
      } catch { this.mapping = null; this.roster = null; }
      return { ok: true, count: Object.keys(r.files).length };
    },
  },
});
