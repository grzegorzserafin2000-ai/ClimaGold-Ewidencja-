/* Canonical sync cache is separate from editable UI state. Never persisted. */
(function (root) {
  'use strict';
  function createSync(rawApi, identity) {
    var cache = Object.create(null), owner = null, queue = Promise.resolve();
    function clone(x) { return JSON.parse(JSON.stringify(x)); }
    function object(x) { return x && typeof x === 'object' && !Array.isArray(x); }
    async function read() {
      var current = identity();
      if (current !== owner) { cache = Object.create(null); owner = current; }
      var known = Object.create(null);
      Object.keys(cache).forEach(function (k) { known[k] = cache[k].hash; });
      var delta = await rawApi('/api/sync', {method:'POST', body:JSON.stringify({known:known})});
      if (identity() !== current) throw Error('Sesja zmieniła się. Odśwież stronę.');
      if (!delta || delta.protocol !== 1 || !object(delta.changes) || !Array.isArray(delta.removed))
        throw Error('Nieprawidłowa odpowiedź synchronizacji.');
      var next = Object.assign(Object.create(null), cache);
      delta.removed.forEach(function (k) { delete next[k]; });
      Object.keys(delta.changes).forEach(function (k) {
        var item = delta.changes[k];
        if (!(k === 'o' || k.indexOf('p:') === 0 || k.indexOf('e:') === 0) ||
            !object(item) || typeof item.hash !== 'string' || !Object.prototype.hasOwnProperty.call(item,'value'))
          throw Error('Nieprawidłowe dane synchronizacji.');
        next[k] = item;
      });
      var state = Object.create(null);
      Object.keys(next).forEach(function (k) { if (k.indexOf('p:') === 0) state[k.slice(2)] = next[k].value; });
      if (next.o) {
        if (!Array.isArray(next.o.value)) throw Error('Nieprawidłowa kolejność wpisów.');
        state.entries = next.o.value.map(function (k) {
          if (typeof k !== 'string' || k.indexOf('e:') !== 0 || !next[k]) throw Error('Niepełna synchronizacja wpisów.');
          return next[k].value;
        });
      }
      if (!state._online) throw Error('Brak wersji danych.');
      var result = clone(state);
      cache = next;
      return result;
    }
    return function (path, options) {
      if (path !== '/api/data' || (options && options.method && options.method !== 'GET')) return rawApi(path, options);
      var pending = queue.then(read);
      queue = pending.catch(function () {});
      return pending;
    };
  }
  root.createClimaGoldSync = createSync;
  if (typeof module !== 'undefined') module.exports = createSync;
})(typeof globalThis !== 'undefined' ? globalThis : window);
