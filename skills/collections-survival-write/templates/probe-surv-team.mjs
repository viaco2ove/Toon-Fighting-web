// 生存模式编队/故事线回归探针（复制到 .cache/scripts/ 后改下方 PARAMS 再跑）
// 断言：3 人 turns / 敌方单人 / 敌方编队 / 开场白含关名 / auto 续关整队恢复+敌编队 / 引擎起帧
// 前置：node serve.cjs <PORT>   （本包已登记/装上；探针经 localStorage 选包）
// 用法：node probe-surv-team-<pack>.mjs <cdpPort> [http://localhost:PORT]
import { launchEdge, connect, sleep, killEdge } from './lib/cdp.mjs';

// ===== PARAMS（按包改这里）=====
const PACK_ID = '{{PACK_ID}}';                       // 资产集 id（pack.json）
const SINGLE_STAGE = { stage: 1, team: ['{{敌A}}'] };                       // 单人关
const TEAM_STAGE = { stage: 5, team: ['{{敌A}}', '{{敌B}}', '{{敌C}}'] };   // 多人关
const INTRO_KEYWORD = '{{第 1 关}}';                  // 单人关开场白必含关键词
const P1_TEAM = ['{{我方A}}', '{{我方B}}', '{{我方C}}'];  // auto 续关整队恢复
const AUTO_STAGE = { stage: 2, ai: 2 };              // auto 续关目标关（需配置 chars）
const PORT_BASE = 'http://localhost:8109';
// ===============================

