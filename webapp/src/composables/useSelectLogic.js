// 选人屏交互逻辑（旧 index.html l.4034-4730 平移）：
// POOL 构建 / pick / phase 两段式 / resolveSlots —— 口径原样，DOM 输出接口不变
import { useSelectStore, PAGE_SIZE } from '../stores/select.js';
import { usePackStore } from '../stores/pack.js';
import { useConnStore } from '../stores/conn.js';
import { survEnemies } from './survival.js';

/** MUGEN 实体中文名表（旧版 MUGEN 常量；骨架期先放兜底 5 角色） */
export const MUGEN = {
  Lin: { cn: '林', tag: '拳法', style: '连击' },
  Hinako: { cn: '雏子', tag: '相扑', style: '压制' },
  "K'": { cn: "K'", tag: '火焰', style: '速攻' },
  Rugal2nd: { cn: '卢卡尔', tag: '气功', style: '力量' },
  Leona: { cn: '莉安娜', tag: '军人', style: '均衡' },
};

const STAND_SLUG = { Lin: 'lin', Hinako: 'hinako', "K'": 'k', Rugal2nd: 'rugal', Leona: 'leona' };

/** 构建 POOL：故事角色优先（roleType=player 排前），否则本地角色表 */
export function buildPool() {
  const sel = useSelectStore();
  const conn = useConnStore();
  const pack = usePackStore();
  const chars = (conn.roster && conn.roster.storyChars) || [];
  if (chars.length) {
    const ordered = chars.slice().sort((a, b) => {
      const pa = a.roleType === 'player' ? 0 : 1, pb = b.roleType === 'player' ? 0 : 1;
      return pa - pb;
    });
    sel.pool = ordered.map((c) => ({
      key: 'n:' + c.name, r: c.name, id: c.charId,
      job: c.profession || '', desc: c.description || '',
      ava: c.avatarPath || null, player: c.roleType === 'player',
      kf: c.keyframeMode || 'none',
      // ★ 2026-12-01：带上故事里的 side/p1p2 归属 —— 选人屏默认预填与
      //   facebar 展示都靠它对齐（战斗里 P2 与选人屏选的不一致，见 battleLayer.faceInfo）
      side: c.side || '', storyName: c.name,
    }));
  } else {
    sel.pool = packCharPool().map((id) => {
      const m = MUGEN[id] || { cn: id, tag: '', style: '' };
      const meta = pack.charMeta[id];
      return { key: 'e:' + id, r: (meta && meta.displayName) || m.cn, id,
               job: (meta && meta.profession) || m.tag || '',
               desc: (meta && meta.description) || m.style || '', ava: null,
               player: (meta && meta.roleType) === 'player',
               kf: 'none' };
    }).sort((a, b) => (a.player ? 0 : 1) - (b.player ? 0 : 1));
  }
}

/** 当前可用角色池：资产集自带（主）→ mapping 声明 → 兜底 */
export function packCharPool() {
  const pack = usePackStore();
  if (pack.packChars && pack.packChars.length) return pack.packChars.slice();
  const declared = pack.mapping && Array.isArray(pack.mapping.charPool) ? pack.mapping.charPool : [];
  return declared.length ? declared.slice() : FALLBACK_CHARS.slice();
}

export const FALLBACK_CHARS = ['Lin', 'Hinako', "K'", 'Rugal2nd', 'Leona'];

export function poolByKey(k) {
  const sel = useSelectStore();
  return (k && k !== '?') ? sel.pool.find((e) => e.key === k) || null : null;
}

/** 选人结果 → 引擎实体 id 列表（'?'→随机兜底） */
export function resolveSlots() {
  const sel = useSelectStore();
  const out = { p1: [], p2: [] };
  for (const side of ['p1', 'p2']) {
    const n = sel.mode === 'survival' && side === 'p2' ? 1 : sel.teamSize;
    for (let i = 0; i < n; i++) {
      const k = sel.slots[side][i];
      if (!k) continue;
      const e = poolByKey(k);
      out[side].push(e ? e.id : randomCharId());
    }
  }
  // 生存模式 P2 = survival.json 敌方编队（1~3 人，依次上场）——旧 l.4708。
  // 漏了这行 argv 里就没有 -p2，引擎秒退（选人屏路径 fightReady=false 的实锤根因）
  if (sel.mode === 'survival') out.p2 = survEnemies(out.p1).map((e) => e.id);
  if (!out.p1.length) out.p1 = ['Lin'];
  if (!out.p2.length && sel.mode !== 'survival') out.p2 = ['Hinako'];
  return out;
}

function randomCharId() {
  const pool = packCharPool();
  return pool[Math.floor(Math.random() * pool.length)] || 'Lin';
}
