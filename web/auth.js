/* Seuil — auth.js (site autonome)
 * Écrans de connexion : entrer, créer un compte, confirmer son adresse, mot de passe oublié.
 * Et, dans les réglages, la carte « Compte » : inviter un proche, installer l'app, changer de
 * mot de passe, se déconnecter, supprimer son compte.
 */
(function (S) {
  'use strict';
  const { useState, useEffect, useRef } = window.preactHooks;
  const html = S.html;
  const { Icon, Sheet, Segmented, HoldButton, SectionHd } = S;
  const base = (p) => ({ open: p.open, isTop: p.isTop, onClose: p.onClose });

  /* ---------- Briques ---------- */
  // Le signe de Seuil : des dépenses qui montent, et la limite au-dessus.
  function Mark({ size }) {
    const s = size || 52;
    return html`<svg class="brand-mark" width=${s} height=${s} viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" rx="13" fill="currentColor" />
      <path d="M11 14.5h26" stroke="var(--plane)" stroke-width="3" stroke-linecap="round" fill="none" />
      <rect x="11.5" y="27.5" width="6" height="10" rx="2" fill="var(--plane)" />
      <rect x="21" y="20.5" width="6" height="17" rx="2" fill="var(--plane)" />
      <rect x="30.5" y="24.5" width="6" height="13" rx="2" fill="var(--plane)" />
    </svg>`;
  }
  function Splash() {
    return html`<div class="splash" aria-busy="true" aria-label="Chargement"><${Mark} size=${56} /></div>`;
  }
  function Msg({ kind, text }) {
    const icon = kind === 'err' ? 'alert' : kind === 'ok' ? 'okcircle' : 'info';
    return html`<p class=${'auth-msg ' + (kind || 'info')} role=${kind === 'err' ? 'alert' : 'status'}><${Icon} name=${icon} size=${18} /><span>${text}</span></p>`;
  }
  function EmailField(p) {
    return html`<div class="field">
      <label class="label" for=${p.id}>Adresse e-mail</label>
      <input
        class="input"
        id=${p.id}
        ref=${p.inputRef || null}
        name="email"
        type="email"
        inputmode="email"
        autocomplete=${p.autocomplete || 'email'}
        autocapitalize="none"
        autocorrect="off"
        spellcheck=${false}
        placeholder="toi@exemple.fr"
        value=${p.value}
        onInput=${(e) => p.onInput(e.target.value)}
      />
    </div>`;
  }
  function PasswordField(p) {
    const [show, setShow] = useState(false);
    return html`<div class="field">
      <label class="label" for=${p.id}>${p.label}</label>
      <div class="pw">
        <input
          class="input"
          id=${p.id}
          name=${p.name || 'password'}
          type=${show ? 'text' : 'password'}
          autocomplete=${p.autocomplete}
          autocapitalize="none"
          autocorrect="off"
          spellcheck=${false}
          value=${p.value}
          onInput=${(e) => p.onInput(e.target.value)}
        />
        <button type="button" class="pw-eye" aria-label=${show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed=${show ? 'true' : 'false'} onClick=${() => setShow(!show)}>
          <${Icon} name=${show ? 'eyeoff' : 'eye'} size=${20} />
        </button>
      </div>
      ${p.hint && html`<p class="hint">${p.hint}</p>`}
    </div>`;
  }
  const Busy = ({ on, children }) => html`${on && html`<span class="spin" aria-hidden="true"></span>`}<span>${children}</span>`;

  /* ---------- Personne de connecté : entrer, créer un compte, mot de passe oublié ---------- */
  function Entry({ acct }) {
    const [mode, setMode] = useState(acct.view === 'signup' ? 'signup' : 'signin'); // signin | signup | forgot | sent
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const emailRef = useRef(null);
    const alive = useRef(true);
    useEffect(
      () => () => {
        alive.current = false;
      },
      []
    );
    const go = (next) => {
      setMode(next);
      setError(null);
      S.account.setView(next === 'signup' ? 'signup' : 'signin');
    };
    useEffect(() => {
      if (mode === 'forgot' && emailRef.current) emailRef.current.focus({ preventScroll: true });
    }, [mode]);

    const submit = async (e) => {
      e.preventDefault();
      if (busy) return;
      setError(null);
      setBusy(true);
      try {
        if (mode === 'signup') await S.account.signUp(email, password);
        else if (mode === 'signin') await S.account.signIn(email, password);
        else {
          await S.account.sendReset(email);
          if (alive.current) {
            setBusy(false);
            setMode('sent');
          }
        }
        // Connexion réussie : l'écran change tout seul, le bouton reste occupé d'ici là.
      } catch (err) {
        S.haptic('warn');
        if (alive.current) {
          setError((err && err.message) || 'Quelque chose n’a pas marché. Réessaie dans un instant.');
          setBusy(false);
        }
      }
    };

    const brand = html`<header class="auth-brand">
      <${Mark} />
      <div>
        <h1 class="auth-name">Seuil</h1>
        <p class="auth-tag">Ton argent, avec des limites claires.</p>
      </div>
    </header>`;
    const demo = html`<div class="auth-or" aria-hidden="true">ou</div>
      <button class="btn btn-secondary btn-full" onClick=${() => S.account.enterDemo()}>Voir un exemple</button>`;

    if (!acct.configured)
      return html`<div class="auth-box">
        ${brand}
        <${Msg} kind="info" text="La connexion n’est pas encore activée sur ce site. En attendant, tu peux découvrir l’app avec des données d’exemple." />
        <button class="btn btn-primary btn-full" onClick=${() => S.account.enterDemo()}>Voir un exemple</button>
        <p class="hint center">Dans l’exemple, rien n’est enregistré.</p>
      </div>`;

    if (mode === 'sent')
      return html`<div class="auth-box" key="sent">
        <div class="auth-icon"><${Icon} name="mail" size=${26} /></div>
        <div>
          <h1 class="auth-title">Regarde ta boîte mail</h1>
          <p class="auth-text">Si un compte existe pour <b>${email.trim()}</b>, un lien vient de partir pour choisir un nouveau mot de passe. Pense à regarder dans les indésirables.</p>
        </div>
        <button class="btn btn-primary btn-full" onClick=${() => go('signin')}>Retour à la connexion</button>
      </div>`;

    if (mode === 'forgot')
      return html`<div class="auth-box" key="forgot">
        <div class="auth-icon"><${Icon} name="key" size=${26} /></div>
        <div>
          <h1 class="auth-title">Mot de passe oublié</h1>
          <p class="auth-text">Saisis ton adresse : tu recevras un lien pour en choisir un nouveau.</p>
        </div>
        <form class="auth-form" onSubmit=${submit} novalidate>
          <${EmailField} id="auth-email" value=${email} onInput=${setEmail} inputRef=${emailRef} autocomplete="username" />
          ${error && html`<${Msg} kind="err" text=${error} />`}
          <button class="btn btn-primary btn-full" type="submit" disabled=${busy} aria-busy=${busy ? 'true' : null}><${Busy} on=${busy}>Envoyer le lien<//></button>
          <button type="button" class="link auth-link" onClick=${() => go('signin')}>Retour à la connexion</button>
        </form>
      </div>`;

    const signup = mode === 'signup';
    return html`<div class="auth-box" key="entry">
      ${brand}
      <${Segmented}
        label="Connexion ou création de compte"
        value=${mode}
        options=${[
          { value: 'signin', label: 'Connexion' },
          { value: 'signup', label: 'Créer un compte' },
        ]}
        onChange=${go}
      />
      <form class="auth-form" onSubmit=${submit} novalidate>
        <div>
          <${EmailField} id="auth-email" value=${email} onInput=${setEmail} autocomplete=${signup ? 'email' : 'username'} />
          <${PasswordField}
            id="auth-password"
            label="Mot de passe"
            value=${password}
            onInput=${setPassword}
            autocomplete=${signup ? 'new-password' : 'current-password'}
            hint=${signup ? S.account.minPassword + ' caractères au minimum.' : null}
          />
        </div>
        ${error ? html`<${Msg} kind="err" text=${error} />` : acct.notice ? html`<${Msg} kind="info" text=${acct.notice} />` : null}
        <button class="btn btn-primary btn-full" type="submit" disabled=${busy} aria-busy=${busy ? 'true' : null}>
          <${Busy} on=${busy}>${signup ? 'Créer mon compte' : 'Se connecter'}<//>
        </button>
        ${signup ? html`<p class="hint center" key="h">Tu recevras un e-mail pour confirmer ton adresse.</p>` : html`<button type="button" class="link auth-link" key="f" onClick=${() => go('forgot')}>Mot de passe oublié ?</button>`}
      </form>
      ${demo}
      <p class="hint center">Chaque compte a son espace privé. Seuil ne se connecte pas à ta banque.</p>
    </div>`;
  }

  /* ---------- Compte créé, adresse pas encore confirmée ---------- */
  function Verify({ acct }) {
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null);
    const [now, setNow] = useState(Date.now());
    const alive = useRef(true);
    useEffect(() => {
      const t = setInterval(() => setNow(Date.now()), 1000);
      return () => {
        alive.current = false;
        clearInterval(t);
      };
    }, []);
    const wait = Math.min(60, Math.max(0, Math.ceil((acct.resendAt - now) / 1000)));
    const check = async () => {
      if (busy) return;
      setBusy(true);
      setMsg(null);
      try {
        const ok = await S.account.checkVerified();
        if (!ok && alive.current) setMsg({ kind: 'info', text: 'Pas encore confirmée. Ouvre le lien reçu par e-mail, puis reviens ici.' });
      } catch (err) {
        if (alive.current) setMsg({ kind: 'err', text: err.message });
      }
      if (alive.current) setBusy(false);
    };
    const resend = async () => {
      setMsg(null);
      try {
        await S.account.resendVerification();
        if (alive.current) setMsg({ kind: 'ok', text: 'E-mail renvoyé. Il peut mettre une minute à arriver.' });
      } catch (err) {
        if (alive.current) setMsg({ kind: 'err', text: err.message });
      }
    };
    const shown = msg || (acct.mailError ? { kind: 'err', text: 'L’e-mail n’a pas pu partir. ' + acct.mailError } : null);
    return html`<div class="auth-box">
      <div class="auth-icon"><${Icon} name="mail" size=${26} /></div>
      <div>
        <h1 class="auth-title">Confirme ton adresse</h1>
        <p class="auth-text">
          ${acct.mailSent
            ? html`Un lien vient de partir à <b>${acct.email}</b>. Ouvre-le pour activer ton compte : cette page s’en apercevra toute seule.`
            : acct.mailError
              ? html`Ton compte est créé, mais le lien de confirmation pour <b>${acct.email}</b> n’est pas encore parti.`
              : html`Ton compte attend d’être confirmé. Ouvre le lien reçu par e-mail à <b>${acct.email}</b> : cette page s’en apercevra toute seule.`}
        </p>
      </div>
      ${shown && html`<${Msg} kind=${shown.kind} text=${shown.text} />`}
      <div class="auth-actions">
        <button class="btn btn-primary btn-full" disabled=${busy} aria-busy=${busy ? 'true' : null} onClick=${check}><${Busy} on=${busy}>J’ai ouvert le lien<//></button>
        <button class="btn btn-secondary btn-full" disabled=${wait > 0} onClick=${resend}>${wait > 0 ? 'Renvoyer l’e-mail dans ' + wait + ' s' : 'Renvoyer l’e-mail'}</button>
      </div>
      <p class="hint center">Rien reçu ? Regarde dans les courriers indésirables.</p>
      <button type="button" class="link auth-link" onClick=${() => S.account.abandon()}>Utiliser une autre adresse</button>
    </div>`;
  }

  function AuthScreen({ acct }) {
    if (acct.phase !== 'signedOut' && acct.phase !== 'unverified') return html`<${Splash} />`;
    return html`<div class="shell">
      <main class="auth-scroll">
        <div class="auth">${acct.phase === 'unverified' ? html`<${Verify} acct=${acct} />` : html`<${Entry} acct=${acct} />`}</div>
      </main>
    </div>`;
  }

  /* ---------- Dans l'app : feuilles du compte ---------- */
  function PasswordSheet(p) {
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const save = async (e) => {
      if (e) e.preventDefault();
      if (busy) return;
      setError(null);
      setBusy(true);
      try {
        await S.account.changePassword(current, next);
        S.haptic('ok');
        S.toast({ icon: 'check', kind: 'good', title: 'Mot de passe modifié', sub: 'Utilise-le à ta prochaine connexion.' });
        p.onClose();
      } catch (err) {
        S.haptic('warn');
        setError(err.message);
        setBusy(false);
      }
    };
    return html`
      <${Sheet} ...${base(p)} locked=${busy} title="Changer de mot de passe" footer=${html`<button class="btn btn-primary" disabled=${busy} aria-busy=${busy ? 'true' : null} onClick=${save}><${Busy} on=${busy}>Enregistrer<//></button>`}>
        <form onSubmit=${save} novalidate>
          <${PasswordField} id="pw-current" name="current-password" label="Mot de passe actuel" value=${current} onInput=${setCurrent} autocomplete="current-password" />
          <${PasswordField} id="pw-next" name="new-password" label="Nouveau mot de passe" value=${next} onInput=${setNext} autocomplete="new-password" hint=${S.account.minPassword + ' caractères au minimum.'} />
          ${error && html`<div style="margin-top:14px"><${Msg} kind="err" text=${error} /></div>`}
          <button type="submit" hidden></button>
        </form>
      <//>
    `;
  }
  function DeleteAccountSheet(p) {
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const run = async () => {
      if (busy) return;
      setError(null);
      setBusy(true);
      try {
        await S.account.deleteAccount(password); // la page se recharge une fois le compte supprimé
      } catch (err) {
        S.haptic('warn');
        setError(err.message);
        setBusy(false);
      }
    };
    return html`
      <${Sheet}
        ...${base(p)}
        locked=${busy}
        title="Supprimer mon compte"
        footer=${html`<${HoldButton} class="btn btn-crit" icon="trash" label=${busy ? 'Suppression…' : 'Supprimer définitivement'} disabled=${busy || !password} onConfirm=${run} />`}
      >
        <p class="hint" style="margin:0 0 16px;font-size:14px">Tes opérations, tes catégories et tes réglages seront effacés, puis ton compte supprimé. C’est définitif : exporte d’abord une sauvegarde si tu veux garder une trace.</p>
        <${PasswordField} id="del-password" label="Ton mot de passe, pour confirmer" value=${password} onInput=${setPassword} autocomplete="current-password" />
        ${error && html`<div style="margin-top:14px"><${Msg} kind="err" text=${error} /></div>`}
      <//>
    `;
  }
  function LinkSheet(p) {
    const field = useRef(null);
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(p.url);
        S.toast({ icon: 'copy', kind: 'good', title: 'Lien copié' });
        p.onClose();
      } catch (e) {
        if (field.current) {
          field.current.focus();
          field.current.select();
        }
        S.toast({ icon: 'info', title: 'Copie automatique impossible', sub: 'Le lien est sélectionné : copie-le à la main.' });
      }
    };
    return html`
      <${Sheet} ...${base(p)} title="Inviter un proche" footer=${html`<button class="btn btn-primary" onClick=${copy}><${Icon} name="copy" size=${18} />Copier le lien</button>`}>
        <p class="hint" style="margin:0 0 12px;font-size:14px">Envoie ce lien à ton proche. Il crée son propre compte avec son adresse e-mail : son espace est privé, il ne voit jamais le tien.</p>
        <input class="input" ref=${field} readonly aria-label="Lien du site" value=${p.url} onFocus=${(e) => e.target.select()} />
      <//>
    `;
  }
  async function invite() {
    const url = S.account.siteUrl();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Seuil', text: 'Je suis mes dépenses avec Seuil. Crée ton compte, ton espace sera privé :', url });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    S.openSheet(LinkSheet, { url });
  }
  function InstallSheet(p) {
    const pwa = S.useSource(S.pwa);
    const [os, setOs] = useState(pwa.ios ? 'ios' : 'android');
    const steps =
      os === 'ios'
        ? [
            ['Ouvre ce site dans Safari', 'Sur iPhone, l’installation se fait depuis Safari.'],
            ['Touche le bouton Partager', 'Le carré avec une flèche vers le haut, en bas de l’écran.'],
            ['Choisis « Sur l’écran d’accueil »', 'Puis « Ajouter ». L’icône Seuil apparaît avec tes autres apps.'],
          ]
        : [
            ['Ouvre ce site dans Chrome', 'Ou dans le navigateur de ton téléphone.'],
            ['Ouvre le menu ⋮, en haut à droite', 'Les trois points à côté de la barre d’adresse.'],
            ['Choisis « Installer l’application »', 'Ou « Ajouter à l’écran d’accueil », selon le téléphone.'],
          ];
    return html`
      <${Sheet} ...${base(p)} title="Installer Seuil" footer=${html`<button class="btn btn-primary" onClick=${p.onClose}>Compris</button>`}>
        <p class="hint" style="margin:0 0 14px;font-size:14px">Une fois installé, Seuil s’ouvre en plein écran depuis ton écran d’accueil, comme une app, et reste consultable sans réseau.</p>
        <${Segmented}
          label="Type de téléphone"
          value=${os}
          options=${[
            { value: 'ios', label: 'iPhone' },
            { value: 'android', label: 'Android' },
          ]}
          onChange=${setOs}
        />
        <div style="margin-top:18px"><${S.HowTo} steps=${steps} /></div>
      <//>
    `;
  }
  async function install() {
    const res = await S.pwa.install();
    if (res === null) S.openSheet(InstallSheet);
    else if (res) S.toast({ icon: 'check', kind: 'good', title: 'Seuil est installé', sub: 'Retrouve-le sur ton écran d’accueil.' });
  }
  async function signOutFlow() {
    const app = S.session ? S.session.getState() : null;
    const waiting = app && app.mode === 'real' ? app.data.sync.waiting : 0;
    const ok = await S.confirm(
      waiting
        ? { title: 'Se déconnecter quand même ?', text: S.count(waiting, 'modification n’a pas encore été envoyée : elle sera perdue', 'modifications n’ont pas encore été envoyées : elles seront perdues') + '.', confirmLabel: 'Se déconnecter', danger: true }
        : { title: 'Se déconnecter ?', text: 'Tes données restent dans ton espace : tu les retrouveras en te reconnectant.', confirmLabel: 'Se déconnecter' }
    );
    if (!ok) return;
    try {
      await S.account.signOut();
    } catch (e) {
      S.toast({ icon: 'alert', kind: 'crit', title: 'Déconnexion impossible', sub: 'Réessaie dans un instant.' });
    }
  }

  /* ---------- Dans l'app : carte « Compte » des réglages ---------- */
  function SiteAccountCard({ app }) {
    const acct = S.useSource(S.account);
    const pwa = S.useSource(S.pwa);
    const Row = S.SettingsRow;
    const installRow = !pwa.installed && html`<${Row} icon="phone" title="Installer sur mon téléphone" sub="Seuil s’ouvre comme une app, depuis l’écran d’accueil" onClick=${install} />`;
    if (acct.phase !== 'ready' || !app.account) {
      // Exemple, sans compte.
      return html`
        <${SectionHd} title="Compte" />
        <section class="card card-pad">
          <div class="account">
            <span class="avatar" aria-hidden="true"><${Icon} name="user" size=${22} /></span>
            <div class="account-main">
              <div class="account-name">Pas encore de compte</div>
              <div class="account-sub">Tu regardes un exemple</div>
            </div>
          </div>
          ${acct.configured
            ? html`<p class="card-sub" style="font-size:14px;line-height:1.45;margin-top:12px">Avec un compte, tes dépenses sont gardées dans ton espace privé et te suivent sur tous tes appareils. Une adresse e-mail suffit.</p>
                <div class="auth-pair">
                  <button class="btn btn-primary" onClick=${() => S.account.leaveDemo('signup')}>Créer mon compte</button>
                  <button class="btn btn-secondary" onClick=${() => S.account.leaveDemo('signin')}>Se connecter</button>
                </div>`
            : html`<p class="card-sub" style="font-size:14px;line-height:1.45;margin-top:12px">La connexion n’est pas encore activée sur ce site : pour l’instant, seul l’exemple est disponible.</p>`}
        </section>
        ${installRow && html`<div class="card list">${installRow}</div>`}
      `;
    }
    return html`
      <${SectionHd} title="Compte" />
      <section class="card card-pad">
        <div class="account">
          <span class="avatar" aria-hidden="true"><${Icon} name="user" size=${22} /></span>
          <div class="account-main">
            <div class="account-name">${acct.email || 'Ton compte'}</div>
            <div class="account-sub">Connecté · adresse confirmée</div>
          </div>
        </div>
        <p class="card-sub" style="font-size:14px;line-height:1.45;margin-top:12px">Ton espace est lié à cette adresse. Connecte-toi avec elle sur un autre appareil pour y retrouver tes données.</p>
      </section>
      <div class="card list">
        <${Row} icon="share" title="Inviter un proche" sub="Il crée son propre compte, avec son espace privé" onClick=${invite} />
        ${installRow}
        <${Row} icon="key" title="Changer de mot de passe" onClick=${() => S.openSheet(PasswordSheet)} />
        <${Row} icon="logout" title="Se déconnecter" onClick=${signOutFlow} />
        <${Row} icon="trash" danger=${true} title="Supprimer mon compte" sub="Efface tes données et ton compte, définitivement" onClick=${() => S.openSheet(DeleteAccountSheet)} />
      </div>
    `;
  }

  Object.assign(S, { AuthScreen, SiteAccountCard, PasswordSheet, DeleteAccountSheet, InstallSheet, BrandMark: Mark });
})(window.Seuil);