const port = Number(process.argv[2] || 9596);
const BASE = process.argv[3] || PORT_BASE;
const profileDir = '.cache/edge-survteam-' + port;
const edge = await launchEdge({ cdpPort: port, profileDir, headless: true, url: 'about:blank' });
let s = null;
const A = [];
const ok = (name, cond, extra = '') => { A.push({ name, ok: !!cond, extra }); console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (extra ? '  ' + extra : '')); };
const at = (a, k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
const argvOf = async (s2) => JSON.parse(await s2.eval(`window.__tfArgv ? JSON.stringify(window.__tfArgv) : 'null'`));
const ids = (a, keys) => keys.map((k) => { const v = at(a, k); return v ? v.split('/')[1] : null; });
const waitSelect = async (s2) => {
  for (let i = 0; i < 30; i++) {
    const on = await s2.eval(`document.getElementById('select').classList.contains('on')`);
    if (on) break;
    await sleep(1000);
  }
};
const waitFrames = async (s2, min = 10) => {
  let f = 0;
  for (let i = 0; i < 40; i++) {
    await sleep(3000);
    f = Number(await s2.eval(`window.__ikemenEngineFrames || 0`)) || 0;
    if (f > min) break;
  }
  return f;
};
const pickAndFight = async (s2, three) => {
  if (three) await s2.eval(`document.querySelector('#teamsz .chip[data-n="3"]').click()`);
  await sleep(600);
  for (let i = 0; i < (three ? 3 : 1); i++) {
    await s2.eval(`document.querySelectorAll('#kgrid .k')[${i}].click()`);
    await sleep(500);
  }
  await s2.eval(`document.getElementById('ok1').click()`);
  await sleep(800);
  await s2.eval(`document.getElementById('btn-fight').click()`);
};
const gotoSelect = async (s2, url) => {
  await s2.goto(BASE + url);
  await sleep(2500);
  await waitSelect(s2);
};
try {
  await sleep(800);
  s = await connect(port);
  await s.goto(BASE + '/index.html');
  await sleep(1500);
  await s.eval(`localStorage.setItem('toonfight:pack-v1', '${PACK_ID}')`);
  await s.goto(BASE + '/index.html');
  await sleep(2500);

  // ① 单人关（非 auto，验开场白）：3 人开打 turns + 敌方单人
  await gotoSelect(s, `/index.html?mode=survival&stage=${SINGLE_STAGE.stage}`);
  await pickAndFight(s, true);
  const f1 = await waitFrames(s);
  for (let i = 0; i < 30; i++) {   // 等揭幕再读开场白（battleIntro 在 reveal 时跑）
    const revealed = await s.eval(`!document.getElementById('ready').classList.contains('on')`);
    if (revealed) break;
    await sleep(1000);
  }
  await sleep(2500);
  const a1 = await argvOf(s);
  ok('① turns 双方（tmode1/2 = 2）', at(a1, '-tmode1') === '2' && at(a1, '-tmode2') === '2',
    at(a1, '-tmode1') + '/' + at(a1, '-tmode2'));
  ok('① 我方三人依次上场（p1/p3/p5）', ids(a1, ['-p1', '-p3', '-p5']).every(Boolean), ids(a1, ['-p1', '-p3', '-p5']).join(','));
  const e1 = ids(a1, ['-p2', '-p4', '-p6']).filter(Boolean);
  ok(`① stage${SINGLE_STAGE.stage} 敌方单人 ${SINGLE_STAGE.team.join('+')}`, e1.join(',') === SINGLE_STAGE.team.join(','), e1.join(','));
  const speech = String(await s.eval(`(document.getElementById('speech')||{}).textContent || ''`));
  ok(`① 开场白含「${INTRO_KEYWORD}」`, speech.includes(INTRO_KEYWORD), 'speech="' + speech.slice(0, 60) + '"');
  ok('① 引擎起帧', f1 > 10, 'frames=' + f1);

  // ② 多人关：敌方编队
  await gotoSelect(s, `/index.html?mode=survival&stage=${TEAM_STAGE.stage}&ai=5`);
  await pickAndFight(s, false);
  await waitFrames(s);
  const a2 = await argvOf(s);
  const e2 = ids(a2, ['-p2', '-p4', '-p6']).filter(Boolean);
  ok(`② stage${TEAM_STAGE.stage} 敌方编队 ${TEAM_STAGE.team.join('+')}`, e2.join(',') === TEAM_STAGE.team.join(','), e2.join(','));
  ok('② tmode = turns', at(a2, '-tmode1') === '2' && at(a2, '-tmode2') === '2');

  // ③ auto 续关链：整队恢复 + 该关敌编队
  await s.goto(BASE + `/index.html?mode=survival&stage=${AUTO_STAGE.stage}&ai=${AUTO_STAGE.ai}&auto=1&p1=${P1_TEAM[0]}&p1a=${P1_TEAM[1]}&p1b=${P1_TEAM[2]}`);
  await sleep(2500);
  const f3 = await waitFrames(s);
  const a3 = await argvOf(s);
  const p1t = ids(a3, ['-p1', '-p3', '-p5']).filter(Boolean);
  const p2t = ids(a3, ['-p2', '-p4', '-p6']).filter(Boolean);
  ok('③ auto 续关：我方整队恢复', p1t.join(',') === P1_TEAM.join(','), p1t.join(','));
  const wantAuto = AUTO_STAGE.stage === SINGLE_STAGE.stage ? SINGLE_STAGE.team
    : (AUTO_STAGE.stage === TEAM_STAGE.stage ? TEAM_STAGE.team : null);
  if (wantAuto) {
    ok(`③ auto 续关：stage${AUTO_STAGE.stage} 敌编队`, p2t.join(',') === wantAuto.join(','), p2t.join(','));
  } else {
    ok(`③ auto 续关：stage${AUTO_STAGE.stage} 敌编队已按配置组队`, p2t.length >= 1, p2t.join(','));
  }
  ok('③ auto 续关：turns + 引擎起帧', at(a3, '-tmode1') === '2' && f3 > 10, 'frames=' + f3);
} finally {
  try { if (s) s.close(); } catch { }
  killEdge(edge, profileDir);
}
const nFail = A.filter((x) => !x.ok).length;
console.log(`\n${A.length - nFail}/${A.length} 通过`);
process.exit(nFail ? 1 : 0);
