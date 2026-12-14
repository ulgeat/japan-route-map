'use strict';
globalThis.JRMHistory = apply => {
  const past = [], future = [];
  let current, input, at;
  function reset(state) {
    past.length = future.length = 0;
    current = structuredClone(state);
    input = null;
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
  }
  function move(from, to) {
    if (!from.length) return;
    input = null;
    to.push(current);
    current = from.pop();
    apply(structuredClone(current));
  }
  const undo = () => move(past, future);
  const redo = () => move(future, past);
  window.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.defaultPrevented ||
        e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    const key = e.key.toLowerCase();
    if (!['z','y'].includes(key)) return;
    e.preventDefault();
    (key === 'y' || e.shiftKey ? redo : undo)();
  });
  return { record, reset, undo, redo };
};
