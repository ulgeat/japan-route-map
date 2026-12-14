'use strict';
// Three-way merge against the last confirmed room snapshot. Arrays other than
// days and stops (e.g. route geometry) are indivisible field values.
globalThis.JRMSync = (() => {
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function merge(base, mine, theirs, choose) {
    function field(a, b, c, label) {
      if (equal(a, b)) return c;
      if (equal(a, c) || equal(b, c)) return b;
      return choose(label, b, c) ? b : c;
    }
    function list(before, local, remote, nested, path) {
      const [a, b, c] = [before, local, remote].map(items => new Map(items.map(item => [item.id, item])));
      const result = new Map();
      for (const id of new Set([...a.keys(), ...b.keys(), ...c.keys()])) {
        const x = a.get(id), y = b.get(id), z = c.get(id);
        const label = path + (y?.title || y?.name || z?.title || z?.name || id);
        if (!x || !y || !z) {
          const item = field(x, y, z, label);
          if (item) result.set(id, item);
          continue;
        }
        const entries = [];
        for (const k of new Set([...Object.keys(x), ...Object.keys(y), ...Object.keys(z)])) {
          const value = nested && k === 'stops'
            ? list(x.stops, y.stops, z.stops, false, label + ' / ')
            : field(x[k], y[k], z[k], label + ' · ' + k);
          if (value !== undefined) entries.push([k, value]);
        }
        result.set(id, Object.fromEntries(entries));
      }
      const common = m => [...m.keys()].filter(id => a.has(id) && b.has(id) && c.has(id));
      const order = [...field(common(a), common(b), common(c), path + '순서')];
      // Insert new or restored items after their nearest surviving predecessor.
      for (const source of [c, b]) {
        let prev;
        for (const id of source.keys()) {
          if (!result.has(id)) continue;
          if (!order.includes(id)) order.splice(order.indexOf(prev) + 1, 0, id);
          prev = id;
        }
      }
      return order.map(id => result.get(id));
    }
    const days = list(base, mine, theirs, true, '');
    return days.length ? days : (choose('남은 날짜', mine, theirs) ? mine : theirs);
  }

  function create(base, rev, choose) {
    let flight;
    return {
      get base() { return base; },
      get rev() { return rev; },
      get waiting() { return !!flight; },
      reset() { flight = null; },
      next(days) {
        if (flight || equal(base, days)) return null;
        const previous = new Map(base.map(d => [d.id, d]));
        flight = structuredClone(days);
        return { t: 'edit', rev, order: days.map(d => d.id), days: days.filter(d => !equal(previous.get(d.id), d)) };
      },
      receive(message, days) {
        // A stale edit is rejected with a fresh snapshot. An ACK only
        // confirms the sent snapshot; edits made while waiting still belong locally.
        if (message.t === 'ack') {
          if (!flight || message.rev !== rev + 1) throw Error('Unexpected revision');
          base = flight;
          flight = null;
          rev = message.rev;
          return days;
        }
        if (message.t === 'days' && flight) return days; // authoritative retry/ack follows
        if (message.t === 'days' && message.rev !== rev + 1) throw Error('Revision gap');
        const updated = new Map([...base, ...message.days].map(d => [d.id, d]));
        const remote = message.t === 'days' ? message.order.map(id => updated.get(id)) : message.days;
        if (!remote.length || remote.some(d => !d)) throw Error('Incomplete room');
        const merged = merge(base, days, remote, choose);
        base = structuredClone(remote);
        rev = message.rev;
        flight = null;
        return merged;
      }
    };
  }
  return { create, merge, equal };
})();
