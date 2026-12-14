'use strict';
globalThis.JRMSaveStatus = (cacheKey, download) => {
  const bar = document.getElementById('saveStatus');
  const label = bar.querySelector('span');
  const tasks = new Map();
  const busy = () => tasks.size > 0;
  async function commit(key, value, checkpoint, force = false) {
    const item = { value: structuredClone(value), checkpoint, force };
    tasks.set(key, item);
    try {
      await JRMStore.save(key, item.value, checkpoint, cacheKey, force);
      if (tasks.get(key) === item) tasks.delete(key);
      if (!busy()) {
        bar.hidden = true;
        bar.classList.remove('failed');
      }
      return true;
    } catch (error) {
      console.warn('Itinerary save failed', error);
      if (tasks.get(key) === item) {
        item.failed = true;
        label.textContent = '저장 실패 · 탭을 닫기 전에 백업하세요.';
        bar.classList.add('failed');
        bar.hidden = false;
      }
      return false;
    }
  }
  bar.querySelector('[data-retry]').onclick = async () => {
    for (const [key, item] of [...tasks]) {
      if (item.failed && tasks.get(key) === item) await commit(key, item.value, item.checkpoint, item.force);
    }
  };
  bar.querySelector('[data-backup]').onclick = () => {
    for (const item of tasks.values()) if (item.failed) download(item.value);
  };
  window.addEventListener('beforeunload', e => {
    if (busy()) { e.preventDefault(); e.returnValue = ''; }
  });
  return { commit, busy };
};
