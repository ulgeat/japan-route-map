'use strict';
globalThis.JRMHistory = apply => {
  const past = [], future = [];
  let current, input, at;
  // the topbar pair (desktop) and the sheet pair (phone) share the same history
  const buttons = kind => document.querySelectorAll(`[data-edit="${kind}"]`);
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgentData?.platform || navigator.platform);
  const keys = { undo: mac ? 'Cmd+Z' : 'Ctrl+Z', redo: mac ? 'Cmd+Shift+Z' : 'Ctrl+Y' };
  for (const kind of ['undo', 'redo']) {
    for (const b of buttons(kind)) {
      b.setAttribute('aria-keyshortcuts', kind === 'undo' ? 'Control+Z Meta+Z' : 'Control+Shift+Z Meta+Shift+Z Control+Y');
      const kbd = b.querySelector('kbd');
      if (kbd) kbd.textContent = keys[kind];
      b.onclick = () => (kind === 'undo' ? undo : redo)();
    }
  }
  function refresh() {
    for (const b of buttons('undo')) b.disabled = !past.length;
    for (const b of buttons('redo')) b.disabled = !future.length;
  }
  // a short press on the button when the step came from the keyboard
  function flash(kind) {
    for (const b of buttons(kind)) {
      b.classList.remove('hit');
      void b.offsetWidth;
      b.classList.add('hit');
    }
  }
  function reset(state) {
    past.length = future.length = 0;
    current = structuredClone(state);
    input = null;
    refresh();
  }
  function record(state) {
    if (!current) return;
    if (JRMSync.equal(current.days, state.days)) {
      current.activeDayId = state.activeDayId;
      return;
    }
    const field = document.activeElement;
    const typing = field?.matches('textarea, input[type=text], input:not([type])');
    if (!typing || input !== field || Date.now() - at > 900) {
      past.push(current);
      if (past.length > 50) past.shift();
    }
    input = typing ? field : null;
    at = Date.now();
    future.length = 0;
    current = structuredClone(state);
    refresh();
  }
  function move(from, to) {
    if (!from.length) return false;
    input = null;
    to.push(current);
    current = from.pop();
    refresh();
    apply(structuredClone(current));
    return true;
  }
  const undo = () => move(past, future);
  const redo = () => move(future, past);
  window.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.defaultPrevented ||
        e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    const key = e.key.toLowerCase();
    if (!['z','y'].includes(key)) return;
    e.preventDefault();
    const kind = key === 'y' || e.shiftKey ? 'redo' : 'undo';
    if ((kind === 'redo' ? redo : undo)()) flash(kind);
  });
  return { record, reset, undo, redo };
};
