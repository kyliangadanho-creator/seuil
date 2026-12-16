/* Seuil — app.js
 * Démarrage : session de données, navigation par onglets, racine de l'interface.
 */
(function (S) {
  'use strict';
  const { h, render, Component } = window.preact;
  const { useState, useEffect, useLayoutEffect, useRef } = window.preactHooks;
  const html = S.html;
  const { Icon } = S;

  /* ---------- Stockage local, s'il est permis ---------- */
  function safeStorage() {
    try {
      const s = window.localStorage;
      s.setItem('seuil:test', '1');
      s.removeItem('seuil:test');
      return s;
    } catch (e) {
      const mem = {};
      return { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => (mem[k] = String(v)), removeItem: (k) => delete mem[k] };
    }
  }

  /* ---------- Capacités offertes par Claude (fichiers, analyse) : elles arrivent quand elles arrivent ---------- */
  const caps = { downloads: null, sample: null };
  const capSubs = new Set();
  S.caps = {
    getState: () => caps,
    subscribe(fn) {
      capSubs.add(fn);
      return () => capSubs.delete(fn);
    },
  };
  if (window.claude && typeof window.claude.use === 'function') {
    Object.keys(caps).forEach((name) => {
      Promise.resolve()
        .then(() => window.claude.use(name))
        .then(
          (ns) => {
            caps[name] = ns || null;
            capSubs.forEach((fn) => fn());
          },
          () => {}
        );
    });
  }

  /* ---------- Navigation ---------- */
  const ROUTES = { accueil: S.HomeScreen, operations: S.TxScreen, budgets: S.BudgetScreen, bilan: S.ReportScreen, reglages: S.SettingsScreen };
  const TABS = [['accueil', 'Accueil', 'home'], ['operations', 'Opérations', 'list'], null, ['budgets', 'Stop loss', 'shield'], ['bilan', 'Bilan', 'chart']];
  const nav = { route: 'accueil', params: {}, seq: 0, same: false, scroll: {} };
  const navSubs = new Set();
  S.nav = {
    getState: () => nav,
    subscribe(fn) {
      navSubs.add(fn);
      return () => navSubs.delete(fn);
    },
  };
  const fromHash = () => {
    const r = (location.hash || '').slice(1);
    return ROUTES[r] ? r : null;
  };
  S.go = function (route, params) {
    if (!ROUTES[route]) route = 'accueil';
    const el = document.querySelector('.scroller');
    if (el) nav.scroll[nav.route] = el.scrollTop;
    nav.same = nav.route === route;
    nav.route = route;
    nav.params = params || {};
    nav.seq++;
    try {
      if (fromHash() !== route) location.replace('#' + route);
    } catch (e) {
      /* adresse non modifiable ici : la navigation reste interne */
    }
    navSubs.forEach((fn) => fn());
  };
  window.addEventListener('hashchange', () => {
    const r = fromHash();
    if (r && r !== nav.route) S.go(r);
  });
  if (fromHash()) nav.route = fromHash();

  /* ---------- Actions globales ---------- */
  S.startOnboarding = function () {
    const app = S.session.getState();
    if (app.mode === 'real' || app.creating) return;
    // Site autonome, personne de connecté : il faut d'abord un compte.
    if (S.account && app.reason === 'signed_out') return void S.account.leaveDemo('signup');
    // En simple consultation, on n'ouvre pas un parcours qui finirait par un refus.
    if (app.readOnly) return void S.openSheet(S.OwnCopySheet);
    if (!app.canCreate) return void S.toast({ icon: 'offline', kind: 'warn', title: 'Création impossible pour le moment', sub: 'Ton espace n’est pas joignable. Réessaie dans un instant.' });
    S.openSheet(S.OnboardingSheet);
  };
  let demoAck = false;
  // Dans l'exemple, on prévient une fois que rien n'est enregistré.
  // `visit` : les textes pour une personne en visite, qui ne peut pas créer d'espace ici.
  // `guest` : ceux du site autonome, quand personne n'est connecté.
  async function leaveDemo(own, visit, tryLabel, guest) {
    const app = S.session.getState();
    const signedOut = !!S.account && app.reason === 'signed_out' && S.account.getState().configured;
    if (app.mode !== 'demo' || !(app.canCreate || app.readOnly || signedOut)) return true;
    if (demoAck && tryLabel) return true;
    const words = signedOut ? guest : app.readOnly ? visit : own;
    const go = await S.confirm({ title: words[0], text: words[1], confirmLabel: signedOut ? 'Créer mon compte' : app.readOnly ? 'Avoir le mien' : 'Créer mon espace', cancelLabel: tryLabel || 'Plus tard' });
    if (go) {
      S.startOnboarding();
      return false;
    }
    if (!tryLabel) return false;
    demoAck = true;
    return true;
  }
  S.addTx = async function (props) {
    if (!S.session.getState().data) return;
    const own = ['Tu es dans l’exemple', 'Ce que tu ajoutes ici n’est pas enregistré. Crée ton espace pour suivre tes vraies dépenses.'];
    const visit = ['Tu es en visite', 'Ce que tu ajoutes ici n’est pas enregistré. Pour suivre tes vraies dépenses, il te faut ta propre copie de Seuil.'];
    const guest = ['Tu es dans l’exemple', 'Ce que tu ajoutes ici n’est pas enregistré. Crée ton compte pour suivre tes vraies dépenses.'];
    if (!(await leaveDemo(own, visit, 'Essayer ici', guest))) return;
    S.openSheet(S.TxSheet, props || {});
  };
  S.openImport = async function () {
    if (!S.session.getState().data) return;
    const own = ['Crée d’abord ton espace', 'Un relevé s’importe dans ton propre espace : l’exemple affiché n’est jamais enregistré.'];
    const visit = ['Il te faut ta propre copie', 'Un relevé s’importe dans ton propre espace. Ici, tu es en visite : rien ne s’enregistre.'];
    const guest = ['Crée d’abord ton compte', 'Un relevé s’importe dans ton propre espace : l’exemple affiché n’est jamais enregistré.'];
    if (!(await leaveDemo(own, visit, null, guest))) return;
    S.openSheet(S.ImportSheet);
  };

  /* ---------- Structure ---------- */
  function TabBar({ route }) {
    return html`
      <nav class="tabbar" aria-label="Navigation principale">
        ${TABS.map((t) =>
          t
            ? html`<button key=${t[0]} class="tab" aria-current=${route === t[0] ? 'page' : null} onClick=${() => S.go(t[0])}><${Icon} name=${t[2]} size=${22} stroke=${route === t[0] ? 2.3 : 1.9} /><span>${t[1]}</span></button>`
            : html`<button key="add" class="tab-add" aria-label="Ajouter une opération" onClick=${() => S.addTx()}><${Icon} name="plus" size=${26} stroke=${2.4} /></button>`
        )}
      </nav>
    `;
  }
  function Skeleton({ slow }) {
    return html`<div class="shell">
      <div class="scroller">
        <div class="screen" aria-busy="true" aria-label="Chargement de tes données">
          <div class="skel" style="width:52%;height:34px;margin-top:6px"></div>
          <div class="skel" style="height:172px;border-radius:16px"></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div class="skel" style="height:86px;border-radius:16px"></div><div class="skel" style="height:86px;border-radius:16px"></div></div>
          <div class="skel" style="height:250px;border-radius:16px"></div>
          ${slow && html`<p class="hint center" role="status">Connexion à ton espace… c’est plus long que d’habitude.</p>`}
        </div>
      </div>
    </div>`;
  }
  const LOAD_ERR = {
    timeout: 'Ton espace ne répond pas. Vérifie ta connexion, puis réessaie.',
    unavailable: 'Ton espace est momentanément indisponible. Réessaie dans un instant.',
    not_granted: 'L’accès à ton espace de données n’est pas accordé dans cette vue.',
    revoked: 'L’accès à ton espace de données a été retiré.',
    // Site autonome : ce que répond la base de données du site.
    permission_denied: 'L’accès à ton espace a été refusé. Réessaie ; si ça continue, déconnecte-toi puis reconnecte-toi.',
    unauthenticated: 'Ta session a expiré. Déconnecte-toi, puis reconnecte-toi.',
    resource_exhausted: 'Le service est saturé pour aujourd’hui. Réessaie plus tard.',
    not_found: 'Ce site n’est pas encore prêt : sa base de données n’est pas créée.',
    failed_precondition: 'Ce site n’est pas encore prêt : sa base de données n’est pas créée.',
  };
  function ErrorScreen({ app }) {
    // Avec un compte par e-mail, on renouvelle d'abord le droit d'accès ; et on peut toujours se déconnecter.
    const retry = async () => {
      if (S.account) await S.account.renew();
      S.session.retry();
    };
    return html`<div class="shell">
      <div class="scroller" style="display:grid;place-items:center">
        <${S.Empty} icon="offline" title="Chargement impossible" text=${LOAD_ERR[app.errorCode] || 'Tes données n’ont pas pu être chargées.'}>
          <button class="btn btn-primary" onClick=${retry}>Réessayer</button>
          ${S.account && app.account && html`<button class="btn btn-ghost" style="margin-top:4px" onClick=${() => S.account.signOut().catch(() => {})}>Se déconnecter</button>`}
        <//>
      </div>
    </div>`;
  }
  // Une erreur d'affichage ne doit jamais laisser un écran vide.
  class Boundary extends Component {
    constructor() {
      super();
      this.state = { failed: false };
    }
    componentDidCatch(err) {
      if (window.console) console.error(err);
      this.setState({ failed: true });
    }
    render(props, state) {
      if (!state.failed) return props.children;
      return html`<div class="shell">
        <div class="scroller" style="display:grid;place-items:center">
          <${S.Empty} icon="alert" title="Un souci d’affichage" text="Tes données ne sont pas touchées. Recharge la page pour reprendre.">
            <button class="btn btn-primary" onClick=${() => location.reload()}>Recharger</button>
          <//>
        </div>
      </div>`;
    }
  }

  let welcomed = null;
  function App() {
    const app = S.useApp();
    const nv = S.useSource(S.nav);
    const scroller = useRef(null);
    const [entered, setEntered] = useState(false);
    const [, setTick] = useState(0);
    const ready = app.mode === 'real' || app.mode === 'demo';

    // La date change, l'app revient au premier plan, le réseau revient.
    useEffect(() => {
      let day = S.today();
      const check = () => {
        const st = S.session.getState();
        if (S.today() !== day) {
          day = S.today();
          setTick((n) => n + 1);
        }
        if (st.real && st.real.tick) st.real.tick();
      };
      const iv = setInterval(check, 60000);
      const onVisible = () => {
        if (document.hidden) return;
        check();
        const st = S.session.getState();
        if (st.mode === 'real' && (st.data.offline || st.data.sync.state === 'retry')) st.store.retry();
      };
      const onOnline = () => S.session.retry();
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('online', onOnline);
      return () => {
        clearInterval(iv);
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('online', onOnline);
      };
    }, []);
    // Site autonome : à la première connexion, on propose tout de suite de créer l'espace.
    // Un espace absent peut aussi vouloir dire « compte supprimé depuis un autre appareil » :
    // on s'en assure à chaque fois (la session se referme alors d'elle-même).
    useEffect(() => {
      if (!S.account || !app.account || !app.canCreate) return;
      const session = S.session;
      const first = welcomed !== session;
      welcomed = session;
      S.account.confirm().then(
        () => {
          if (first && S.session === session && session.getState().canCreate) S.startOnboarding();
        },
        () => {}
      );
    }, [app.canCreate]);
    // L'entrée chorégraphiée ne joue qu'une fois, à l'ouverture.
    useEffect(() => {
      if (!ready || entered) return undefined;
      const t = setTimeout(() => setEntered(true), 900);
      return () => clearTimeout(t);
    }, [ready]);
    // Chaque onglet retrouve sa position ; retoucher l'onglet courant remonte en haut.
    const lastSeq = useRef(nv.seq);
    useLayoutEffect(() => {
      const el = scroller.current;
      if (!el || lastSeq.current === nv.seq) return;
      lastSeq.current = nv.seq;
      const hasParams = Object.keys(nv.params).length > 0;
      if (nv.same && !hasParams) {
        if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior: S.reducedMotion() ? 'auto' : 'smooth' });
      } else el.scrollTop = hasParams ? 0 : nv.scroll[nv.route] || 0;
    }, [nv.seq]);

    if (app.mode === 'loading') return html`<${Skeleton} slow=${app.slow} />`;
    if (app.mode === 'error') return html`<${ErrorScreen} app=${app} />`;
    if (S.currency().code !== app.data.settings.cur) S.setCurrency(app.data.settings.cur);
    const Screen = ROUTES[nv.route] || S.HomeScreen;
    return html`
      <div class="shell">
        <main class="scroller" ref=${scroller}>
          <div class=${'screen' + (entered ? '' : ' enter')} key=${nv.route}>
            <${Screen} app=${app} nav=${nv} />
          </div>
        </main>
        <${TabBar} route=${nv.route} />
      </div>
      <${S.SheetHost} />
      <${S.Toaster} />
    `;
  }

  /* ---------- Clavier de l'appareil : les feuilles remontent au-dessus ---------- */
  const vv = window.visualViewport;
  if (vv) {
    const setKb = () => document.documentElement.style.setProperty('--kb', Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 'px');
    vv.addEventListener('resize', setKb);
    vv.addEventListener('scroll', setKb);
    setKb();
  }

  /* ---------- Démarrage ---------- */
  const storage = safeStorage();
  const root = document.getElementById('app');
  if (S.account) {
    // Site autonome : la session de données suit le compte. Personne de connecté → écrans de
    // connexion, ou l'exemple seul ; une personne connectée → son espace privé.
    let sessionKey = null;
    const follow = () => {
      const acct = S.account.getState();
      const key = acct.phase === 'ready' ? 'u:' + acct.uid : acct.phase === 'demo' ? 'demo' : null;
      if (key === sessionKey) return;
      sessionKey = key;
      S.closeAllSheets();
      if (S.session) S.session.destroy();
      S.session = null;
      if (!key) return;
      S.session = S.createSession(key === 'demo' ? { demoOnly: 'signed_out', storage } : { account: S.account.space(), storage });
      if (nav.route !== 'accueil') S.go('accueil');
      S.session.start();
    };
    S.account.subscribe(follow);
    const Root = () => {
      const acct = S.useSource(S.account);
      if (!S.session || !(acct.phase === 'ready' || acct.phase === 'demo')) return h(S.AuthScreen, { acct });
      return h(App, { key: sessionKey });
    };
    root.textContent = '';
    render(h(Boundary, null, h(Root)), root);
    S.account.start({ storage });
  } else {
    S.session = S.createSession({ claude: window.claude, storage });
    root.textContent = '';
    render(h(Boundary, null, h(App)), root);
    S.session.start();
  }
})(window.Seuil);
