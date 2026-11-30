// 设置面板标签映射（旧 index.html l.3154-3192 原样平移）
export const CODE2INI = (() => {
  const m = {
    Enter: 'RETURN', Escape: 'ESCAPE', Backspace: 'BACKSPACE', Tab: 'TAB', Space: 'SPACE',
    Quote: 'QUOTE', Comma: 'COMMA', Minus: 'MINUS', Period: 'PERIOD', Slash: 'SLASH',
    Semicolon: 'SEMICOLON', Equal: 'EQUALS', BracketLeft: 'LBRACKET', Backslash: 'BACKSLASH',
    BracketRight: 'RBRACKET', Backquote: 'BACKQUOTE', CapsLock: 'CAPSLOCK',
    PrintScreen: 'PRINTSCREEN', ScrollLock: 'SCROLLLOCK', Pause: 'PAUSE', Insert: 'INSERT',
    Home: 'HOME', PageUp: 'PAGEUP', Delete: 'DELETE', End: 'END', PageDown: 'PAGEDOWN',
    ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
    NumLock: 'NUMLOCKCLEAR', NumpadDivide: 'KP_DIVIDE', NumpadMultiply: 'KP_MULTIPLY',
    NumpadSubtract: 'KP_MINUS', NumpadAdd: 'KP_PLUS', NumpadEnter: 'KP_ENTER',
    NumpadDecimal: 'KP_PERIOD', NumpadEqual: 'KP_EQUALS', ContextMenu: 'MENU',
    ControlLeft: 'LCTRL', ShiftLeft: 'LSHIFT', AltLeft: 'LALT', MetaLeft: 'LGUI',
    ControlRight: 'RCTRL', ShiftRight: 'RSHIFT', AltRight: 'RALT', MetaRight: 'RGUI',
  };
  for (let i = 0; i <= 9; i++) m['Digit' + i] = String(i);
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') m['Key' + c] = c.toLowerCase();
  for (let i = 1; i <= 24; i++) m['F' + i] = 'F' + i;
  for (let i = 0; i <= 9; i++) m['Numpad' + i] = 'KP_' + i;
  return m;
})();

export function tokenLabel(t) {
  if (!t || t === 'Not used') return '—';
  const map = {
    UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→', RETURN: 'Enter', RSHIFT: '右Shift',
    LSHIFT: '左Shift', LCTRL: '左Ctrl', RCTRL: '右Ctrl', LALT: '左Alt', RALT: '右Alt',
    LGUI: '左Win', RGUI: '右Win', SPACE: '空格', BACKSPACE: '退格', TAB: 'Tab',
    CAPSLOCK: 'CapsLock', ESCAPE: 'Esc', SEMICOLON: ';', EQUALS: '=', LBRACKET: '[',
    RBRACKET: ']', BACKSLASH: '\\', BACKQUOTE: '`', QUOTE: "'", COMMA: ',', MINUS: '-',
    PERIOD: '.', SLASH: '/', NUMLOCKCLEAR: 'NumLock', KP_ENTER: '小键盘Enter',
    MENU: '菜单键', PRINTSCREEN: 'PrtSc', SCROLLLOCK: 'ScrollLock', PAUSE: 'Pause',
    INSERT: 'Insert', HOME: 'Home', PAGEUP: 'PgUp', DELETE: 'Del', END: 'End',
    PAGEDOWN: 'PgDn',
  };
  if (map[t]) return map[t];
  if (/^KP_/.test(t)) return '小键盘' + t.slice(3);
  if (/^[a-z]$/.test(t)) return t.toUpperCase();
  return t;
}
