/* Seuil — settings.js
 * Réglages, cadre du mois, devise, export et sauvegarde.
 */
(function (S) {
  'use strict';
  const { useState, useEffect, useMemo, useRef } = window.preactHooks;
  const html = S.html;
  const { Icon, Sheet, Segmented, MoneyInput, Header, SectionHd, Banners } = S;

  const m0 = (c) => S.money(c, { cents: 'never' });
  const ma = (c) => S.money(c, { cents: 'auto' });
  const base = (p) => ({ open: p.open, isTop: p.isTop, onClose: p.onClose });
  const linkStyle = 'font-size:13px;color:var(--ink);text-decoration:underline';

  /* ---------- Enregistrer un fichier (export, sauvegarde) ---------- */
  function CopySheet(p) {
    const area = useRef(null);
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(p.text);
        S.toast({ icon: 'copy', kind: 'good', title: 'Contenu copié', sub: 'Colle-le dans une note ou un fichier ' + p.filename.split('.').pop().toUpperCase() + '.' });
      } catch (e) {
        if (area.current) {
          area.current.focus();
          area.current.select();
        }
        S.toast({ icon: 'info', title: 'Copie automatique impossible', sub: 'Le texte est sélectionné : copie-le à la main.' });
      }
    };
    return html`
      <${Sheet} ...${base(p)} title=${p.filename} footer=${html`<button class="btn btn-primary" onClick=${copy}><${Icon} name="copy" size=${18} />Copier le contenu</button>`}>
        <p class="hint" style="margin:0 0 10px">${p.why || 'L’enregistrement de fichier n’est pas disponible ici. Copie le contenu pour le conserver.'}</p>
        <textarea class="input" ref=${area} readonly style="height:220px;font-size:12px" aria-label="Contenu du fichier" value=${p.text}></textarea>
      <//>
    `;
  }
  S.saveFile = async function (filename, text) {
    const inClaude = !!(window.claude && typeof window.claude.use === 'function');
    if (!inClaude) {
      // Hors de Claude : téléchargement direct par le navigateur.
      try {
        const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        S.toast({ icon: 'download', kind: 'good', title: 'Fichier téléchargé', sub: filename });
      } catch (e) {
        S.openSheet(CopySheet, { filename, text });
      }
      return;
    }
    const dl = S.caps.getState().downloads;
    if (!dl) return void S.openSheet(CopySheet, { filename, text });
    try {
      await dl.save({ filename, data: text });
      S.toast({ icon: 'check', kind: 'good', title: 'Fichier enregistré', sub: filename });
    } catch (e) {
      const code = e && e.code;
      if (code === 'declined') return;
      if (code === 'rate_limited') return void S.toast({ icon: 'clock', kind: 'warn', title: 'Un instant', sub: 'Une demande d’enregistrement est déjà en cours.' });
      S.openSheet(CopySheet, { filename, text, why: code === 'host_unavailable' ? 'Cette application ne peut pas enregistrer de fichier. Copie le contenu, ou ouvre Seuil dans un navigateur.' : null });
    }
  };

  /* ---------- Cadre du mois : plafond global et revenus ---------- */
  function LimitsSheet(p) {
    const app = S.useApp();
    const data = app.data;
    const [budget, setBudget] = useState(data ? data.settings.budget : 0);
    const [income, setIncome] = useState(data ? data.settings.income : 0);
    const usual = useMemo(() => {
      if (!data) return null;
      const months = S.monthSeries(data.index, S.addMonths(S.ymOf(S.today()), -1), 3, data.cats).filter((x) => x.count > 0);
      if (!months.length) return null;
      return { n: months.length, spent: Math.round(S.sum(months, (x) => x.consumed) / months.length), income: Math.round(S.sum(months, (x) => x.income) / months.length) };
    }, [data && data.version]);
    if (!data) return null;
    const save = () => {
      try {
        app.store.saveSettings({ budget, income });
        S.haptic('ok');
        S.toast({ icon: 'check', kind: 'good', title: 'Cadre du mois enregistré', sub: budget ? 'Plafond de ' + ma(budget) + ' par mois' : 'Aucun plafond global' });
        p.onClose();
      } catch (e) {
        S.fail(e);
      }
    };
    return html`
      <${Sheet} ...${base(p)} title="Cadre du mois" footer=${html`<button class="btn btn-primary" onClick=${save}>Enregistrer</button>`}>
        <div class="field">
          <label class="label" for="lim-budget">Plafond de dépenses par mois</label>
          <${MoneyInput} id="lim-budget" label="Plafond de dépenses par mois" value=${budget} onChange=${setBudget} placeholder="Aucun" />
          <p class="hint">
            Ton stop loss global : toutes tes dépenses du mois, hors épargne. Laisse vide pour ne pas en mettre.
            ${usual && usual.spent > 0 && html`${' '}Ces ${usual.n > 1 ? usual.n + ' derniers mois' : 'derniers temps'}, tu as dépensé ${m0(usual.spent)} en moyenne. <button class="link" style=${linkStyle} onClick=${() => setBudget(S.niceCeil(usual.spent))}>Fixer à ${m0(S.niceCeil(usual.spent))}</button>`}
          </p>
        </div>
        <div class="field">
          <label class="label" for="lim-income">Revenus par mois</label>
          <${MoneyInput} id="lim-income" label="Revenus par mois" value=${income} onChange=${setIncome} placeholder="Facultatif" />
          <p class="hint">
            Sert à calculer ce qu’il te reste quand tu n’as pas de plafond.
            ${usual && usual.income > 0 && html`${' '}En moyenne récemment : ${m0(usual.income)}. <button class="link" style=${linkStyle} onClick=${() => setIncome(S.niceRound(usual.income))}>Mettre ${m0(S.niceRound(usual.income))}</button>`}
          </p>
        </div>
      <//>
    `;
  }

  /* ---------- Devise ---------- */
  function CurrencySheet(p) {
    const app = S.useApp();
    const data = app.data;
    if (!data) return null;
    const cur = data.settings.cur;
    const pick = (code) => {
      if (code !== cur) {
        try {
          app.store.saveSettings({ cur: code });
          S.toast({ icon: 'check', kind: 'good', title: 'Devise modifiée', sub: 'Les montants déjà saisis ne sont pas convertis.' });
        } catch (e) {
          S.fail(e);
        }
      }
      p.onClose();
    };
    return html`
      <${Sheet} ...${base(p)} title="Devise">
        <p class="hint" style="margin:0 0 12px">Change le symbole et le format des montants. Les montants déjà saisis gardent leur valeur : ils ne sont pas convertis.</p>
        <div class="card list" style="box-shadow:0 0 0 1px var(--ring)" role="radiogroup" aria-label="Devise">
          ${S.CURRENCIES.map(
            (c) => html`<button key=${c.code} class="row" style="min-height:50px" role="radio" aria-checked=${c.code === cur ? 'true' : 'false'} onClick=${() => pick(c.code)}>
              <span class="row-main"><span class="row-title">${c.label}</span></span>
              <span class="muted small">${c.code}</span>
              <span class="check" aria-checked=${c.code === cur ? 'true' : 'false'} style="border-radius:50%"><${Icon} name="check" size=${15} stroke=${3} /></span>
            </button>`
          )}
        </div>
      <//>
    `;
  }

  /* ---------- Réglages ---------- */
  function Row(p) {
    return html`<button class="row" style="min-height:56px" onClick=${p.onClick} disabled=${p.disabled || false}>
      <span class=${'alert-icon ' + (p.danger ? 'stop' : 'info')}><${Icon} name=${p.icon} size=${18} /></span>
      <span class="row-main"><span class=${'row-title' + (p.danger ? ' crit' : '')} style="display:block">${p.title}</span>${p.sub && html`<span class="row-sub" style="display:block;white-space:normal">${p.sub}</span>`}</span>
      ${p.value != null && html`<span class="row-end" style="font-weight:500;color:var(--ink-2)">${p.value}</span>`}
      ${!p.danger && html`<${Icon} name="right" size=${18} class="row-chev" />`}
    </button>`;
  }

  /* ---------- Compte, partage, copie ----------
   * Dans Claude, c'est le compte Claude qui identifie la personne : Seuil n'a ni mot de passe ni
   * inscription. Le nom et la photo se lisent à l'affichage et ne sont jamais enregistrés.
   */
  function useMe(user) {
    const [me, setMe] = useState(null);
    useEffect(() => {
      let on = true;
      if (user && typeof user.me === 'function')
        Promise.resolve()
          .then(() => user.me())
          .then(
            (m) => on && setMe(m || null),
            () => {}
          );
      return () => {
        on = false;
      };
    }, [user]);
    return me;
  }
  function Avatar({ me }) {
    const [broken, setBroken] = useState(false);
    const src = me && typeof me.avatarUrl === 'string' && /^(data:image\/|https:\/\/|blob:|\/)/.test(me.avatarUrl) ? me.avatarUrl : null;
    if (src && !broken) return html`<img class="avatar" src=${src} alt="" width="44" height="44" onError=${() => setBroken(true)} />`;
    return html`<span class="avatar" aria-hidden="true"><${Icon} name="user" size=${22} /></span>`;
  }
  // Marche à suivre numérotée : chaque étape a un titre et, si besoin, une précision.
  function HowTo({ steps }) {
    return html`<ol class="howto">
      ${steps.map((s, i) => html`<li key=${i}><div><b>${s[0]}</b>${s[1] && html`<span>${s[1]}</span>`}</div></li>`)}
    </ol>`;
  }
  // Pour une personne en visite : comment obtenir sa propre copie de l'app.
  function OwnCopySheet(p) {
    return html`
      <${Sheet} ...${base(p)} title="Avoir ton propre Seuil" footer=${html`<button class="btn btn-primary" onClick=${p.onClose}>Compris</button>`}>
        <p class="hint" style="margin:0 0 16px;font-size:14px">
          ${p.refused ? 'L’enregistrement a été refusé : ici, ton accès permet de consulter, pas d’enregistrer. ' : ''}Tu regardes le Seuil de quelqu’un d’autre, avec des données d’exemple. Pour suivre ton propre argent, fais-en une copie : elle sera à toi seul.
        </p>
        <${HowTo}
          steps=${[
            ['Touche « Dupliquer », en haut de la page', 'Dans la barre de Claude. S’il n’y est pas, ouvre le menu ⋯ à côté du titre.'],
            ['Confirme la copie', 'Claude la crée dans ton compte. Elle est privée : toi seul la vois.'],
            ['Dans ta copie, touche « Créer mon espace »', 'Elle démarre vide : tes dépenses n’appartiennent qu’à toi.'],
          ]}
        />
        <p class="hint" style="margin:16px 0 0">« Dupliquer » n’apparaît pas ? Ton compte Claude ou ce partage ne le permet pas : parles-en à la personne qui t’a envoyé le lien.</p>
      <//>
    `;
  }
  // Pour le propriétaire : comment faire profiter un proche de l'app.
  function ShareSheet(p) {
    return html`
      <${Sheet} ...${base(p)} title="Partager Seuil" footer=${html`<button class="btn btn-primary" onClick=${p.onClose}>Compris</button>`}>
        <p class="hint" style="margin:0 0 16px;font-size:14px">Le partage se fait depuis Claude. Ton proche reçoit l’app, jamais tes données : ton espace reste privé.</p>
        <${HowTo}
          steps=${[
            ['Touche le bouton de partage, en haut à droite', 'Dans la barre de Claude : une flèche qui sort d’un carré sur téléphone, « Partager » sur ordinateur.'],
            ['Saisis son adresse e-mail, puis « Inviter »', 'Envoie-lui ensuite le lien (« Copier le lien ») : il l’ouvre en se connectant à Claude avec cette adresse.'],
            ['De son côté, il touche « Dupliquer »', 'Il obtient sa propre copie, vide, avec son espace privé.'],
          ]}
        />
        <p class="hint" style="margin:16px 0 0">Tant qu’il n’a pas dupliqué l’app, ton proche la voit en visite : un exemple fictif, sans rien pouvoir enregistrer. Le partage dépend aussi de ton forfait Claude.</p>
      <//>
    `;
  }
  function AccountCard({ app }) {
    const me = useMe(app.user);
    if (!app.user) return null;
    // En visite : accès en simple consultation, ou vue où Claude ne donne pas d'espace personnel.
    const visiting = app.readOnly && (!app.owner || app.reason === 'no_user');
    const role = visiting ? 'En visite · consultation seule' : app.owner ? 'Cette app est à toi' : 'Connecté';
    const text = visiting
      ? 'C’est ton compte Claude qui t’identifie, sans mot de passe en plus. Ici, tu consultes le Seuil de quelqu’un d’autre : pour avoir ton espace, il te faut ta propre copie.'
      : 'C’est ton compte Claude qui t’identifie : tu t’y connectes avec ton adresse e-mail, et Seuil ouvre ton espace. Pas de mot de passe en plus.';
    return html`
      <${SectionHd} title="Compte" />
      <section class="card card-pad">
        <div class="account">
          <${Avatar} me=${me} />
          <div class="account-main">
            <div class="account-name">${(me && me.name) || 'Ton compte Claude'}</div>
            <div class="account-sub">${role}</div>
          </div>
        </div>
        <p class="card-sub" style="font-size:14px;line-height:1.45;margin-top:12px">${text}</p>
      </section>
      ${app.owner && !visiting && html`<div class="card list"><${Row} icon="share" title="Partager Seuil" sub="Inviter un proche par e-mail" onClick=${() => S.openSheet(ShareSheet)} /></div>`}
      ${visiting && html`<div class="card list"><${Row} icon="copy" title="Avoir mon propre Seuil" sub="Dupliquer l’app dans ton compte" onClick=${() => S.openSheet(OwnCopySheet)} /></div>`}
    `;
  }

  function SettingsScreen({ app }) {
    const data = app.data;
    const store = app.store;
    const settings = data.settings;
    const [pct, setPct] = useState(settings.alertPct);
    const [busy, setBusy] = useState(false);
    const fileRef = useRef(null);
    useEffect(() => setPct(settings.alertPct), [settings.alertPct]);
    const real = app.mode === 'real';
    const curDef = S.CURRENCIES.find((c) => c.code === settings.cur) || S.CURRENCIES[0];
    const recs = Object.values(data.rec).sort((a, b) => a.day - b.day || a.n.localeCompare(b.n, 'fr'));
    const stamp = S.today();
    const save = (patch) => {
      try {
        store.saveSettings(patch);
      } catch (e) {
        S.fail(e);
      }
    };

    const exportCsv = () => S.saveFile('seuil-operations-' + stamp + '.csv', S.txsToCsv(data.txs, data.cats));
    const exportJson = () => S.saveFile('seuil-sauvegarde-' + stamp + '.json', JSON.stringify(store.dump()));
    const bad = () => S.toast({ icon: 'alert', kind: 'crit', title: 'Fichier illisible', sub: 'Ce n’est pas une sauvegarde Seuil.' });
    const onBackup = (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > 30 * 1024 * 1024) return void S.toast({ icon: 'alert', kind: 'crit', title: 'Fichier trop volumineux' });
      const reader = new FileReader();
      reader.onerror = bad;
      reader.onload = async () => {
        let dump = null;
        try {
          dump = JSON.parse(String(reader.result));
        } catch (err) {
          return bad();
        }
        if (!dump || dump.format !== 'seuil' || typeof dump.months !== 'object' || !dump.months) return bad();
        let n = 0;
        for (const ym in dump.months) n += Object.keys((dump.months[ym] && dump.months[ym].items) || {}).length;
        const when = typeof dump.exportedAt === 'string' && S.isYmd(dump.exportedAt.slice(0, 10)) ? ', exportée le ' + S.fmtDate(dump.exportedAt.slice(0, 10)) : '';
        const ok = await S.confirm({ title: 'Restaurer cette sauvegarde ?', text: 'Elle contient ' + S.count(n, 'opération', 'opérations') + when + '. Elle remplacera toutes tes données actuelles.', confirmLabel: 'Restaurer', danger: true, hold: true });
        if (!ok) return;
        const target = real ? store : app.canCreate ? app.real : null;
        if (!target) return void S.toast({ icon: 'alert', kind: 'crit', title: 'Restauration impossible ici', sub: 'Ton espace n’est pas accessible pour le moment.' });
        setBusy(true);
        try {
          await target.restore(dump);
          S.haptic('ok');
          S.toast({ icon: 'check', kind: 'good', title: 'Sauvegarde restaurée', sub: S.count(n, 'opération', 'opérations') });
          S.go('accueil');
        } catch (err) {
          S.toast({ icon: 'alert', kind: 'crit', title: err && err.code === 'bad_backup' ? 'Sauvegarde illisible' : 'Restauration interrompue', sub: err && err.code === 'bad_backup' ? 'Rien n’a été modifié.' : 'Vérifie ta connexion, puis relance la restauration.' });
        }
        setBusy(false);
      };
      reader.readAsText(file);
    };
    const wipe = async () => {
      const ok = await S.confirm({ title: 'Tout effacer ?', text: 'Tes opérations, tes catégories et tes réglages seront supprimés définitivement' + (app.storage === 'cloud' ? ', sur tous tes appareils' : '') + '. Pense à exporter une sauvegarde avant.', confirmLabel: 'Tout effacer', danger: true, hold: true });
      if (!ok) return;
      setBusy(true);
      try {
        await store.wipe();
        S.toast({ icon: 'trash', title: 'Toutes tes données sont effacées' });
        S.go('accueil');
      } catch (err) {
        S.toast({ icon: 'alert', kind: 'crit', title: 'Effacement interrompu', sub: 'Vérifie ta connexion, puis réessaie.' });
      }
      setBusy(false);
    };

    // Site autonome : compte par e-mail. Personne de connecté = exemple seul.
    const site = !!S.account;
    const signedOut = site && app.reason === 'signed_out';
    const where = !real
      ? 'Tu regardes un exemple : rien de ce que tu vois ou modifies ici n’est enregistré.' +
        (signedOut ? ' Avec un compte, tes dépenses sont gardées dans ton espace privé.' : app.readOnly ? ' Tu es en visite sur le Seuil de quelqu’un d’autre : pour suivre ton argent, il te faut ta propre copie.' : '')
      : site
        ? 'Tes données sont enregistrées dans ton espace privé, lié à ton adresse e-mail : connecte-toi sur un autre appareil et tu les retrouves. Chaque compte a son propre espace, que les autres utilisateurs ne voient jamais.'
        : app.storage === 'cloud'
          ? 'Tes données sont enregistrées dans ton espace privé, lié à ton compte Claude. Elles te suivent sur ton téléphone comme sur ton ordinateur. Si tu partages l’app, chaque personne a son propre espace : personne d’autre ne voit le tien.'
          : 'Tes données sont enregistrées dans ce navigateur, sur cet appareil uniquement. Pense à exporter une sauvegarde de temps en temps.';
    const syncText = !real ? 'Exemple' : data.sync.state === 'idle' ? (data.offline ? 'Hors connexion' : 'Tout est enregistré') : data.sync.state === 'blocked' ? 'Enregistrement bloqué' : S.count(data.sync.waiting, 'modification en attente', 'modifications en attente');

    return html`
      <${Header} title="Réglages" sub=${syncText} back=${() => S.go('accueil')} />
      <${Banners} app=${app} />

      ${site ? html`<${S.SiteAccountCard} app=${app} />` : html`<${AccountCard} app=${app} />`}

      <${SectionHd} title="Cadre du mois" />
      <div class="card list">
        <${Row} icon="wallet" title="Plafond de dépenses" sub="Ton stop loss global, par mois" value=${settings.budget ? ma(settings.budget) : 'Aucun'} onClick=${() => S.openSheet(LimitsSheet)} />
        <${Row} icon="up" title="Revenus par mois" value=${settings.income ? ma(settings.income) : 'Non renseignés'} onClick=${() => S.openSheet(LimitsSheet)} />
        <${Row} icon="shield" title="Catégories et stop loss" sub=${S.count(data.catList.filter((c) => !c.arch).length, 'catégorie', 'catégories')} onClick=${() => S.go('budgets')} />
        <${Row} icon="flag" title="Devise" value=${curDef.label} onClick=${() => S.openSheet(CurrencySheet)} />
      </div>

      <section class="card card-pad">
        <div class="label">Quand un stop loss est atteint</div>
        <${Segmented}
          label="Quand un stop loss est atteint"
          value=${settings.stopMode}
          options=${[
            { value: 'lock', label: 'Verrouiller' },
            { value: 'alert', label: 'Alerter seulement' },
          ]}
          onChange=${(v) => save({ stopMode: v })}
        />
        <p class="hint">${settings.stopMode === 'lock' ? 'Pour dépasser, il faut maintenir le bouton appuyé : un geste voulu, pas un réflexe.' : 'Un avertissement s’affiche, mais la dépense s’enregistre d’un simple appui.'}</p>
        <div class="label" style="margin-top:16px;display:flex;justify-content:space-between"><span>Seuil d’alerte</span><span class="num" style="color:var(--ink)">${pct} %</span></div>
        <input type="range" min="50" max="95" step="5" value=${pct} aria-label="Seuil d’alerte en pourcentage du stop loss" onInput=${(e) => setPct(+e.target.value)} onChange=${(e) => +e.target.value !== settings.alertPct && save({ alertPct: +e.target.value })} />
        <p class="hint" style="margin-top:0">Une catégorie passe en « Attention » à ${pct} % de son stop loss.</p>
      </section>

      <${SectionHd} title="Opérations récurrentes" link="Ajouter" onLink=${() => S.openSheet(S.RecSheet)} />
      ${recs.length > 0
        ? html`<div class="card list">
            ${recs.map((r) => {
              const c = S.catOf(data.cats, r.c);
              return html`<button class="row" key=${r.id} onClick=${() => S.openSheet(S.RecSheet, { id: r.id })}>
                <span class="emo" aria-hidden="true">${c.e}</span>
                <span class="row-main"><span class="row-title" style="display:block">${r.n || c.n}</span><span class="row-sub" style="display:block">Le ${r.day} de chaque mois${r.on ? '' : ' · en pause'}</span></span>
                <span class=${'row-end' + (r.t === 'i' ? ' good' : '')} style=${r.on ? '' : 'opacity:0.5'}>${r.t === 'i' ? S.money(r.a, { sign: true }) : S.money(-r.a)}</span>
              </button>`;
            })}
          </div>`
        : html`<p class="hint" style="margin:0 4px">Loyer, abonnements, salaire : ce qui revient chaque mois s’ajoute tout seul, à la date prévue.</p>`}

      <${SectionHd} title="Tes données" />
      <input ref=${fileRef} type="file" accept=".json,application/json" hidden onChange=${onBackup} />
      <div class="card list">
        <${Row} icon="upload" title="Importer un relevé bancaire" sub="Fichier CSV exporté depuis ta banque" onClick=${() => S.openImport()} />
        <${Row} icon="table" title="Exporter mes opérations" sub="Fichier CSV, lisible dans un tableur" onClick=${exportCsv} disabled=${!data.txs.length} />
        <${Row} icon="download" title="Sauvegarde complète" sub="Fichier JSON : opérations, catégories, réglages" onClick=${exportJson} />
        <${Row} icon="undo" title="Restaurer une sauvegarde" sub="Remplace tes données par un fichier de sauvegarde" onClick=${() => fileRef.current && fileRef.current.click()} disabled=${busy} />
        ${real && html`<${Row} icon="trash" danger=${true} title="Tout effacer" sub="Supprime définitivement toutes tes données" onClick=${wipe} disabled=${busy} />`}
      </div>
      ${data.invalid > 0 && html`<p class="hint" style="margin:0 4px">${S.count(data.invalid, 'opération illisible a été ignorée', 'opérations illisibles ont été ignorées')}.</p>`}

      <section class="card card-pad">
        <h2 class="card-title">Où sont tes données</h2>
        <p class="card-sub" style="font-size:14px;line-height:1.45">${where}</p>
        ${site && real && html`<p class="card-sub" style="font-size:14px;line-height:1.45;margin-top:8px">Une copie reste sur cet appareil pour l’ouvrir sans réseau ; elle est effacée quand tu te déconnectes. La base de données est hébergée par la personne qui gère ce site : elle seule pourrait, techniquement, y accéder.</p>`}
        <p class="card-sub" style="font-size:14px;line-height:1.45;margin-top:8px">Seuil ne se connecte pas à ta banque : tu saisis tes dépenses, ou tu importes un relevé.</p>
        ${signedOut && S.account.getState().configured && html`<button class="btn btn-primary btn-full" style="margin-top:14px" onClick=${() => S.account.leaveDemo('signup')}>Créer mon compte</button>`}
        ${!real && app.canCreate && html`<button class="btn btn-primary btn-full" style="margin-top:14px" onClick=${() => S.startOnboarding()}>Créer mon espace</button>`}
        ${!real && app.readOnly && html`<button class="btn btn-primary btn-full" style="margin-top:14px" onClick=${() => S.openSheet(OwnCopySheet)}>Avoir le mien</button>`}
      </section>
      <p class="hint center">Seuil · version ${S.VERSION}</p>
    `;
  }

  Object.assign(S, { SettingsScreen, LimitsSheet, CurrencySheet, CopySheet, OwnCopySheet, ShareSheet, SettingsRow: Row, HowTo });
})(window.Seuil);
