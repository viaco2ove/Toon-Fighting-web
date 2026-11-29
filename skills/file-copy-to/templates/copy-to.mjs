#!/usr/bin/env node
// file-copy-to 引擎：增量合并复制 + 目标独有文件体检 + 复制后逐文件核对
// 用法见 SKILL.md。默认只加不删；目标有独有文件时 blocked(exit 2)。
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flags = {
  dry: args.includes('--dry'),
  verifyOnly: args.includes('--verify-only'),
  allowDstExtra: args.includes('--allow-dst-extra'),
  quiet: args.includes('--quiet'),
};
const positional = args.filter((a) => !a.startsWith('--'));

function fail(code, msg, extra = {}) {
  console.log(JSON.stringify({ ok: false, code, error: msg, ...extra }, null, 2));
  process.exit(code);
}

function walk(root) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    const abs = path.join(root, rel);
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const r = rel ? path.join(rel, e.name) : e.name;
      if (e.isDirectory()) stack.push(r);
      else if (e.isFile()) {
        const st = fs.statSync(path.join(root, r));
        out.push({ rel: r, key: r.toLowerCase(), size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  }
  return out;
}

/** 只读体检：不落盘 */
export function plan(src, dst) {
  const s = path.resolve(src);
  const d = path.resolve(dst);
  if (!fs.existsSync(s)) return { error: `源不存在: ${s}`, src: s, dst: d };
  const srcFiles = walk(s);
  const dstFiles = fs.existsSync(d) ? walk(d) : [];
  const srcKeys = new Map(srcFiles.map((f) => [f.key, f]));
  const dstOnly = dstFiles.filter((f) => !srcKeys.has(f.key));
  const toCopy = [];
  const toSkip = [];
  for (const f of srcFiles) {
    const hit = dstFiles.find((x) => x.key === f.key);
    // 大小相同且 mtime 差 < 2s 视为已是最新（同 robocopy 默认口径）
    const same = hit && hit.size === f.size && Math.abs(hit.mtimeMs - f.mtimeMs) < 2000;
    (same ? toSkip : toCopy).push(f);
  }
  const sizeBytes = srcFiles.reduce((a, f) => a + f.size, 0);
  const maxFile = srcFiles.reduce((a, f) => (f.size > a.size ? f : a), { rel: '', size: 0 });
  return {
    src: s,
    dst: d,
    srcExists: true,
    dstExists: fs.existsSync(d),
    srcFiles,
    dstFiles,
    dstOnly,
    toCopy,
    toSkip,
    sizeBytes,
    maxFile,
  };
}

/** 执行复制 + 核对 */
export function run(src, dst, opts = {}) {
  const p = plan(src, dst);
  if (p.error) return { ok: false, code: 4, error: p.error };
  if (p.dstOnly.length && !opts.allowDstExtra) {
    return {
      ok: false,
      code: 2,
      error: '目标存在源里没有的文件，默认不删除也不覆盖，已拦下',
      src: p.src,
      dst: p.dst,
      dstOnlyCount: p.dstOnly.length,
      dstOnlySample: p.dstOnly.slice(0, 10).map((f) => f.rel),
      srcFiles: p.srcFiles.length,
      dstFiles: p.dstFiles.length,
    };
  }
  if (opts.dry || opts.verifyOnly) {
    return {
      ok: true,
      mode: opts.verifyOnly ? 'verify-only' : 'dry',
      src: p.src,
      dst: p.dst,
      srcFiles: p.srcFiles.length,
      dstFiles: p.dstFiles.length,
      wouldCopy: p.toCopy.length,
      wouldSkip: p.toSkip.length,
      dstOnlyCount: p.dstOnly.length,
      sizeBytes: p.sizeBytes,
      maxFile: p.maxFile,
    };
  }
  let copied = 0;
  let failed = 0;
  const failedList = [];
  fs.mkdirSync(p.dst, { recursive: true });
  for (const f of p.toCopy) {
    const from = path.join(p.src, f.rel);
    const to = path.join(p.dst, f.rel);
    try {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
      fs.utimesSync(to, new Date(), new Date(f.mtimeMs));
      copied++;
    } catch (e) {
      failed++;
      if (failedList.length < 10) failedList.push(`${f.rel}: ${e.message}`);
    }
  }
  // ⑤ 核对
  const after = walk(p.dst);
  const afterKeys = new Set(after.map((f) => f.key));
  const missing = p.srcFiles.filter((f) => !afterKeys.has(f.key));
  const wrongSize = p.srcFiles.filter((f) => {
    const hit = after.find((x) => x.key === f.key);
    return hit && hit.size !== f.size;
  });
  const ok = missing.length === 0 && wrongSize.length === 0 && failed === 0;
  return {
    ok,
    code: ok ? 0 : 3,
    src: p.src,
    dst: p.dst,
    srcFiles: p.srcFiles.length,
    dstFiles: after.length,
    copied,
    skipped: p.toSkip.length,
    failed,
    failedList,
    missingCount: missing.length,
    missingSample: missing.slice(0, 10).map((f) => f.rel),
    wrongSizeCount: wrongSize.length,
    dstOnlyCount: p.dstOnly.length,
    sizeBytes: p.sizeBytes,
    dstSizeBytes: after.reduce((a, f) => a + f.size, 0),
  };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('copy-to.mjs')) {
  if (positional.length < 2) fail(4, '用法: node copy-to.mjs <src> <dst> [--dry|--verify-only|--allow-dst-extra]');
  const r = run(positional[0], positional[1], flags);
  console.log(JSON.stringify(r, null, 2));
  if (!r.ok) process.exit(r.code || 3);
}
