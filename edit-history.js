'use strict';
globalThis.JRMHistory = apply => {
  const undo = document.getElementById('undoEdit'), redo = document.getElementById('redoEdit');
  const past = [], future = [];
  let current, input, at;
  function refresh() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    document.querySelector('[data-act="undoEdit"]').disabled = undo.disabled;
    document.querySelector('[data-act="redoEdit"]').disabled = redo.disabled;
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
    if (!from.length) return;
    input = null;
    to.push(current);
    current = from.pop();
    refresh();
    apply(structuredClone(current));
  }
  undo.onclick = () => move(past, future);
  redo.onclick = () => move(future, past);
  window.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.defaultPrevented ||
        e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    const key = e.key.toLowerCase();
    if (!['z','y'].includes(key)) return;
    e.preventDefault();
    (key === 'y' || e.shiftKey ? redo : undo).click();
  });
  return { record, reset };
};
