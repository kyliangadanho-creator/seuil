/* Seuil — store.js
 * Enregistrement des données. Sans DOM.
 *
 * Deux documents par utilisateur, dans son espace privé `data/users/<uid>/` :
 *   app                 { v, s: réglages, cats: {id: catégorie}, rec: {id: récurrence}, goals: {id: objectif}, rules: {libellé: id catégorie} }
 *   app/m/<AAAA-MM>     { v, items: {id: opération} }   — un document par mois
 * Une entrée supprimée est remplacée par `null` (la base fusionne les objets en profondeur
 * et ne sait pas retirer une clé depuis la page).
 *
 * Chaque modification est appliquée tout de suite à l'écran, placée dans une file d'attente
 * conservée sur l'appareil, puis envoyée ; en cas d'échec réseau elle est renvoyée plus tard.
 */
(function (S) {
  'use strict';

  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const mkErr = (code, message) => {
    const e = new Error(message || code);
    e.code = code;
    return e;
  };
  S.mkErr = mkErr;

  /* ---------- Base locale, de même forme que la base hébergée ----------
   * Sert hors de Claude (stockage du navigateur), pour le mode exemple (en mémoire) et pour les tests.
   */
  S.makeLocalDb = function (opts) {
    opts = opts || {};
    const storage = opts.storage || null;
    const key = opts.key || 'seuil:local';
    let docs = {};
    if (opts.seed) docs = clone(opts.seed);
    else if (storage) {
      try {
        const raw = storage.getItem(key);
        if (raw) docs = JSON.parse(raw) || {};
      } catch (e) {
        docs = {};
      }
    }
    const subs = new Set();
    const meta = { fromCache: false, hasPendingWrites: false };
    const before = opts.before || null; // tests : (op, path) → peut attendre ou lever une erreur
    const persist = () => {
      if (!storage) return;
      try {
        storage.setItem(key, JSON.stringify(docs));
      } catch (e) {
        throw mkErr('quota_exceeded', 'Stockage du navigateur plein');
      }
    };
    const docSnap = (path) => {
      const data = docs[path];
      return { id: path.slice(path.lastIndexOf('/') + 1), exists: data !== undefined, data: () => clone(data), metadata: meta };
    };
    const colSnap = (path) => {
      const prefix = path + '/';
      const list = Object.keys(docs)
        .filter((p) => p.startsWith(prefix) && p.indexOf('/', prefix.length) < 0)
        .sort()
        .map(docSnap);
      return { size: list.length, empty: !list.length, docs: list, metadata: meta, docChanges: () => [] };
    };
    const notify = (path) => {
      const parent = path.slice(0, path.lastIndexOf('/'));
      subs.forEach((s) => {
        if (s.kind === 'doc' && s.path === path) Promise.resolve().then(() => subs.has(s) && s.next(docSnap(path)));
        else if (s.kind === 'col' && s.path === parent) Promise.resolve().then(() => subs.has(s) && s.next(colSnap(parent)));
      });
    };
    const listen = (kind, path, next, snap) => {
      const s = { kind, path, next };
      subs.add(s);
      Promise.resolve()
        .then(() => before && before('listen', path))
        .then(
          () => subs.has(s) && next(snap(path)),
          () => {}
        );
      return () => subs.delete(s);
    };
    const doc = (path) => ({
      id: path.slice(path.lastIndexOf('/') + 1),
      path,
      async get() {
        if (before) await before('get', path);
        return docSnap(path);
      },
      async set(data) {
        if (before) await before('set', path, data);
        const prev = docs[path];
        docs[path] = clone(data);
        try {
          persist();
        } catch (e) {
          if (prev === undefined) delete docs[path];
          else docs[path] = prev;
          throw e;
        }
        notify(path);
      },
      async update(patch) {
        if (before) await before('update', path, patch);
        if (docs[path] === undefined) throw mkErr('invalid_argument', 'Document absent');
        const prev = docs[path];
        docs[path] = S.deepMerge(prev, clone(patch));
        try {
          persist();
        } catch (e) {
          docs[path] = prev;
          throw e;
        }
        notify(path);
      },
      async delete() {
        if (before) await before('delete', path);
        delete docs[path];
        persist();
        notify(path);
      },
      onSnapshot: (next) => listen('doc', path, next, docSnap),
    });
    return {
      doc,
      collection: (path) => ({
        path,
        doc: (id) => doc(path + '/' + id),
        async get() {
          if (before) await before('get', path);
          return colSnap(path);
        },
        onSnapshot: (next) => listen('col', path, next, colSnap),
      }),
      _docs: () => docs,
    };
  };

  /* ---------- Lecture défensive ----------
   * Les documents peuvent avoir été écrits ailleurs (autre appareil, Claude, ancienne version) :
   * tout ce qui est lu est vérifié avant d'arriver à l'écran.
   */
  const str = (v, max, dflt) => (typeof v === 'string' ? v.slice(0, max) : dflt);
  const posInt = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.round(v) : 0);

  S.cleanTx = function (id, raw) {
    if (!raw || typeof raw !== 'object') return null;
    const a = posInt(raw.a);
    if (!a || a > 1e12 || !S.isYmd(raw.d)) return null;
    const tx = { id, a, t: raw.t === 'i' ? 'i' : 'x', c: str(raw.c, 80, ''), d: raw.d, n: str(raw.n, 120, ''), ts: typeof raw.ts === 'number' ? raw.ts : 0 };
    if (raw.u) tx.u = +raw.u || 0;
    if (raw.src) tx.src = str(raw.src, 12, '');
    if (raw.rv) tx.rv = 1;
    if (raw.ov) tx.ov = 1;
    if (raw.rid) tx.rid = str(raw.rid, 80, '');
    return tx;
  };
  const cleanCat = (id, raw, i) => {
    if (!raw || typeof raw !== 'object') return null;
    return {
      id,
      n: str(raw.n, 40, '').trim() || 'Catégorie',
      e: str(raw.e, 16, '') || '📦',
      t: raw.t === 'i' ? 'i' : 'x',
      g: raw.g === 'need' || raw.g === 'save' ? raw.g : 'want',
      lim: posInt(raw.lim),
      per: raw.per === 'w' || raw.per === 'y' ? raw.per : 'm',
      o: typeof raw.o === 'number' ? raw.o : 1000 + i,
      arch: !!raw.arch,
      k: str(raw.k, 24, ''),
    };
  };
  const cleanSettings = (raw) => {
    raw = raw && typeof raw === 'object' ? raw : {};
    return {
      cur: S.CURRENCIES.some((c) => c.code === raw.cur) ? raw.cur : 'EUR',
      budget: posInt(raw.budget),
      income: posInt(raw.income),
      stopMode: raw.stopMode === 'alert' ? 'alert' : 'lock',
      alertPct: typeof raw.alertPct === 'number' && raw.alertPct >= 50 && raw.alertPct <= 95 ? Math.round(raw.alertPct) : 80,
      created: +raw.created || 0,
      demo: !!raw.demo,
    };
  };
  const cleanMap = (raw, fn) => {
    const out = {};
    if (raw && typeof raw === 'object') {
      let i = 0;
      for (const id in raw) {
        const v = fn(id, raw[id], i++);
        if (v) out[id] = v;
      }
    }
    return out;
  };

  // Remise en forme d'une sauvegarde : des clés sûres, des fiches faites de valeurs simples.
  const okKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 200 && !/^__.*__$/.test(k);
  const flatEntity = (raw) => {
    const out = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw))
      for (const k in raw) {
        const v = raw[k];
        if (okKey(k) && (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && isFinite(v)))) out[k] = v;
      }
    return out;
  };
  const entity = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? flatEntity(v) : undefined);
  const mapOf = (raw, each) => {
    const out = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw))
      for (const k in raw) {
        if (!okKey(k)) continue;
        const v = each(raw[k]);
        if (v !== undefined) out[k] = v;
      }
    return out;
  };

  /* ---------- Le magasin ---------- */
  const TRANSIENT = { unavailable: 1, deadline_exceeded: 1, aborted: 1, internal: 1, unknown: 1, cancelled: 1, resource_exhausted: 1, timeout: 1 };
  const MONTH_MAX_BYTES = 230000; // la base refuse un document au-delà de 256 Kio

  S.createStore = function (opts) {
    const db = opts.db;
    const kind = opts.kind || 'local';
    const storage = opts.storage || null;
    const outboxKey = storage && opts.outboxKey ? opts.outboxKey : null;
    const timeoutMs = opts.timeoutMs || 10000;
    // Copie gardée sur l'appareil : au bout de ce délai sans réponse du serveur, on l'affiche (0 = jamais).
    const cacheReadyMs = opts.cacheReadyMs || 0;
    // Nombre maximal d'opérations par mois, quand la base limite la taille d'un document autrement qu'en octets.
    const monthMaxItems = opts.monthMaxItems || 0;
    const appRef = db.doc(opts.root + '/app');
    const monthsCol = db.collection(opts.root + '/app/m');
    const monthRef = (ym) => monthsCol.doc(ym);

    let server = { app: undefined, months: {} };
    let confirmed = { app: false, months: false };
    let cacheSeen = false;
    let phase = 'loading';
    let errorCode = null;
    let listenError = null;
    let pending = {};
    let inflight = {};
    let attempts = {};
    let timers = {};
    let blocked = null;
    let busy = 0; // opérations longues (remise à zéro, restauration)
    let version = 0;
    let cached = null;
    let unsubs = [];
    let loadTimer = null;
    let cacheTimer = null;
    let destroyed = false;
    let materializing = false;
    const subs = new Set();

    const bump = () => {
      version++;
      cached = null;
      subs.forEach((fn) => {
        try {
          fn();
        } catch (e) {
          setTimeout(() => {
            throw e;
          });
        }
      });
    };

    /* ----- File d'attente conservée sur l'appareil ----- */
    const persistOutbox = () => {
      if (!outboxKey) return;
      try {
        const docs = {};
        for (const k in inflight) docs[k] = inflight[k];
        for (const k in pending) docs[k] = docs[k] ? S.deepMerge(docs[k], pending[k]) : pending[k];
        if (S.isEmptyObject(docs)) storage.removeItem(outboxKey);
        else storage.setItem(outboxKey, JSON.stringify({ v: 1, docs }));
      } catch (e) {
        /* stockage plein ou indisponible : la file reste en mémoire */
      }
    };
    if (outboxKey) {
      try {
        const raw = storage.getItem(outboxKey);
        const saved = raw ? JSON.parse(raw) : null;
        if (saved && saved.docs && typeof saved.docs === 'object') pending = saved.docs;
      } catch (e) {
        pending = {};
      }
    }

    /* ----- Vue = dernier état connu du serveur + modifications en cours ----- */
    const serverDoc = (key) => (key === 'app' ? server.app : server.months[key.slice(2)]);
    const view = (key) => {
      let v = serverDoc(key);
      if (inflight[key]) v = S.deepMerge(v || {}, inflight[key]);
      if (pending[key]) v = S.deepMerge(v || {}, pending[key]);
      return v || null;
    };
    const monthKeys = () => {
      const set = {};
      for (const ym in server.months) set[ym] = 1;
      for (const k in inflight) if (k !== 'app') set[k.slice(2)] = 1;
      for (const k in pending) if (k !== 'app') set[k.slice(2)] = 1;
      return Object.keys(set).filter((ym) => /^\d{4}-\d{2}$/.test(ym));
    };
    const isFullConfig = (p) => !!(p && p.v && p.s && p.s.cur && p.cats);

    function buildState() {
      const app = view('app');
      const exists = !!app && (server.app != null || isFullConfig(app));
      const settings = cleanSettings(app && app.s);
      const cats = cleanMap(app && app.cats, cleanCat);
      const catList = Object.values(cats).sort((a, b) => a.o - b.o || a.n.localeCompare(b.n, 'fr'));
      const rec = cleanMap(app && app.rec, (id, r) => (r && typeof r === 'object' && posInt(r.a) && S.isYmd(r.start) ? { id, n: str(r.n, 80, ''), a: posInt(r.a), t: r.t === 'i' ? 'i' : 'x', c: str(r.c, 80, ''), day: S.clamp(Math.round(+r.day) || 1, 1, 31), start: r.start, end: S.isYmd(r.end) ? r.end : '', on: r.on !== false } : null));
      const goals = cleanMap(app && app.goals, (id, g) => (g && typeof g === 'object' ? { id, n: str(g.n, 40, '').trim() || 'Objectif', e: str(g.e, 16, '') || '🎯', target: posInt(g.target), saved: posInt(g.saved), due: S.isYmd(g.due) ? g.due : '', c: +g.c || 0 } : null));
      const rules = {};
      if (app && app.rules && typeof app.rules === 'object') for (const k in app.rules) if (typeof app.rules[k] === 'string' && app.rules[k]) rules[k] = app.rules[k];

      const byId = new Map();
      const tomb = {};
      let invalid = 0;
      for (const ym of monthKeys()) {
        const doc = view('m/' + ym);
        const items = doc && doc.items && typeof doc.items === 'object' ? doc.items : null;
        if (!items) continue;
        for (const id in items) {
          const raw = items[id];
          if (raw === null) {
            tomb[ym + '/' + id] = 1;
            continue;
          }
          const tx = S.cleanTx(id, raw);
          if (!tx) {
            invalid++;
            continue;
          }
          tx.ym = ym;
          const other = byId.get(id);
          if (!other || (tx.u || tx.ts) >= (other.u || other.ts)) byId.set(id, tx);
        }
      }
      const txs = Array.from(byId.values()).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.ts - a.ts || (a.id < b.id ? 1 : -1)));
      let review = 0;
      for (const tx of txs) if (tx.rv) review++;
      const waiting = Object.keys(pending).length + Object.keys(inflight).length;
      const retrying = Object.keys(attempts).some((k) => attempts[k] > 0 && pending[k]);
      return {
        kind,
        phase,
        errorCode,
        listenError,
        exists,
        offline: phase === 'ready' && !(confirmed.app && confirmed.months),
        version,
        settings,
        cats,
        catList,
        rec,
        goals,
        rules,
        txs,
        index: S.buildIndex(txs),
        review,
        invalid,
        hasId: (ym, id) => byId.has(id) || !!tomb[ym + '/' + id],
        sync: { state: blocked ? 'blocked' : retrying ? 'retry' : waiting || busy ? 'saving' : 'idle', code: blocked ? blocked.code : null, waiting },
      };
    }
    const getState = () => cached || (cached = buildState());

    /* ----- Envoi ----- */
    const confirmedFor = (key) => (key === 'app' ? confirmed.app : confirmed.months);
    const schedule = (key, delay) => {
      if (destroyed) return;
      clearTimeout(timers[key]);
      timers[key] = setTimeout(() => flush(key), delay || 0);
    };
    const flushAll = () => {
      for (const key in pending) if (!inflight[key] && !(attempts[key] > 0)) schedule(key);
    };
    const backoff = (n) => Math.min(30000, 700 * Math.pow(2, n - 1)) + Math.floor(Math.random() * 300);

    async function flush(key) {
      if (destroyed || blocked || busy || inflight[key] || !pending[key] || !confirmedFor(key)) return;
      // Sans espace créé, on n'écrit rien : ni réglage isolé, ni opération orpheline.
      const appMissing = confirmed.app && server.app == null;
      if (appMissing && !(key === 'app' ? isFullConfig(pending.app) : isFullConfig(pending.app) || isFullConfig(inflight.app))) {
        delete pending[key];
        persistOutbox();
        bump();
        return;
      }
      if (key !== 'app' && appMissing) return schedule(key, 150); // attendre que l'espace soit créé
      const patch = pending[key];
      delete pending[key];
      inflight[key] = patch;
      const ref = key === 'app' ? appRef : monthRef(key.slice(2));
      let creating = serverDoc(key) == null;
      try {
        if (creating) {
          const snap = await ref.get();
          if (snap.exists) creating = false; // créé entre-temps depuis un autre appareil
        }
        if (creating) await ref.set(S.deepMerge({ v: 1 }, patch));
        else await ref.update(patch);
        if (destroyed) return;
        const base = serverDoc(key);
        const merged = S.deepMerge(base || { v: 1 }, patch);
        if (key === 'app') server.app = merged;
        else server.months[key.slice(2)] = merged;
        delete inflight[key];
        attempts[key] = 0;
        persistOutbox();
        bump();
        if (pending[key]) schedule(key);
      } catch (e) {
        if (destroyed) return;
        const code = (e && e.code) || 'unknown';
        delete inflight[key];
        pending[key] = pending[key] ? S.deepMerge(patch, pending[key]) : patch;
        if (!creating && code === 'invalid_argument') {
          // Le document a pu être supprimé depuis un autre appareil : on vérifie avant de conclure.
          try {
            const snap = await ref.get();
            if (!snap.exists && !(snap.metadata && snap.metadata.fromCache)) {
              if (key === 'app') server.app = null;
              else delete server.months[key.slice(2)];
              bump();
              return schedule(key);
            }
          } catch (_) {
            /* la vérification a échoué : on traite l'erreur d'origine */
          }
        }
        if (TRANSIENT[code]) {
          attempts[key] = (attempts[key] || 0) + 1;
          schedule(key, backoff(attempts[key]));
        } else blocked = { code, key };
        persistOutbox();
        bump();
      }
    }

    function enqueue(key, patch) {
      if (key !== 'app') {
        const doc = view(key);
        const n = doc && doc.items ? Object.keys(doc.items).length : 0;
        if (n > 600 || (monthMaxItems && n + Object.keys(patch.items || {}).length > monthMaxItems)) {
          const merged = S.deepMerge(doc || {}, patch);
          const count = Object.keys(merged.items || {}).length;
          // Corriger ou supprimer une opération existante reste toujours possible.
          const grows = count > n;
          if ((n > 600 && JSON.stringify(merged).length > MONTH_MAX_BYTES) || (monthMaxItems && grows && count > monthMaxItems)) throw mkErr('month_full', 'Trop d’opérations sur ce mois');
        }
      }
      pending[key] = pending[key] ? S.deepMerge(pending[key], patch) : patch;
      persistOutbox();
      bump();
      schedule(key);
    }

    /* ----- Écoute ----- */
    function afterSnapshot() {
      if (phase !== 'ready' && confirmed.app && confirmed.months) {
        phase = 'ready';
        errorCode = null;
        clearTimeout(loadTimer);
        clearTimeout(cacheTimer);
      }
      listenError = null;
      bump();
      flushAll();
      materialize();
    }
    // Le serveur ne répond pas, mais une copie de l'espace est sur l'appareil : on l'affiche, hors connexion.
    function useLocalCopy() {
      if (phase !== 'loading' || !cacheSeen || !server.app) return false;
      phase = 'ready';
      errorCode = null;
      clearTimeout(loadTimer);
      clearTimeout(cacheTimer);
      return true;
    }
    function onListenError(e) {
      const code = (e && e.code) || 'unknown';
      if (phase === 'loading') {
        if (cacheReadyMs && TRANSIENT[code] && useLocalCopy()) listenError = code;
        else {
          phase = 'error';
          errorCode = code;
          clearTimeout(loadTimer);
          clearTimeout(cacheTimer);
        }
      } else listenError = code;
      bump();
    }
    function listen() {
      try {
        subscribeAll();
      } catch (e) {
        onListenError(e);
        return;
      }
      clearTimeout(loadTimer);
      loadTimer = setTimeout(() => {
        if (phase !== 'loading') return;
        if (cacheSeen && server.app) phase = 'ready'; // copie locale en attendant le réseau
        else {
          phase = 'error';
          errorCode = 'timeout';
        }
        bump();
      }, timeoutMs);
      clearTimeout(cacheTimer);
      if (cacheReadyMs) cacheTimer = setTimeout(() => useLocalCopy() && bump(), cacheReadyMs);
    }
    function subscribeAll() {
      unsubs.push(
        appRef.onSnapshot((snap) => {
          const fromCache = !!(snap.metadata && snap.metadata.fromCache);
          if (snap.exists) server.app = snap.data() || {};
          else if (!fromCache) server.app = null;
          if (fromCache) cacheSeen = true;
          else confirmed.app = true;
          afterSnapshot();
        }, onListenError)
      );
      unsubs.push(
        monthsCol.onSnapshot((snap) => {
          const fromCache = !!(snap.metadata && snap.metadata.fromCache);
          const next = {};
          snap.docs.forEach((d) => {
            next[d.id] = d.data() || {};
          });
          if (fromCache) {
            for (const k in next) server.months[k] = next[k];
            cacheSeen = true;
          } else {
            server.months = next;
            confirmed.months = true;
          }
          afterSnapshot();
        }, onListenError)
      );
    }
    function reconnect() {
      unsubs.forEach((u) => {
        try {
          u();
        } catch (e) {
          /* déjà fermé */
        }
      });
      unsubs = [];
      if (phase !== 'ready') {
        phase = 'loading';
        errorCode = null;
      }
      listenError = null;
      bump();
      listen();
    }

    /* ----- Récurrences : créer les occurrences échues (identifiants déterministes) ----- */
    function materialize() {
      if (materializing || phase !== 'ready' || !confirmed.app || !confirmed.months || busy) return;
      const st = getState();
      if (!st.exists || S.isEmptyObject(st.rec)) return;
      const due = S.dueRecurring(st.rec, st.hasId, S.today());
      if (!due.length) return;
      materializing = true;
      try {
        api.importTxs(due);
      } catch (e) {
        /* mois plein : on n'insiste pas */
      } finally {
        materializing = false;
      }
    }

    // Avant une opération globale : ne plus rien envoyer, et laisser finir ce qui est parti.
    async function quiesce() {
      const t0 = Date.now();
      pending = {};
      while (!S.isEmptyObject(inflight) && Date.now() - t0 < 6000) await new Promise((r) => setTimeout(r, 40));
      pending = {};
      blocked = null;
      attempts = {};
      persistOutbox();
    }

    /* ----- Écritures ----- */
    const txData = (tx, prev) => {
      const now = Date.now();
      const data = { a: Math.round(tx.a), t: tx.t === 'i' ? 'i' : 'x', c: tx.c || '', d: tx.d, n: (tx.n || '').trim().slice(0, 120), ts: (prev && prev.ts) || tx.ts || now, u: now };
      // Les champs facultatifs sont réécrits quand ils doivent être effacés (la base fusionne).
      for (const f of ['src', 'rid']) if (tx[f] || (prev && prev[f])) data[f] = tx[f] || '';
      for (const f of ['rv', 'ov']) if (tx[f] || (prev && prev[f])) data[f] = tx[f] ? 1 : 0;
      return data;
    };
    const checkTx = (tx) => {
      if (!(tx.a > 0) || !isFinite(tx.a) || !S.isYmd(tx.d)) throw mkErr('invalid_tx', 'Opération invalide');
    };

    const api = {
      kind,
      getState,
      subscribe(fn) {
        subs.add(fn);
        return () => subs.delete(fn);
      },
      // Crée ou modifie une opération. `prev` : sa version actuelle, si elle existe.
      saveTx(tx, prev) {
        checkTx(tx);
        const id = tx.id || (prev && prev.id) || S.uid('t');
        const ym = S.ymOf(tx.d);
        const data = txData(tx, prev);
        if (prev && S.ymOf(prev.d) !== ym) {
          enqueue('m/' + ym, { items: { [id]: data } });
          enqueue('m/' + S.ymOf(prev.d), { items: { [id]: null } });
        } else enqueue('m/' + ym, { items: { [id]: data } });
        return id;
      },
      deleteTx(tx) {
        enqueue('m/' + (tx.ym || S.ymOf(tx.d)), { items: { [tx.id]: null } });
      },
      // Ajout groupé (import, récurrences) : une seule écriture par mois.
      importTxs(list) {
        const byMonth = {};
        for (const tx of list) {
          checkTx(tx);
          const ym = S.ymOf(tx.d);
          (byMonth[ym] || (byMonth[ym] = {}))[tx.id || S.uid('t')] = txData(tx, null);
        }
        for (const ym in byMonth) enqueue('m/' + ym, { items: byMonth[ym] });
        return list.length;
      },
      saveCat(id, data) {
        id = id || S.uid('c_');
        enqueue('app', { cats: { [id]: data } });
        return id;
      },
      deleteCat(id) {
        enqueue('app', { cats: { [id]: null } });
      },
      saveSettings(patch) {
        enqueue('app', { s: patch });
      },
      saveRec(id, data) {
        id = id || S.uid('r');
        enqueue('app', { rec: { [id]: data } });
        if (data) materialize();
        return id;
      },
      saveGoal(id, data) {
        id = id || S.uid('g');
        enqueue('app', { goals: { [id]: data } });
        return id;
      },
      saveRule(key, catId) {
        if (key) enqueue('app', { rules: { [key]: catId || null } });
      },
      // Première création de l'espace. Sans effet s'il existe déjà.
      create(config) {
        if (getState().exists || !confirmed.app) return false;
        pending.app = config;
        persistOutbox();
        bump();
        schedule('app');
        return true;
      },
      retry() {
        blocked = null;
        attempts = {};
        bump();
        flushAll();
        if (phase === 'error' || listenError) reconnect();
      },
      discardPending() {
        pending = {};
        blocked = null;
        attempts = {};
        persistOutbox();
        bump();
      },
      // Attend que tout soit envoyé (ou échoue après `ms`). Réagit à chaque changement du magasin.
      settle(ms) {
        return new Promise((resolve, reject) => {
          let timer = null;
          let poll = null;
          const finish = (fn) => {
            clearTimeout(timer);
            clearInterval(poll);
            subs.delete(check);
            fn();
            return true;
          };
          const check = () => {
            if (S.isEmptyObject(pending) && S.isEmptyObject(inflight)) return finish(resolve);
            if (blocked) return finish(() => reject(mkErr(blocked.code)));
            return false;
          };
          if (check()) return;
          subs.add(check);
          poll = setInterval(check, 250);
          timer = setTimeout(() => finish(() => reject(mkErr('timeout'))), ms || 8000);
        });
      },
      // Sauvegarde complète, relisible par `restore`.
      dump() {
        const months = {};
        for (const ym of monthKeys()) {
          const doc = view('m/' + ym);
          const items = {};
          if (doc && doc.items) for (const id in doc.items) if (doc.items[id] !== null || id.slice(0, 2) === 'r_') items[id] = doc.items[id];
          if (!S.isEmptyObject(items)) months[ym] = { v: 1, items };
        }
        const app = clone(view('app')) || {};
        for (const part of ['cats', 'rec', 'goals', 'rules']) if (app[part]) for (const id in app[part]) if (app[part][id] === null) delete app[part][id];
        return { format: 'seuil', v: 1, exportedAt: new Date().toISOString(), app, months };
      },
      // Remplace tout par une sauvegarde.
      async restore(dump) {
        if (!dump || dump.format !== 'seuil' || !isFullConfig(dump.app) || !dump.months || typeof dump.months !== 'object') throw mkErr('bad_backup', 'Sauvegarde illisible');
        for (const ym in dump.months) if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || !dump.months[ym] || typeof dump.months[ym].items !== 'object') throw mkErr('bad_backup', 'Sauvegarde illisible');
        // Le fichier vient d'ailleurs : on le remet en forme avant d'écrire quoi que ce soit.
        const app = { v: 1, s: flatEntity(dump.app.s), cats: mapOf(dump.app.cats, entity), rec: mapOf(dump.app.rec, entity), goals: mapOf(dump.app.goals, entity), rules: mapOf(dump.app.rules, (v) => (typeof v === 'string' ? v : undefined)) };
        const months = {};
        for (const ym in dump.months) months[ym] = { v: 1, items: mapOf(dump.months[ym].items, (v) => (v === null ? null : entity(v))) };
        if (monthMaxItems) for (const ym in months) if (Object.keys(months[ym].items).length > monthMaxItems) throw mkErr('bad_backup', 'Sauvegarde trop volumineuse');
        busy++;
        bump();
        try {
          await quiesce();
          for (const ym in server.months) if (!months[ym]) await monthRef(ym).delete();
          for (const ym in months) await monthRef(ym).set(months[ym]);
          await appRef.set(app);
          persistOutbox();
        } finally {
          busy--;
          bump();
        }
      },
      // Efface toutes les données de l'utilisateur.
      async wipe() {
        busy++;
        bump();
        try {
          await quiesce();
          const snap = await monthsCol.get();
          for (const d of snap.docs) await monthRef(d.id).delete();
          await appRef.delete();
          server = { app: null, months: {} };
        } finally {
          busy--;
          bump();
        }
      },
      // À appeler quand la date change ou que l'app revient au premier plan.
      tick() {
        materialize();
      },
      destroy() {
        destroyed = true;
        clearTimeout(loadTimer);
        clearTimeout(cacheTimer);
        for (const k in timers) clearTimeout(timers[k]);
        unsubs.forEach((u) => {
          try {
            u();
          } catch (e) {
            /* déjà fermé */
          }
        });
        subs.clear();
      },
      _debug: () => ({ pending, inflight, server, confirmed, blocked, attempts }),
    };

    listen();
    return api;
  };

  /* ---------- Session : choisit où vivent les données ----------
   * - dans Claude : base hébergée, espace privé de l'utilisateur ;
   * - sur le site autonome : espace privé du compte ouvert par e-mail (`env.account`),
   *   ou seulement l'exemple tant que personne n'est connecté (`env.demoOnly`) ;
   * - ailleurs : stockage du navigateur ;
   * - tant que l'espace n'existe pas : données d'exemple en mémoire, jamais enregistrées.
   */
  // Refus nets d'une écriture bien formée : la personne n'a pas le droit d'enregistrer dans cette vue.
  const DENIED = { invalid_argument: 1, permission_denied: 1 };

  S.createSession = function (env) {
    env = env || {};
    const subs = new Set();
    // access : ce que l'on sait du droit d'enregistrer ('write', 'read', ou 'unknown' tant que rien ne le dit).
    const st = { stage: 'connecting', reason: null, slow: false, real: null, demo: null, uid: null, user: null, access: 'unknown', accessWait: false, owner: false, guest: false, creating: false };
    let cached = null;
    let confirming = false;
    const emit = () => {
      cached = null;
      subs.forEach((fn) => fn());
    };

    // Ce que Claude dit de la personne qui regarde : peut-elle enregistrer, vient-elle de l'extérieur ?
    // Ces lectures ne rejettent pas ; si elles ne disent rien, une écriture refusée tranchera.
    async function readAccess(user, uid) {
      try {
        const [can, me, people] = await Promise.all([
          typeof user.can === 'function' ? user.can('data.write') : null,
          typeof user.me === 'function' ? user.me() : null,
          uid && typeof user.profiles === 'function' ? user.profiles([uid]) : null,
        ]);
        st.owner = !!(me && me.isOwner);
        st.guest = !!(people && people[uid] && people[uid].guest);
        if (!uid) return; // pas d'espace personnel dans cette vue : l'accès reste une consultation
        if (st.owner || can === true) st.access = 'write';
        else if (can === false) st.access = 'read';
        // Une personne invitée de l'extérieur consulte seulement, sauf si elle peut modifier l'app elle-même.
        else if (st.guest && !(me && me.canEdit)) st.access = 'read';
      } catch (e) {
        /* rien de plus à savoir */
      }
    }
    const demo = () => {
      if (!st.demo) {
        const d = S.buildDemo(S.today());
        const seed = { 'data/users/demo/app': d.app };
        for (const ym in d.months) seed['data/users/demo/app/m/' + ym] = d.months[ym];
        st.demo = S.createStore({ db: S.makeLocalDb({ seed }), root: 'data/users/demo', kind: 'demo' });
        st.demo.subscribe(emit);
      }
      return st.demo;
    };

    async function start() {
      const claude = env.claude;
      let db = null;
      let root = 'data/users/local';
      let kind = 'local';
      let outboxKey = null;
      const account = env.account || null;
      let storeOpts = null;
      if (account) {
        // Site autonome : la personne est connectée avec son adresse e-mail, son espace n'est qu'à elle.
        kind = 'cloud';
        db = account.db;
        root = account.root;
        outboxKey = 'seuil:outbox:' + account.uid;
        st.uid = account.uid;
        st.access = 'write';
        storeOpts = { cacheReadyMs: account.cacheReadyMs, monthMaxItems: account.monthMaxItems };
      } else if (env.demoOnly) {
        // Site autonome, personne de connecté : l'exemple seul, rien ne s'enregistre.
        st.reason = typeof env.demoOnly === 'string' ? env.demoOnly : 'signed_out';
      } else if (claude && typeof claude.use === 'function') {
        kind = 'cloud';
        const slow = setTimeout(() => {
          st.slow = true;
          emit();
        }, 8000);
        try {
          const [user, cdb] = await Promise.all([claude.use('user'), claude.use('db')]);
          const uid = user && cdb ? await user.id() : null;
          st.user = user || null;
          if (uid && typeof uid === 'string') {
            db = cdb;
            root = 'data/users/' + uid;
            outboxKey = 'seuil:outbox:' + uid;
            st.uid = uid;
          } else {
            st.reason = !cdb ? 'no_db' : 'no_user';
            // Sans identifiant, Claude ne donne pas d'espace personnel dans cette vue : c'est une visite.
            if (user && cdb) st.access = 'read';
          }
          if (user) {
            // Le droit d'enregistrer se lit en parallèle du chargement : on ne l'attend qu'un instant,
            // et seulement avant de proposer la création d'un espace.
            st.accessWait = true;
            const done = () => {
              if (!st.accessWait) return;
              st.accessWait = false;
              emit();
            };
            const cap = setTimeout(done, env.accessMs || 1500);
            readAccess(user, st.uid).then(() => {
              clearTimeout(cap);
              st.accessWait = false;
              emit();
            });
          }
        } catch (e) {
          st.reason = (e && e.code) || 'error';
        }
        clearTimeout(slow);
      } else db = S.makeLocalDb({ storage: env.storage, key: 'seuil:local' });
      if (db) {
        st.real = S.createStore(Object.assign({ db, root, kind, outboxKey, storage: env.storage, timeoutMs: env.timeoutMs }, storeOpts));
        st.real.subscribe(emit);
        st.stage = 'ready';
      } else st.stage = 'unavailable';
      emit();
    }

    function getState() {
      if (cached) return cached;
      const real = st.real ? st.real.getState() : null;
      let mode;
      if (st.stage === 'connecting') mode = 'loading';
      else if (st.stage === 'unavailable') mode = 'demo';
      else if (real.phase === 'loading') mode = 'loading';
      else if (real.phase === 'error') mode = 'error';
      // Tant que le serveur n'a pas accepté la création, on reste sur l'exemple.
      else mode = real.exists && !st.creating ? 'real' : 'demo';
      let store = mode === 'real' ? st.real : mode === 'demo' ? demo() : null;
      // L'exemple se charge en une fraction de seconde. Avant de proposer « Créer mon espace »,
      // on attend aussi de savoir si la personne peut enregistrer.
      if (mode === 'demo' && (st.accessWait || store.getState().phase !== 'ready')) {
        mode = 'loading';
        store = null;
      }
      const readOnly = st.access === 'read';
      return (cached = {
        mode,
        stage: st.stage,
        reason: st.reason,
        slow: st.slow,
        errorCode: real ? real.errorCode : null,
        canCreate: st.stage === 'ready' && !!real && real.phase === 'ready' && !real.exists && !real.offline && !readOnly && !st.creating,
        // Lecture seule : accès en simple consultation (invité, niveau « peut consulter », écriture refusée).
        readOnly,
        guest: st.guest,
        owner: st.owner,
        creating: st.creating,
        storage: st.stage === 'unavailable' ? 'none' : st.real ? st.real.kind : null,
        store,
        data: store ? store.getState() : null,
        real: st.real,
        user: st.user,
        account: !!env.account,
      });
    }

    return {
      start,
      getState,
      subscribe(fn) {
        subs.add(fn);
        return () => subs.delete(fn);
      },
      // Fin de l'accueil : crée l'espace réel et attend que le serveur l'ait accepté.
      // Résout { ok: true }, { ok: true, pending: true } (réseau lent : l'envoi se poursuit)
      // ou { ok: false, code } : rien n'est alors gardé, on revient à l'exemple.
      async create(config, ms) {
        if (st.access === 'read') return { ok: false, code: 'read_only' };
        if (st.creating || confirming) return { ok: false, code: 'unavailable' };
        if (env.account && env.account.confirm) {
          // Compte par e-mail : il doit toujours exister au moment d'écrire (il a pu être supprimé
          // depuis un autre appareil). Sinon rien n'est créé.
          confirming = true;
          try {
            await env.account.confirm();
          } catch (e) {
            return { ok: false, code: 'unauthenticated' };
          } finally {
            confirming = false;
          }
        }
        if (!st.real || st.creating || !st.real.create(config)) return { ok: false, code: 'unavailable' };
        st.creating = true;
        emit();
        let out = { ok: true };
        try {
          await st.real.settle(ms || 8000);
        } catch (e) {
          const code = (e && e.code) || 'unknown';
          if (code === 'timeout') out = { ok: true, pending: true };
          else {
            st.real.discardPending();
            // Dans Claude, un refus net signifie « simple consultation ». Avec un compte par e-mail,
            // l'espace est toujours à la personne : le refus est rapporté tel quel.
            const visit = DENIED[code] && !env.account;
            if (visit) st.access = 'read';
            out = { ok: false, code: visit ? 'read_only' : code };
          }
        }
        st.creating = false;
        emit();
        return out;
      },
      retry() {
        if (st.real) st.real.retry();
      },
      // Fin de session (déconnexion, changement de compte) : plus rien n'est écouté ni envoyé.
      destroy() {
        if (st.real) st.real.destroy();
        if (st.demo) st.demo.destroy();
        subs.clear();
      },
    };
  };
})((typeof window !== 'undefined' ? window : globalThis).Seuil);
