// 资产集全量搓招清单生成：扫 chars/*/<id>.def → cmd 文件 → [Command] 全部指令（不做
// st 引用过滤），并统计 st 里 command="..." 的引用集合作 wired 标记。
// 用法: node .cache/scripts/gen-combat-move-list.mjs <资产集目录> [输出目录]
//   默认输出 <资产集目录>/combat-move-list/<charId>.json + _index.json
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] || 'workshops/toon-fighting-web/map_design/末世选择，从解析神明开始成神';
const outDir = process.argv[3] || path.join(base, 'combat-move-list');
const charsRoot = path.join(base, 'chars');
fs.mkdirSync(outDir, { recursive: true });

// 与 ff-decode.js parseCommands 同口径：[Command] 段（大小写不敏感）→ name/command/time
function parseCommands(text) {
  const out = [];
  const nameRe = /^\s*name\s*=\s*"?([^"\r\n;]+)"?\s*(?:;.*)?$/im;
  const cmdRe = /^\s*command\s*=\s*(.+?)\s*(?:;.*)?$/im;
  const timeRe = /^\s*time\s*=\s*(\d+)/im;
  const blocks = text.split(/^\s*\[Command\]\s*$/im).slice(1);
  for (const b of blocks) {
    const nm = nameRe.exec(b);
    const km = cmdRe.exec(b);
    if (!nm || !km) continue;
    out.push({
      name: nm[1].trim().replace(/^"|"$/g, ''),
      command: km[1].trim(),
      time: (() => { const t = timeRe.exec(b); return t ? Number(t[1]) : null; })(),
    });
  }
  return out;
}
// def 的 [Files]：cmd 与 st 列表（含 stcommon）
function parseDef(text) {
  const m = {};
  const files = /\[Files\]([\s\S]*?)(?:\n\[|$)/i.exec(text);
  if (files) {
    const cmd = /^\s*cmd\s*=\s*(.+?)\s*$/im.exec(files[1]);
    if (cmd) m.cmd = cmd[1].trim();
    m.st = [];
    for (const line of files[1].split(/\r?\n/)) {
      const st = /^\s*st(?:common)?\d*\s*=\s*(.+?)\s*$/im.exec(line);
      if (st && !/^common\d/i.test(st[1].trim())) m.st.push(st[1].trim());
      const stc = /^\s*stcommon\s*=\s*(.+?)\s*$/im.exec(line);
      if (stc) m.st.push(stc[1].trim());
    }
  }
  return m;
}

const list = fs.readdirSync(charsRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory()).map((d) => d.name).sort();
const chars = {};
let totalMoves = 0;
for (const id of list) {
  const dir = path.join(charsRoot, id);
  const defName = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.def'));
  if (!defName) continue;
  const meta = parseDef(fs.readFileSync(path.join(dir, defName), 'latin1'));
  if (!meta.cmd) continue;
  const cmdPath = path.join(dir, meta.cmd);
  if (!fs.existsSync(cmdPath)) continue;
  const all = parseCommands(fs.readFileSync(cmdPath, 'latin1'));
  // st 引用集合（只做标记，不过滤）
  const wired = new Set();
  for (const f of (meta.st || [])) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) continue;
    const t = fs.readFileSync(p, 'latin1');
    const re = /command\s*=\s*"([^"]+)"/gi;
    let m;
    while ((m = re.exec(t))) wired.add(m[1].trim().toLowerCase());
  }
  // wired 口径（实测定案）：st 引用 ∪ 多 token 带按钮的搓招序列（引擎内置触发；
  // 实测 ~D,DF,F,a 稳定出招 120×2 而 st 无引用）。裸键单 token 不算（实测无反应）。
  const isCmdWired = (c) => /[abcxyz]/i.test(c.command) && c.command.split(',').filter(Boolean).length >= 2;
  const moves = all.map((c) => ({
    name: c.name,
    command: c.command,
    time: c.time,
    wired: wired.has(c.name.toLowerCase()) || isCmdWired(c),
  }));
  // 有按钮的排前、接线排前，其余保持 cmd 原顺序的稳定排序
  const hasBtn = (c) => /[abcxyz]/i.test(c.command);
  moves.sort((a, b) => (Number(b.wired) - Number(a.wired)) || (Number(hasBtn(b)) - Number(hasBtn(a))));
  chars[id] = {
    def: defName,
    cmdFile: meta.cmd,
    total: all.length,
    wiredCount: [...wired].length,
    moves,
  };
  totalMoves += all.length;
  console.log(id.padEnd(14) + ' 指令 ' + String(all.length).padStart(3) + ' 条（引用名 ' + wired.size + '）cmd=' + meta.cmd);
}

const doc = {
  pack: path.basename(base),
  note: '资产集全量搓招清单：chars/*/<def> 的 cmd 文件 [Command] 段全部指令，不做 st 引用过滤。' +
    'wired=true = 该指令名被角色的 st 状态机引用（按了有反应）；false = 仅定义未接线。' +
    'command 语法：D/B/F/U=下/左/前(右)/上，DB/DF/UB/UF=斜向，~x=按住后松开，Ns=保持 N 帧，+ =同时按。',
  generated: new Date().toISOString().slice(0, 10),
  totalMoves,
  chars,
};
const indexPath = path.join(outDir, '_index.json');
fs.writeFileSync(indexPath, JSON.stringify(doc, null, 1), 'utf8');
// 每角色一个文件（键顺序同 _index.chars）
for (const [id, c] of Object.entries(chars)) {
  const fp = path.join(outDir, id + '.json');
  fs.writeFileSync(fp, JSON.stringify({ charId: id, ...c }, null, 1), 'utf8');
}
// 乱码校验
for (const f of [indexPath, ...Object.keys(chars).map((id) => path.join(outDir, id + '.json'))]) {
  if (fs.readFileSync(f, 'utf8').includes('\uFFFD')) { console.error('FAIL 输出存在乱码: ' + f); process.exit(1); }
}
console.log('\n写出 ' + outDir + '（_index.json + ' + Object.keys(chars).length + ' 个角色文件，共 ' + totalMoves + ' 条指令，UTF-8 校验通过）');
