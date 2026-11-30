// 生成 AI 难度 overlay 补丁（不改引擎源码，只产出副本）
//   patches/src__input.go  = 引擎 src/input.go 的副本，改两处：
//     ① 方向键抖动：随 level 递增（原来完全不看 level）
//     ② 按键频率  ：低难度大幅稀疏（原来只有 2 倍差）
//   patches/src__char.go   = 引擎 src/char.go 的副本，改一处：
//     ③ 作弊出招概率：随 level 拉开（原来 level1 1.5% → level8 11.1%）
//
// 路径来自 tools/ikemen-go-web/.env：
//   ENGINE / source_dir = 引擎源码仓；replaced_with = 补丁输出目录
const fs = require('fs');
const path = require('path');
const cfg = require('./env.cjs');

const ENGINE = cfg.SOURCE_DIR;
const OUT = cfg.PATCHES_DIR;
if (!fs.existsSync(ENGINE)) {
  console.error('✗ 引擎源码目录不存在：' + ENGINE + '（检查 .env 的 source_dir）');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
console.log('引擎源码：' + ENGINE);
console.log('补丁输出：' + OUT);

function patch(file, edits) {
  const src = path.join(ENGINE, 'src', file);
  let s = fs.readFileSync(src, 'utf8');
  for (const [oldLine, newText] of edits) {
    if (!s.includes(oldLine)) {
      console.error('ANCHOR NOT FOUND in ' + file + ': ' + oldLine);
      process.exit(1);
    }
    s = s.replace(oldLine, newText);
  }
  const dst = path.join(OUT, 'src__' + file);
  fs.writeFileSync(dst, s);
  console.log('wrote ' + path.basename(dst) + '  (' + s.length + ' bytes)');
}

// ---- input.go ----
patch('input.go', [
  [
    '\tvar chance, time int32 = 15, 60',
    '\t// [overlay] AI 难度定制①：方向键抖动随难度递减（原版固定 15/60，完全不看 level）\r\n' +
    '\t// level1 → 1/7 概率、方向按住 35 帧（几乎不晃）；level8 → 1/17、70 帧（≈原值 15/60）\r\n' +
    '\tvar chance, time int32 = int32(6.0+1.4*float64(level)), int32(30+5*float64(level))',
  ],
  [
    '\tchance, time = int32((-11.25*level+165)*7), 30',
    '\t// [overlay] AI 难度定制②：按键频率按难度拉开（原版 level1→level8 只有 2 倍差）\r\n' +
    '\t// level1 约 3.6x 稀疏（1076→3713 帧）；level8 保持原值 525\r\n' +
    '\tchance, time = int32((165.0-11.25*float64(level))*(1.0+0.35*float64(8.0-float64(level)))*7), 30',
  ],
]);

// ---- char.go：作弊出招概率 ----
patch('char.go', [
  [
    'if sys.roundState() == 2 && RandF32(0, sys.aiLevel[i]/2+32) > 32 { // TODO: Balance AI scaling',
    '// [overlay] AI 难度定制③：作弊出招概率随难度拉开\r\n' +
    '\t\t\t\t// 原版 P = (level/2+32-32)/(level/2+32) → level1 仅 1.5%、level8 11.1%（差异太小）\r\n' +
    '\t\t\t\t// 改后：level1 ≈ 8.6%（几乎不作弊）、level8 ≈ 42.9%\r\n' +
    '\t\t\t\tif sys.roundState() == 2 && RandF32(0, 32.0+sys.aiLevel[i]*3.0) > 32 {',
  ],
]);
console.log('done');
