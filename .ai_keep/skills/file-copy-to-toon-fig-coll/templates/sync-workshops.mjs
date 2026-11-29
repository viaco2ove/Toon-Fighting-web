#!/usr/bin/env node
// workshops → Toon-Fighting-Collections/workshops 归档
// 复用 file-copy-to 的 plan()/run()，额外做单文件体积红线 + git 状态摘要（不自动提交）
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.resolve(HERE, '../../file-copy-to/templates/copy-to.mjs');
const { plan, run } = await import(`file://${ENGINE.replace(/\\/g, '/')}`);

const LIMIT_WARN = 50 * 1024 * 1024;
const LIMIT_HARD = 100 * 1024 * 1024;

const argv = new Set(process.argv.slice(2));
const dry = argv.has('--dry');
const verifyOnly = argv.has('--verify-only');
const allowDstExtra = argv.has('--allow-dst-extra');

// ① 定位双侧：<proj>/Toon-Fighting-web/.zcode/skills/<skill>/templates → 向上 4 层 = <proj>/Toon-Fighting-web
function resolveRoots() {
  const webRoot = process.env.TF_WEB_ROOT
    ? path.resolve(process.env.TF_WEB_ROOT)
    : path.resolve(HERE, '../../../..');
  const collRoot = process.env.TF_COLL_ROOT
    ? path.resolve(process.env.TF_COLL_ROOT)
    : path.join(path.dirname(webRoot), 'Toon-Fighting-Collections');
  return { webRoot, collRoot };
}

function out(obj) {
  console.log(JSON.stringify(obj, null, 2));
}

function gitSummary(collRoot) {
  if (!fs.existsSync(path.join(collRoot, '.git'))) return { git: false, note: '目标不是 git 仓库' };
  try {
    const raw = execFileSync('git', ['-C', collRoot, 'status', '--porcelain'], { encoding: 'utf8' });
    const lines = raw.split('\n').filter(Boolean);
    const added = lines.filter((l) => l.startsWith('??')).length;
    const modified = lines.filter((l) => /^ ?M/.test(l)).length;
    const deleted = lines.filter((l) => /^ ?D/.test(l)).length;
    return {
      git: true,
      untracked: added,
      modified,
      deleted,
      hint: '本脚本不提交。确认后再: git -C <coll> add workshops && git -C <coll> commit -m "chore: sync workshops"',
    };
  } catch (e) {
    return { git: true, error: String(e.message || e).slice(0, 200) };
  }
}

function ignoredCheck(collRoot) {
  try {
    execFileSync('git', ['-C', collRoot, 'check-ignore', '-q', 'workshops'], { stdio: 'ignore' });
    return { ignored: true, note: 'workshops 被 .gitignore 忽略：复制不会入库' };
  } catch {
    return { ignored: false };
  }
}

const { webRoot, collRoot } = resolveRoots();
const src = path.join(webRoot, 'workshops');
const dst = path.join(collRoot, 'workshops');

if (!fs.existsSync(src)) {
  out({ ok: false, code: 4, error: `源不存在: ${src}`, webRoot, collRoot });
  process.exit(4);
}
if (!fs.existsSync(collRoot)) {
  out({ ok: false, code: 4, error: `Collections 仓库不存在: ${collRoot}`, webRoot, collRoot });
  process.exit(4);
}

// ② 体检
const p = plan(src, dst);
const big = p.srcFiles.filter((f) => f.size > LIMIT_WARN);
const over = p.srcFiles.filter((f) => f.size > LIMIT_HARD);

if (over.length) {
  out({
    ok: false,
    code: 5,
    error: `存在 > 100 MiB 的文件，Collections 会拒绝这种提交，先挪走或改 LFS`,
    files: over.map((f) => ({ rel: f.rel, MiB: +(f.size / 1024 / 1024).toFixed(1) })),
  });
  process.exit(5);
}

const meta = {
  src,
  dst,
  srcFiles: p.srcFiles.length,
  dstFiles: p.dstFiles.length,
  toCopy: p.toCopy.length,
  toSkip: p.toSkip.length,
  dstOnlyCount: p.dstOnly.length,
  srcBytes: p.sizeBytes,
  srcMiB: +(p.sizeBytes / 1024 / 1024).toFixed(1),
  maxFile: { rel: p.maxFile.rel, MiB: +(p.maxFile.size / 1024 / 1024).toFixed(1) },
  sizeWarnings: big.map((f) => ({ rel: f.rel, MiB: +(f.size / 1024 / 1024).toFixed(1) })),
  gitignore: ignoredCheck(collRoot),
};

// ③④ 复制 + 核对
const r = run(src, dst, { dry, verifyOnly, allowDstExtra });
out({ ...r, ...meta, git: gitSummary(collRoot) });
if (!r.ok) process.exit(r.code || 3);
