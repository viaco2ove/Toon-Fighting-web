#!/usr/bin/env python3
# bsk 流程驱动骨架：focus + sync + click
#
# 用法：
#   from bsk_flow import Flow
#   f = Flow(session='mojd', tab_id='2109959235', win_handle='526432')
#   f.sync()
#   f.click(f.find('确定队员'), '确定队员')
#
# 三条核心规则（都是实测踩出来的）：
#   1. 每次操作前 focus_win() —— Agent Window 在后台 → 页面 1fps → 全超时
#   2. sync 返回 kind='unchanged' 时没有 observation.text → 复用缓存的 text，
#      ref 仍然有效，可以直接点
#   3. click 失败先 focus 再重试，不要盲目重放
import subprocess
import json
import time
import re


class Flow:
    def __init__(self, session, tab_id, win_handle, cmd='bsk'):
        self.S = session
        self.TAB = tab_id
        self.WIN = win_handle
        self.cmd = cmd
        self.ctx = None
        self.obs = None
        self.text = ''
        self._ps = r'''
Add-Type @"
using System; using System.Runtime.InteropServices;
public class WF { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); }
"@
[WF]::ShowWindow([IntPtr]{win}, 9) | Out-Null
[WF]::SetForegroundWindow([IntPtr]{win}) | Out-Null
'''.replace('{win}', win_handle)

    # ---------- 低层 ----------
    def _sh(self, args):
        r = subprocess.run(args, capture_output=True, text=True,
                           encoding='utf-8', errors='replace')
        out = r.stdout
        i = out.find('{')
        try:
            return (json.loads(out[i:]) if i >= 0 else None), (out + r.stderr)
        except Exception:
            return None, (out + r.stderr)

    def focus_win(self):
        """把 bsk Agent Window 激活到前台 —— 整套流程的总开关"""
        subprocess.run(['powershell', '-NoProfile', '-Command', self._ps],
                       capture_output=True, text=True)

    # ---------- 观察 ----------
    def sync(self, tries=6):
        for _ in range(tries):
            self.focus_win()
            time.sleep(0.5)
            d, raw = self._sh([self.cmd, 'cooperate', 'sync',
                                '--session', self.S, '--tab-id', self.TAB])
            if not d:
                time.sleep(1)
                continue
            self.ctx = d.get('context_id')
            self.obs = d.get('observation_id')
            obs = d.get('observation')
            if obs and obs.get('text'):
                self.text = obs['text']
                return d
            if d.get('kind') == 'unchanged' and self.text:
                return d          # unchanged：ref 仍有效，复用缓存 text
            time.sleep(1)
        return None

    def press(self, key='Enter'):
        """按键。⚠️ 必须带 --observation（sync 回复的**顶层** observation_id，
        不是 observation.observation_id），否则报 'needs an explicit current observation'。"""
        for _ in range(3):
            self.sync()
            r, raw = self._sh([self.cmd, 'press', key, '--session', self.S,
                                '--tab-id', self.TAB, '--context', self.ctx,
                                '--observation', self.obs])
            if self._ok(r, raw):
                print('  v press {}'.format(key))
                time.sleep(1.0)
                return True
            time.sleep(1.5)
        print('  x press {}: {}'.format(key, raw[:200]))
        return False

    def find(self, sub, nth=0):
        """按可见文本找 ref；nth=0 第一个匹配"""
        hits = []
        for line in self.text.split('\n'):
            if '@e' not in line or sub not in line:
                continue
            m = re.search(r'@e(\d+)', line)
            if m:
                hits.append('@e' + m.group(1))
        return hits[nth] if nth < len(hits) else None

    def has(self, sub):
        return sub in self.text

    # ---------- 动作 ----------
    def snapshot(self, tries=4):
        """bsk snapshot —— **每次拿全文用这个，别用 sync**。
        sync 在 kind='unchanged' 时不返回 observation.text；
        snapshot 每次都给完整 VOM 文本。"""
        for _ in range(tries):
            self.focus_win()
            time.sleep(0.4)
            r = subprocess.run([self.cmd, 'snapshot', '--session', self.S,
                                '--tab-id', self.TAB],
                               capture_output=True, text=True,
                               encoding='utf-8', errors='replace')
            if r.stdout and '@e' in r.stdout:
                self.text = r.stdout
                return self.text
            time.sleep(1)
        return None

    def html(self):
        """原始 HTML —— 用来验证 class 之类的真实状态"""
        r = subprocess.run([self.cmd, 'get-html', '--session', self.S,
                            '--tab-id', self.TAB],
                           capture_output=True, text=True,
                           encoding='utf-8', errors='replace')
        return r.stdout

    def close_pad(self):
        """关虚拟手柄 —— ⚠️ 必须关，否则手柄浮层(z-index:60)会盖住
        选人屏页脚的「✔ 确定队员」按钮，bsk 报 'pointer target is covered'。
        ⚠️ 不是选人屏顶栏那个「🎮 手柄」按钮，是悬浮的 #uitog。
        ⚠️ #uitog 是 **toggle**：手柄本来就关着时再点会打开 → 又盖住按钮。
        所以这里做成**幂等**：只在 class 里含 'on' 时才点。"""
        import re
        m = re.search(r'id="pad"[^>]*class="([^"]*)"', self.html())
        cls = m.group(1) if m else ''
        if 'on' not in cls.split():
            print('    手柄已是关闭状态，跳过')
            return True
        ok = self.click('#uitog', '关手柄')
        m = re.search(r'id="pad"[^>]*class="([^"]*)"', self.html())
        cls = m.group(1) if m else '?'
        print('    pad class =', cls, '(应不含 on)')
        return ok and 'on' not in cls.split()

    def _ok(self, r, raw):
        """bsk 成功时 stdout 为空（返回 null），失败时才输出 {"error": {...}} JSON。
        所以判定 = 「没有 error 字段」→ 成功。"""
        if r is None:
            # 可能成功（空输出）也可能失败（非 JSON 输出）——看有没有 error 关键字
            return 'error' not in raw.lower()
        if 'error' in r:
            return False
        act = r.get('action')
        if isinstance(act, dict) and 'error' in act:
            return False
        if isinstance(act, dict) and act.get('status') == 'ok':
            return True
        return 'error' not in raw.lower()

    def click(self, ref, label='', expect=None):
        if not ref:
            print('  x {}: ref not found'.format(label or ref))
            return False
        args = [self.cmd, 'click', ref, '--session', self.S,
                '--tab-id', self.TAB, '--context', self.ctx]
        if expect:
            args += ['--expect', json.dumps(expect, ensure_ascii=False)]
        for _ in range(3):
            self.sync()
            args[args.index('--context') + 1] = self.ctx
            r, raw = self._sh(args)
            if self._ok(r, raw):
                print('  v {}'.format(label or ref))
                time.sleep(1.5)
                self.sync()
                return True
            time.sleep(1.5)
        print('  x {}: {}'.format(label or ref, raw[:200]))
        return False

    def select(self, ref, value, label=''):
        args = [self.cmd, 'select', ref, '--value', str(value),
                '--session', self.S, '--tab-id', self.TAB, '--context', self.ctx]
        for _ in range(3):
            self.sync()
            args[args.index('--context') + 1] = self.ctx
            r, raw = self._sh(args)
            if self._ok(r, raw):
                print('  v {} = {}'.format(label or ref, value))
                time.sleep(1.0)
                self.sync()
                return True
            time.sleep(1.5)
        print('  x {}: {}'.format(label or ref, raw[:200]))
        return False

    def pick_and_fight(self, char_key='e:LinYu'):
        """选人屏一步到位：关手柄 → 选角色 → 确定队员 → 开 始。
        char_key 用 data-r 值（注意带 'e:' 前缀，如 'e:LinYu'）。
        ⚠️ 每步之后页面重排、ref 失效 → 必须重新 snapshot 取新 ref。
        ⚠️ 再点已选的角色会**取消选择**（pick 里 arr[i]===key → null）→ 先判重。"""
        self.snapshot()
        self.close_pad()
        self.snapshot()
        if '我方 1' in self.text:
            print('    已选过角色，跳过选人')
        else:
            self.click('button.k[data-r="{}"]'.format(char_key), '选角色')
            self.snapshot()
            picked = '我方 1' in self.text
            print('    选人生效?', picked)
            if not picked:
                print('    x 选人未生效，ok1 可能仍 disabled')
                return False
        self.snapshot()
        self.click(self.find('确定队员'), '确定队员')
        self.snapshot()
        ref = self.find('开 始')
        if not ref:
            print('    x 没找到「开 始」按钮')
            return False
        self.click(ref, '开 始')
        return True

    def dump(self, n=2500):
        print(self.text[:n])


# ---- 用法示例 ----
if __name__ == '__main__':
    import sys
    f = Flow(session=sys.argv[1] if len(sys.argv) > 1 else 'mojd',
             tab_id=sys.argv[2] if len(sys.argv) > 2 else '2109959235',
             win_handle=sys.argv[3] if len(sys.argv) > 3 else '526432')
    f.sync()
    f.dump()
