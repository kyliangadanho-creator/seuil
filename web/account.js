/* Seuil — account.js (site autonome)
 * Le compte : une adresse e-mail et un mot de passe, gérés par le service de comptes du site
 * (Firebase Authentication). L'adresse doit être confirmée par un lien reçu par e-mail :
 * c'est seulement ensuite que l'espace de données s'ouvre.
 *
 * États : loading → signedOut | unverified | ready, et demo (exemple, sans compte).
 * Seuil ne voit jamais le mot de passe en dehors du formulaire : il part directement au service.
 */
(function (S) {
  'use strict';
  const win = window;
  const FB = win.SeuilFirebase || null;
  const conf = win.SEUIL_CONFIG || {};
  const fbConf = conf.firebase && conf.firebase.apiKey && conf.firebase.projectId ? conf.firebase : null;
  const emu = conf.emulators || null;
  const HINT = 'seuil:compte';
  const MIN_PASSWORD = 8;
  const RESEND_MS = 60000;

  const st = { phase: 'loading', configured: !!(FB && fbConf), uid: null, email: '', view: 'signin', mailError: null, mailSent: false, notice: null, resendAt: 0, provisional: false };
  const subs = new Set();
  let cached = null;
  const emit = () => {
    cached = null;
    Array.from(subs).forEach((fn) => fn());
  };

  let storage = null;
  let auth = null;
  let fdb = null;
  let remote = null; // { uid, db }
  let booted = false;
  let bootTimer = null;
  let userSeq = 0;
  let stopWatch = () => {};
  let checking = null;
  let leaving = false; // la personne referme elle-même sa session (ou abandonne une inscription)

  /* ---------- Messages ---------- */
  const WRONG = 'Adresse e-mail ou mot de passe incorrect.';
  const ENDED = 'Ta session a pris fin sur cet appareil. Reconnecte-toi pour retrouver ton espace.';
  const MISCONFIGURED = 'Ce site est mal configuré. Préviens la personne qui le gère.';
  const MESSAGES = {
    'auth/invalid-email': 'Cette adresse e-mail n’a pas l’air valide.',
    'auth/missing-email': 'Saisis ton adresse e-mail.',
    'auth/missing-password': 'Saisis ton mot de passe.',
    'auth/weak-password': 'Mot de passe trop court : ' + MIN_PASSWORD + ' caractères au minimum.',
    'auth/password-does-not-meet-requirements': 'Ce mot de passe ne respecte pas les règles demandées par le site.',
    'auth/email-already-in-use': 'Un compte existe déjà avec cette adresse. Connecte-toi, ou demande un nouveau mot de passe.',
    'auth/invalid-credential': WRONG,
    'auth/invalid-login-credentials': WRONG,
    'auth/wrong-password': WRONG,
    'auth/user-not-found': WRONG,
    'auth/user-mismatch': WRONG,
    'auth/user-disabled': 'Ce compte a été désactivé.',
    'auth/too-many-requests': 'Trop de tentatives. Patiente quelques minutes, puis réessaie.',
    'auth/network-request-failed': 'Pas de connexion. Vérifie ton réseau, puis réessaie.',
    'auth/operation-not-allowed': 'La connexion par e-mail n’est pas activée sur ce site.',
    'auth/admin-restricted-operation': 'Les inscriptions sont fermées sur ce site.',
    'auth/requires-recent-login': 'Par sécurité, reconnecte-toi, puis recommence.',
    'auth/user-token-expired': 'Ta session a expiré. Reconnecte-toi.',
    'auth/quota-exceeded': 'Trop d’e-mails envoyés aujourd’hui depuis ce site. Réessaie demain.',
    'auth/configuration-not-found': 'Ce site n’est pas encore prêt : son service de comptes n’est pas activé.',
    'auth/invalid-api-key': MISCONFIGURED,
    'auth/api-key-not-valid.-please-pass-a-valid-api-key.': MISCONFIGURED,
    'auth/app-not-authorized': MISCONFIGURED,
    'auth/unauthorized-domain': MISCONFIGURED,
    'seuil/not-configured': 'La connexion n’est pas encore activée sur ce site.',
    'seuil/cooldown': 'Un e-mail vient déjà de partir. Patiente un instant avant d’en demander un autre.',
    'seuil/mail-busy': 'Le service d’envoi demande de patienter. Attends une minute, puis redemande l’e-mail.',
    'seuil/data': 'Tes données n’ont pas pu être effacées. Vérifie ta connexion, puis réessaie.',
  };
  function fail(e) {
    if (e && e.seuilAccount) return e;
    const code = (e && typeof e.code === 'string' && e.code) || 'unknown';
    const err = new Error(MESSAGES[code] || 'Quelque chose n’a pas marché. Réessaie dans un instant.');
    err.code = code;
    err.seuilAccount = true;
    return err;
  }
  const failCode = (code) => fail({ code });
  const dismiss = () => {
    leaving = false;
    if (!st.notice) return;
    st.notice = null;
    emit();
  };
  const need = () => {
    if (!auth) throw failCode('seuil/not-configured');
  };

  /* ---------- Ce qui reste sur l'appareil ---------- */
  const readHint = () => {
    try {
      const h = JSON.parse(storage.getItem(HINT) || 'null');
      return h && typeof h.uid === 'string' && h.uid ? h : null;
    } catch (e) {
      return null;
    }
  };
  const writeHint = () => {
    try {
      storage.setItem(HINT, JSON.stringify({ v: 1, uid: st.uid, email: st.email }));
    } catch (e) {
      /* stockage indisponible : l'ouverture sera seulement un peu plus lente */
    }
  };
  // À la fin d'une session, plus rien de la personne ne reste sur l'appareil.
  function clearLocal(uid) {
    if (remote) {
      try {
        remote.db.close();
      } catch (e) {
        /* déjà fermé */
      }
      remote = null;
    }
    try {
      storage.removeItem(HINT);
      if (uid) {
        storage.removeItem('seuil:cache:' + uid);
        storage.removeItem('seuil:outbox:' + uid);
      }
    } catch (e) {
      /* stockage indisponible */
    }
  }

  /* ---------- Liens envoyés par e-mail ----------
   * Après le clic, le service peut proposer un retour vers le site — seulement si le domaine du site
   * figure dans sa liste de domaines autorisés. On consulte cette liste avant d'envoyer, et on ne fait
   * qu'une demande : le service compte aussi les demandes qu'il refuse, et rejette alors la suivante
   * (« trop de tentatives ») si elle arrive dans la minute.
   */
  const siteUrl = () => location.origin + location.pathname;
  const idBase = (emu && emu.auth ? emu.auth.replace(/\/$/, '') + '/' : 'https://') + 'identitytoolkit.googleapis.com';
  let returnOk = null; // le service accepte-t-il un retour vers ce site ? (null : pas encore demandé)
  let returnAsk = null;
  function canReturn() {
    if (returnOk !== null) return Promise.resolve(returnOk);
    if (!returnAsk) {
      const ask = fetch(idBase + '/v1/projects?key=' + encodeURIComponent(fbConf.apiKey))
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!data || !Array.isArray(data.authorizedDomains)) return false;
          const host = location.hostname.toLowerCase();
          returnOk = data.authorizedDomains.some((d) => String(d).toLowerCase() === host);
          return returnOk;
        })
        .catch(() => false);
      // Sans réponse rapide, l'e-mail part sans lien de retour : mieux vaut cela que le retenir.
      const giveUp = new Promise((resolve) => setTimeout(() => resolve(false), 4000));
      returnAsk = Promise.race([ask, giveUp]).then((ok) => {
        returnAsk = null;
        return ok;
      });
    }
    return returnAsk;
  }
  async function withReturn(send) {
    if (!(await canReturn())) return send(undefined);
    try {
      return await send({ url: siteUrl(), handleCodeInApp: false });
    } catch (e) {
      const code = e && e.code;
      if (code !== 'auth/unauthorized-continue-uri' && code !== 'auth/invalid-continue-uri' && code !== 'auth/missing-continue-uri') throw e;
      // La liste a changé entre-temps : la prochaine demande partira sans lien de retour.
      returnOk = false;
      throw failCode('seuil/mail-busy');
    }
  }
  async function sendVerification(user) {
    try {
      await withReturn((settings) => FB.auth.sendEmailVerification(user, settings));
    } catch (e) {
      const code = e && e.code;
      if (code !== 'auth/too-many-requests' && code !== 'seuil/mail-busy') throw e;
      // Une demande refusée compte aussi : on laisse passer le délai avant de proposer un nouvel envoi.
      st.resendAt = Date.now() + RESEND_MS;
      throw failCode('seuil/mail-busy');
    }
    st.resendAt = Date.now() + RESEND_MS;
    st.mailError = null;
    st.mailSent = true;
  }

  /* ---------- Suivi de l'état du compte ---------- */
  async function onUser(user) {
    booted = true;
    clearTimeout(bootTimer);
    const seq = ++userSeq;
    if (!user) {
      const had = st.uid;
      stopWatch();
      st.uid = null;
      st.email = '';
      st.provisional = false;
      st.mailError = null;
      st.mailSent = false;
      // Session refermée sans que la personne l'ait demandé ici : mot de passe changé ou compte
      // supprimé depuis un autre appareil, déconnexion dans un autre onglet.
      st.notice = had && !leaving && st.phase !== 'loading' ? ENDED : null;
      if (st.notice) st.view = 'signin';
      leaving = false;
      if (st.phase !== 'demo') st.phase = 'signedOut';
      emit(); // la session de données s'arrête ici, avant le ménage
      clearLocal(had);
      return;
    }
    st.email = user.email || '';
    st.notice = null;
    leaving = false;
    if (!user.emailVerified) {
      st.uid = user.uid;
      st.provisional = false;
      st.phase = 'unverified';
      emit();
      watchVerification();
      return;
    }
    // Adresse vérifiée : le jeton de session doit le dire aussi, sinon la base refuse l'accès.
    try {
      const res = await FB.auth.getIdTokenResult(user);
      if (!res.claims || !res.claims.email_verified) await FB.auth.getIdToken(user, true);
    } catch (e) {
      /* hors connexion : la copie gardée sur l'appareil servira en attendant */
    }
    if (seq !== userSeq) return;
    stopWatch();
    st.uid = user.uid;
    st.provisional = false;
    st.phase = 'ready';
    writeHint();
    emit();
  }

  // Tant que l'adresse n'est pas confirmée, on regarde de temps en temps si c'est fait
  // (le lien a pu être ouvert sur un autre appareil).
  function watchVerification() {
    stopWatch();
    let n = 0;
    const look = () => {
      if (!document.hidden) checkVerified(true).catch(() => {});
    };
    const timer = setInterval(() => {
      n++;
      if (n <= 60 || n % 5 === 0) look();
    }, 4000);
    document.addEventListener('visibilitychange', look);
    win.addEventListener('focus', look);
    stopWatch = () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      win.removeEventListener('focus', look);
      stopWatch = () => {};
    };
  }
  function checkVerified(quiet) {
    need();
    const user = auth.currentUser;
    if (!user) return Promise.resolve(false);
    if (checking) return checking;
    checking = (async () => {
      try {
        await FB.auth.reload(user);
      } catch (e) {
        if (quiet) return false;
        throw fail(e);
      }
      if (auth.currentUser !== user || !user.emailVerified) return false;
      try {
        await FB.auth.getIdToken(user, true);
      } catch (e) {
        /* le jeton sera renouvelé à la première lecture */
      }
      stopWatch();
      st.uid = user.uid;
      st.email = user.email || '';
      st.phase = 'ready';
      writeHint();
      emit();
      return true;
    })();
    const done = () => {
      checking = null;
    };
    checking.then(done, done);
    return checking;
  }

  const reauth = async (password) => {
    const user = auth.currentUser;
    if (!user) throw failCode('auth/user-token-expired');
    if (!password) throw failCode('auth/missing-password');
    try {
      await FB.auth.reauthenticateWithCredential(user, FB.auth.EmailAuthProvider.credential(user.email, password));
    } catch (e) {
      throw fail(e);
    }
    return user;
  };
  // Une adresse vide ou visiblement mal formée est refusée ici, sans rien envoyer au service.
  const cleanEmail = (email) => {
    email = String(email || '').trim();
    if (!email) throw failCode('auth/missing-email');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw failCode('auth/invalid-email');
    return email;
  };

  S.account = {
    getState: () => cached || (cached = Object.assign({}, st)),
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    minPassword: MIN_PASSWORD,
    siteUrl,

    start(opts) {
      storage = opts.storage;
      if (!st.configured) {
        st.phase = 'signedOut';
        emit();
        return;
      }
      try {
        const app = FB.app.initializeApp(fbConf);
        auth = FB.auth.initializeAuth(app, { persistence: [FB.auth.indexedDBLocalPersistence, FB.auth.browserLocalPersistence] });
        auth.languageCode = 'fr';
        if (emu && emu.auth) FB.auth.connectAuthEmulator(auth, emu.auth, { disableWarnings: true });
        fdb = FB.fs.initializeFirestore(app, { ignoreUndefinedProperties: true });
        if (emu && emu.firestore) {
          const at = emu.firestore.lastIndexOf(':');
          FB.fs.connectFirestoreEmulator(fdb, emu.firestore.slice(0, at), +emu.firestore.slice(at + 1));
        }
        FB.fs.setLogLevel('silent');
      } catch (e) {
        auth = null;
        st.configured = false;
        st.phase = 'signedOut';
        emit();
        return;
      }
      // Une personne déjà connectée sur cet appareil retrouve son espace tout de suite, même sur un
      // réseau lent : le service confirmera (ou non) sa session juste après.
      const hint = readHint();
      if (hint) {
        st.uid = hint.uid;
        st.email = typeof hint.email === 'string' ? hint.email : '';
        st.provisional = true;
        st.phase = 'ready';
        emit();
      } else
        bootTimer = setTimeout(() => {
          if (booted || st.phase !== 'loading') return;
          st.phase = 'signedOut';
          emit();
        }, 15000);
      FB.auth.onAuthStateChanged(auth, onUser);
    },

    // L'espace de données de la personne connectée, tel que la session de l'app l'attend.
    space() {
      if (!st.uid || !fdb) return null;
      if (!remote || remote.uid !== st.uid) {
        if (remote) remote.db.close();
        remote = { uid: st.uid, db: S.makeRemoteDb({ fs: FB.fs, db: fdb, storage, cacheKey: 'seuil:cache:' + st.uid, window: win }) };
      }
      return { uid: st.uid, db: remote.db, root: 'users/' + st.uid + '/seuil', cacheReadyMs: 1200, monthMaxItems: 1500, confirm: () => S.account.confirm() };
    },
    // Ce compte existe-t-il toujours ? Il a pu être supprimé (ou son mot de passe changé) depuis un
    // autre appareil, alors que celui-ci garde pour quelques minutes encore un droit d'accès valable.
    // S'il n'existe plus, la session se referme ici : rien ne doit être recréé à son nom.
    async confirm() {
      need();
      if (auth.authStateReady) await auth.authStateReady();
      const user = auth.currentUser;
      if (!user) throw failCode('auth/user-token-expired');
      try {
        await FB.auth.reload(user);
      } catch (e) {
        const code = e && e.code;
        if (code !== 'auth/user-not-found' && code !== 'auth/user-token-expired' && code !== 'auth/user-disabled') return; // sans réseau : rien à confirmer
        if (auth.currentUser === user) {
          try {
            await FB.auth.signOut(auth);
          } catch (_) {
            /* la session locale sera refermée au prochain chargement */
          }
        }
        throw fail(e);
      }
    },

    async signUp(email, password) {
      need();
      dismiss();
      email = cleanEmail(email);
      if (String(password || '').length < MIN_PASSWORD) throw failCode('auth/weak-password');
      let cred;
      st.mailSent = false;
      try {
        cred = await FB.auth.createUserWithEmailAndPassword(auth, email, password);
      } catch (e) {
        throw fail(e);
      }
      try {
        await sendVerification(cred.user);
      } catch (e) {
        // Le compte existe : l'écran suivant propose de renvoyer l'e-mail.
        st.mailError = fail(e).message;
      }
      emit();
    },
    async signIn(email, password) {
      need();
      dismiss();
      email = cleanEmail(email);
      if (!password) throw failCode('auth/missing-password');
      try {
        await FB.auth.signInWithEmailAndPassword(auth, email, password);
      } catch (e) {
        throw fail(e);
      }
    },
    // Ne dit jamais si un compte existe pour cette adresse.
    async sendReset(email) {
      need();
      dismiss();
      email = cleanEmail(email);
      try {
        await withReturn((settings) => FB.auth.sendPasswordResetEmail(auth, email, settings));
      } catch (e) {
        if (e && e.code === 'auth/user-not-found') return;
        throw fail(e);
      }
    },
    async resendVerification() {
      need();
      const user = auth.currentUser;
      if (!user) throw failCode('auth/user-token-expired');
      if (Date.now() < st.resendAt) throw failCode('seuil/cooldown');
      try {
        await sendVerification(user);
      } catch (e) {
        throw fail(e);
      } finally {
        emit();
      }
    },
    checkVerified: () => checkVerified(false),
    // Mauvaise adresse saisie à l'inscription : on abandonne ce compte jamais confirmé.
    async abandon() {
      need();
      const user = auth.currentUser;
      st.view = 'signup';
      if (!user) return;
      leaving = true;
      try {
        if (user.emailVerified) await FB.auth.signOut(auth);
        else await FB.auth.deleteUser(user);
      } catch (e) {
        try {
          await FB.auth.signOut(auth);
        } catch (_) {
          /* la session locale sera refermée au prochain chargement */
        }
      }
    },
    // Renouvelle le droit d'accès (après une vérification d'adresse faite hors connexion, par exemple).
    async renew() {
      if (!auth || !auth.currentUser) return;
      try {
        await FB.auth.getIdToken(auth.currentUser, true);
      } catch (e) {
        /* sans réseau, rien à renouveler */
      }
    },
    async changePassword(current, next) {
      need();
      if (String(next || '').length < MIN_PASSWORD) throw failCode('auth/weak-password');
      const user = await reauth(current);
      try {
        await FB.auth.updatePassword(user, next);
      } catch (e) {
        throw fail(e);
      }
    },
    async signOut() {
      need();
      const uid = st.uid;
      stopWatch();
      st.phase = 'loading';
      emit(); // la session de données s'arrête, plus rien n'est écrit sur l'appareil
      clearLocal(uid);
      try {
        await FB.auth.signOut(auth);
      } finally {
        location.reload();
      }
    },
    // Efface les données enregistrées, puis le compte lui-même.
    async deleteAccount(password) {
      need();
      const user = await reauth(password);
      const uid = user.uid;
      const space = S.account.space();
      st.phase = 'loading';
      emit();
      try {
        if (space && user.emailVerified) {
          const months = await space.db.collection(space.root + '/app/m').get();
          for (const d of months.docs) await space.db.doc(space.root + '/app/m/' + d.id).delete();
          await space.db.doc(space.root + '/app').delete();
        }
      } catch (e) {
        st.phase = user.emailVerified ? 'ready' : 'unverified';
        emit();
        throw failCode('seuil/data');
      }
      try {
        await FB.auth.deleteUser(user);
      } catch (e) {
        st.phase = user.emailVerified ? 'ready' : 'unverified';
        emit();
        throw fail(e);
      }
      clearLocal(uid);
      location.reload();
    },

    /* ----- Exemple, sans compte ----- */
    enterDemo() {
      if (st.phase !== 'signedOut') return;
      st.phase = 'demo';
      emit();
    },
    leaveDemo(view) {
      st.view = view === 'signin' ? 'signin' : 'signup';
      if (st.phase === 'demo') st.phase = 'signedOut';
      emit();
    },
    setView(view) {
      st.view = view;
    },
  };
})(window.Seuil);
