// 键盘输入：可配置按键 -> 位掩码。本地预测 + 发送至服务器。
import { BTN, ACTIONS, codeToBit } from '../shared/consts.js';

const LS_KEY = 'wulin_bindings_v1';

export class InputManager {
  constructor(onKey) {
    this.bindings = this.load();
    this.state = 0;
    this.onKey = onKey;
    this.listening = null;
    window.addEventListener('keydown', e => this.down(e));
    window.addEventListener('keyup', e => this.up(e));
    window.addEventListener('blur', () => { this.state = 0; });
  }
  load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) { const b = JSON.parse(raw); const out = {}; for (const a of ACTIONS) out[a.key] = b[a.key] || a.def; return out; }
    } catch (e) {}
    const out = {}; for (const a of ACTIONS) out[a.key] = a.def; return out;
  }
  save() { localStorage.setItem(LS_KEY, JSON.stringify(this.bindings)); }
  reset() { const out = {}; for (const a of ACTIONS) out[a.key] = a.def; this.bindings = out; this.save(); }
  down(e) {
    if (this.listening) {
      e.preventDefault();
      if (e.code === 'Escape') {
        this.listening = null;
        if (this.onKey) this.onKey('cancel');
        return;
      }
      // Swap with any other action already using this key, so bindings stay unique.
      const action = this.listening;
      const old = this.bindings[action];
      for (const k in this.bindings) {
        if (k !== action && this.bindings[k] === e.code) this.bindings[k] = old;
      }
      this.bindings[action] = e.code; this.save();
      this.listening = null;
      if (this.onKey) this.onKey('rebind', action, e.code);
      return;
    }
    // Do not hijack keys while typing in chat or while the bindings dialog is open.
    const t = e.target;
    if (this.paused || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable))) return;
    const bit = codeToBit(e.code, this.bindings);
    if (bit) { e.preventDefault(); this.state |= bit; }
  }
  up(e) {
    // Always clear, even when focus is in a text field, to avoid stuck movement.
    const bit = codeToBit(e.code, this.bindings);
    if (bit) { this.state &= ~bit; if (this.paused) return; e.preventDefault(); }
  }
  mask() { return this.state; }
  hint() {
    const names = {}; for (const a of ACTIONS) names[a.key] = a.label;
    const order = ['LEFT','RIGHT','UP','DOWN','LP','HP','LK','HK','SP','DP','SUP'];
    return order.map(k => names[k] + ' ' + keyLabel(this.bindings[k])).join(' · ');
  }
}
export function keyLabel(code) {
  if (!code) return '—';
  return code.replace('Key', '').replace('Digit', '').replace('Arrow', '')
    .replace('Space', 'Space').replace('ShiftLeft', 'LShift').replace('ShiftRight', 'RShift');
}
