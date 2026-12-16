/* Seuil — remote.js (site autonome)
 * La base de données hébergée, présentée à store.js exactement comme celle de Claude :
 *   doc(chemin)        → { id, path, get, set, update, delete, onSnapshot }
 *   collection(chemin) → { path, doc, get, onSnapshot }
 * Derrière : Cloud Firestore, par son interface légère (de simples requêtes HTTPS, sans
 * connexion permanente). Une « écoute » est donc une relecture : à l'ouverture, au retour au
 * premier plan, au retour du réseau, puis de loin en loin.
 * Une copie des documents reste sur l'appareil : elle s'affiche tout de suite et sert hors connexion.
 */
(function (S) {
  'use strict';

  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const last = (path) => path.slice(path.lastIndexOf('/') + 1);
  const parentOf = (path) => path.slice(0, path.lastIndexOf('/'));

  /* ---------- Erreurs : les codes du service, ramenés à ceux que store.js connaît ---------- */
  const CODES = {
    cancelled: 'cancelled',
    unknown: 'unavailable', // requête jamais arrivée : pas de réseau
    'invalid-argument': 'invalid_argument',
    'deadline-exceeded': 'deadline_exceeded',
    'not-found': 'not_found',
    'already-exists': 'already_exists',
    'permission-denied': 'permission_denied',
    'resource-exhausted': 'resource_exhausted',
    'failed-precondition': 'failed_precondition',
    aborted: 'aborted',
    'out-of-range': 'invalid_argument',
    unimplemented: 'unimplemented',
    internal: 'internal',
    unavailable: 'unavailable',
    'data-loss': 'internal',
    unauthenticated: 'unauthenticated',
  };
  S.remoteError = function (e, op) {
    if (e && e.seuil) return e;
    const raw = e && typeof e.code === 'string' ? e.code : '';
    let code;
    if (raw.indexOf('auth/') === 0) code = raw === 'auth/network-request-failed' ? 'unavailable' : 'unauthenticated';
    else code = CODES[raw] || (raw ? raw.replace(/-/g, '_') : 'unavailable');
    // Modifier un document absent : même signal que la base de Claude, que store.js sait vérifier.
    if (op === 'update' && code === 'not_found') code = 'invalid_argument';
    const err = S.mkErr(code, (e && e.message) || code);
    err.seuil = true;
    return err;
  };

  /* ---------- Un correctif devient une liste de (chemin de champ, valeur) ----------
   * Les objets se fusionnent en profondeur : seules les feuilles sont écrites, le reste du
   * document n'est pas touché. Un objet vide n'apporte rien à fusionner.
   */
  const badKey = (k) => k === '' || /^__.*__$/.test(k);
  function leaves(patch, prefix, out) {
    for (const k of Object.keys(patch)) {
      if (badKey(k)) throw S.remoteError({ code: 'invalid-argument', message: 'Nom de champ refusé' });
      const v = patch[k];
      if (v === undefined) continue;
      const path = prefix.concat(k);
      if (isMap(v)) leaves(v, path, out);
      else out.push([path, v]);
    }
    return out;
  }
  S.patchLeaves = (patch) => leaves(patch, [], []);
  // Les feuilles d'une même fiche (deux premiers niveaux) partent toujours dans le même envoi.
  function chunks(list, max) {
    const out = [];
    let cur = [];
    let group = [];
    let key = null;
    const close = () => {
      if (!group.length) return;
      if (cur.length && cur.length + group.length > max) {
        out.push(cur);
        cur = [];
      }
      cur = cur.concat(group);
      group = [];
    };
    for (const leaf of list) {
      const k = leaf[0].slice(0, 2).join('\u0000');
      if (k !== key) {
        close();
        key = k;
      }
      group.push(leaf);
    }
    close();
    if (cur.length) out.push(cur);
    return out;
  }
  function withLeaf(obj, path, i, value) {
    const out = isMap(obj) ? Object.assign({}, obj) : {};
    out[path[i]] = i === path.length - 1 ? value : withLeaf(out[path[i]], path, i + 1, value);
    return out;
  }

  S.makeRemoteDb = function (o) {
    const F = o.fs; // fonctions de Firestore : doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, FieldPath
    const fdb = o.db;
    const storage = o.storage || null;
    const cacheKey = storage && o.cacheKey ? o.cacheKey : null;
    const pollMs = o.pollMs === undefined ? 300000 : o.pollMs;
    const minGapMs = o.minGapMs === undefined ? 15000 : o.minGapMs;
    const chunkSize = o.chunkSize || 400;
    const win = o.window || null;

    // Miroir : dernier état connu de chaque document. `cols` : collections dont la liste est connue en entier.
    let mirror = { docs: {}, cols: {} };
    const fresh = {}; // chemins relus sur le serveur depuis l'ouverture
    let cacheOff = !cacheKey;
    let saveTimer = null;
    let closed = false;
    if (cacheKey) {
      try {
        const saved = JSON.parse(storage.getItem(cacheKey) || 'null');
        if (saved && saved.v === 1 && isMap(saved.docs) && isMap(saved.cols)) mirror = { docs: saved.docs, cols: saved.cols };
      } catch (e) {
        /* copie illisible : on repart du serveur */
      }
    }
    function saveNow() {
      clearTimeout(saveTimer);
      saveTimer = null;
      if (cacheOff) return;
      try {
        storage.setItem(cacheKey, JSON.stringify({ v: 1, docs: mirror.docs, cols: mirror.cols }));
      } catch (e) {
        // Plus de place sur l'appareil : mieux vaut aucune copie qu'une copie incomplète.
        cacheOff = true;
        try {
          storage.removeItem(cacheKey);
        } catch (_) {
          /* stockage indisponible */
        }
      }
    }
    function save() {
      if (cacheOff || saveTimer) return;
      saveTimer = setTimeout(saveNow, 400);
      if (saveTimer && saveTimer.unref) saveTimer.unref();
    }

    /* ----- Instantanés ----- */
    const meta = (fromCache) => ({ fromCache, hasPendingWrites: false });
    const docSnap = (path, data, fromCache) => ({ id: last(path), exists: data !== undefined, data: () => data, metadata: meta(fromCache) });
    const colDocs = (path) => {
      const prefix = path + '/';
      return Object.keys(mirror.docs)
        .filter((p) => p.startsWith(prefix) && p.indexOf('/', prefix.length) < 0)
        .sort();
    };
    const colSnap = (path, fromCache) => {
      const list = colDocs(path).map((p) => docSnap(p, mirror.docs[p], fromCache));
      return { size: list.length, empty: !list.length, docs: list, metadata: meta(fromCache), docChanges: () => [] };
    };

    /* ----- Lectures sur le serveur ----- */
    async function readDoc(path) {
      const snap = await F.getDoc(F.doc(fdb, path));
      return snap.exists() ? clone(snap.data()) || {} : undefined;
    }
    async function readCol(path) {
      const snap = await F.getDocs(F.collection(fdb, path));
      const out = {};
      snap.forEach((d) => {
        out[d.id] = clone(d.data()) || {};
      });
      return out;
    }

    /* ----- Écritures -----
     * Une relecture qui croise une écriture peut rapporter un état déjà dépassé : on compte les
     * écritures pour écarter ces lectures-là et les refaire.
     */
    let writing = 0;
    let writeSeq = 0;
    let waiters = [];
    const quiet = () => (writing ? new Promise((resolve) => waiters.push(resolve)) : Promise.resolve());
    async function write(op, fn) {
      writing++;
      writeSeq++;
      try {
        await fn();
      } catch (e) {
        throw S.remoteError(e, op);
      } finally {
        writing--;
        writeSeq++;
        if (!writing) {
          const list = waiters;
          waiters = [];
          list.forEach((resolve) => resolve());
        }
      }
    }

    /* ----- Écoutes ----- */
    const listeners = new Set();
    let lastWake = 0;
    const deliver = (L, snap) => {
      try {
        L.next(snap);
      } catch (e) {
        setTimeout(() => {
          throw e;
        });
      }
    };
    // Après une écriture acceptée, les écoutes concernées reçoivent le nouvel état sans relire le serveur.
    function emitLocal(path) {
      const parent = parentOf(path);
      listeners.forEach((L) => {
        const hit = L.kind === 'doc' ? L.path === path : L.path === parent;
        if (!hit || !fresh[L.path]) return;
        Promise.resolve().then(() => {
          if (L.alive) deliver(L, L.kind === 'doc' ? docSnap(path, mirror.docs[path], false) : colSnap(L.path, false));
        });
      });
    }
    async function refresh(L) {
      if (!L.alive || closed) return;
      if (L.busy) {
        L.again = true;
        return;
      }
      L.busy = true;
      let value;
      let ok = false;
      let failure = null;
      try {
        for (let i = 0; i < 5 && L.alive && !ok; i++) {
          await quiet();
          const seq = writeSeq;
          value = await (L.kind === 'doc' ? readDoc(L.path) : readCol(L.path));
          ok = seq === writeSeq && !writing;
        }
      } catch (e) {
        failure = S.remoteError(e);
      }
      L.busy = false;
      if (!L.alive) return;
      if (failure) {
        if (L.onError) {
          try {
            L.onError(failure);
          } catch (e) {
            setTimeout(() => {
              throw e;
            });
          }
        }
      } else if (ok) {
        if (L.kind === 'doc') {
          if (value === undefined) delete mirror.docs[L.path];
          else mirror.docs[L.path] = value;
        } else {
          for (const p of colDocs(L.path)) delete mirror.docs[p];
          for (const id in value) mirror.docs[L.path + '/' + id] = value[id];
          mirror.cols[L.path] = 1;
        }
        fresh[L.path] = 1;
        save();
        deliver(L, L.kind === 'doc' ? docSnap(L.path, mirror.docs[L.path], false) : colSnap(L.path, false));
      }
      if (L.again) {
        L.again = false;
        refresh(L);
      }
    }
    function listen(kind, path, next, onError) {
      const L = { kind, path, next, onError: onError || null, alive: true, busy: false, again: false };
      listeners.add(L);
      // 1. La copie gardée sur l'appareil, si elle existe.
      const known = kind === 'doc' ? mirror.docs[path] !== undefined : !!mirror.cols[path];
      if (known && !fresh[path])
        Promise.resolve().then(() => {
          if (L.alive && !fresh[path]) deliver(L, kind === 'doc' ? docSnap(path, mirror.docs[path], true) : colSnap(path, true));
        });
      // 2. L'état du serveur.
      lastWake = Date.now();
      refresh(L);
      return () => {
        L.alive = false;
        listeners.delete(L);
      };
    }
    function wake(force) {
      if (closed || !listeners.size) return;
      const now = Date.now();
      if (!force && now - lastWake < minGapMs) return;
      lastWake = now;
      listeners.forEach((L) => refresh(L));
    }

    /* ----- Réveils : retour au premier plan, retour du réseau, de loin en loin ----- */
    let timer = null;
    const onVisible = () => {
      if (!win.document.hidden) wake(false);
    };
    const onOnline = () => wake(true);
    const onHide = () => saveNow();
    if (win) {
      win.document.addEventListener('visibilitychange', onVisible);
      win.addEventListener('focus', onVisible);
      win.addEventListener('online', onOnline);
      win.addEventListener('pagehide', onHide);
      if (pollMs) timer = win.setInterval(onVisible, pollMs);
    }

    const doc = (path) => ({
      id: last(path),
      path,
      async get() {
        try {
          return docSnap(path, await readDoc(path), false);
        } catch (e) {
          throw S.remoteError(e);
        }
      },
      // Remplace le document.
      async set(data) {
        const value = clone(data) || {};
        await write('set', () => F.setDoc(F.doc(fdb, path), value));
        mirror.docs[path] = value;
        save();
        emitLocal(path);
      },
      // Fusionne en profondeur ; échoue si le document n'existe pas.
      async update(patch) {
        const list = S.patchLeaves(clone(patch) || {});
        const ref = F.doc(fdb, path);
        if (!list.length) {
          // Rien à écrire : on vérifie seulement que le document existe, comme le ferait une vraie modification.
          let exists;
          try {
            exists = (await F.getDoc(ref)).exists();
          } catch (e) {
            throw S.remoteError(e);
          }
          if (!exists) throw S.remoteError({ code: 'not-found' }, 'update');
          return;
        }
        for (const part of chunks(list, chunkSize)) {
          const args = [];
          for (const leaf of part) args.push(new F.FieldPath(...leaf[0]), leaf[1]);
          await write('update', () => F.updateDoc(ref, ...args));
          if (mirror.docs[path] !== undefined) {
            let next = mirror.docs[path];
            for (const leaf of part) next = withLeaf(next, leaf[0], 0, leaf[1]);
            mirror.docs[path] = next;
          }
        }
        save();
        emitLocal(path);
      },
      async delete() {
        await write('delete', () => F.deleteDoc(F.doc(fdb, path)));
        delete mirror.docs[path];
        save();
        emitLocal(path);
      },
      onSnapshot: (next, onError) => listen('doc', path, next, onError),
    });

    return {
      doc,
      collection: (path) => ({
        path,
        doc: (id) => doc(path + '/' + id),
        async get() {
          let value;
          try {
            value = await readCol(path);
          } catch (e) {
            throw S.remoteError(e);
          }
          const list = Object.keys(value)
            .sort()
            .map((id) => docSnap(path + '/' + id, value[id], false));
          return { size: list.length, empty: !list.length, docs: list, metadata: meta(false), docChanges: () => [] };
        },
        onSnapshot: (next, onError) => listen('col', path, next, onError),
      }),
      // Relit tout de suite ce qui est écouté.
      refresh: () => wake(true),
      // Écrit la copie locale sans attendre (avant de quitter la page).
      flush: saveNow,
      close() {
        closed = true;
        saveNow();
        listeners.forEach((L) => (L.alive = false));
        listeners.clear();
        if (win) {
          win.document.removeEventListener('visibilitychange', onVisible);
          win.removeEventListener('focus', onVisible);
          win.removeEventListener('online', onOnline);
          win.removeEventListener('pagehide', onHide);
          if (timer) win.clearInterval(timer);
        }
      },
      _mirror: () => mirror,
    };
  };
})((typeof window !== 'undefined' ? window : globalThis).Seuil);
