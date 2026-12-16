/* Seuil — screens.js
 * Les écrans du quotidien : Accueil, Opérations, Stop loss.
 */
(function (S) {
  'use strict';
  const { useState, useEffect, useMemo, useRef } = window.preactHooks;
  const html = S.html;
  const { Icon, Pill, Meter, Hero, Empty, TxRow, ChartCard, PaceChart } = S;

  const m0 = (c) => S.money(c, { cents: 'never' });
  const ma = (c) => S.money(c, { cents: 'auto' });
  S.dataKey = (app) => app.mode + ':' + (app.data ? app.data.version : 0) + ':' + S.today();

  // État d'écran conservé d'un onglet à l'autre (filtres, période du bilan…).
  const kept = {};
  S.useKept = function (key, initial) {
    const [v, setV] = useState(() => (key in kept ? kept[key] : (kept[key] = typeof initial === 'function' ? initial() : initial)));
    const set = (next) => {
      const val = typeof next === 'function' ? next(kept[key]) : next;
      kept[key] = val;
      setV(val);
    };
    return [v, set];
  };
  S.setKept = (key, val) => {
    kept[key] = val;
  };

  /* ---------- Briques communes ---------- */
  function Header(p) {
    return html`
      <header class="hdr">
        ${p.back && html`<button class="icon-btn" style="margin:0 -4px -4px -10px" aria-label="Retour" onClick=${p.back}><${Icon} name="left" size=${24} /></button>`}
        <div class="hdr-main">
          <h1 class="hdr-title">${p.title}</h1>
          ${p.sub && html`<div class="hdr-sub">${p.sub}</div>`}
        </div>
        ${p.children && html`<div class="hdr-actions">${p.children}</div>`}
      </header>
    `;
  }
  function SectionHd(p) {
    return html`<div class="section-hd">
      <h2 class="section-title">${p.title}</h2>
      ${p.link && html`<button class="link" onClick=${p.onLink}>${p.link}</button>`}
    </div>`;
  }

  const BLOCKED_TEXT = {
    quota_exceeded: 'L’espace de stockage est plein.',
    revoked: 'L’accès à l’enregistrement a été retiré.',
    not_granted: 'L’accès à l’enregistrement n’est pas accordé.',
    permission_denied: 'L’accès à l’enregistrement a été refusé.',
    invalid_argument: 'L’enregistrement a été refusé : ton accès est peut-être passé en simple consultation.',
  };
  // Site autonome : les refus viennent de la base de données du site, pas d'un accès « en visite ».
  const SITE_BLOCKED = {
    permission_denied: 'La base de données a refusé l’accès. Déconnecte-toi, puis reconnecte-toi.',
    unauthenticated: 'Ta session a expiré. Déconnecte-toi, puis reconnecte-toi.',
    invalid_argument: 'La base de données a refusé cette modification.',
    not_found: 'La base de données du site n’est pas prête.',
    failed_precondition: 'La base de données du site n’est pas prête.',
  };
  const blockedText = (code) => (S.account && SITE_BLOCKED[code]) || BLOCKED_TEXT[code] || 'Une modification n’a pas pu être enregistrée.';
  // Bandeaux d'état : exemple, visite, hors connexion, enregistrement bloqué.
  function Banners({ app }) {
    const data = app.data;
    const out = [];
    if (app.mode === 'demo') {
      if (app.creating)
        out.push(html`<div class="banner banner-ink" key="demo" role="status">
          <div class="banner-main"><b>Création de ton espace…</b> Encore un instant.</div>
        </div>`);
      else if (app.canCreate)
        out.push(html`<div class="banner banner-ink" key="demo">
          <div class="banner-main"><b>Ceci est un exemple.</b> Données fictives, rien n’est enregistré.</div>
          <button class="btn btn-sm" onClick=${() => S.startOnboarding()}>Créer mon espace</button>
        </div>`);
      else if (app.readOnly)
        // Invité, ou accès en simple consultation : la personne explore, mais n'enregistre rien ici.
        out.push(html`<div class="banner banner-ink" key="demo">
          <div class="banner-main"><b>Tu es en visite.</b> Exemple fictif : ici, rien ne s’enregistre.</div>
          <button class="btn btn-sm" onClick=${() => S.openSheet(S.OwnCopySheet)}>Avoir le mien</button>
        </div>`);
      else if (S.account && app.reason === 'signed_out')
        // Site autonome, personne de connecté : l'exemple seul.
        out.push(html`<div class="banner banner-ink" key="demo">
          <div class="banner-main"><b>Ceci est un exemple.</b> Données fictives, rien n’est enregistré.</div>
          <button class="btn btn-sm" onClick=${() => S.account.leaveDemo('signup')}>${S.account.getState().configured ? 'Créer mon compte' : 'Quitter'}</button>
        </div>`);
      else if (app.storage === 'none')
        out.push(html`<div class="banner banner-warn" key="demo">
          <${Icon} name="info" size=${18} />
          <div class="banner-main"><b>Ceci est un exemple.</b> L’enregistrement n’est pas disponible dans cette vue.</div>
          <button class="btn btn-secondary btn-sm" onClick=${() => location.reload()}>Recharger</button>
        </div>`);
      else
        out.push(html`<div class="banner banner-warn" key="demo">
          <${Icon} name="offline" size=${18} />
          <div class="banner-main"><b>Ceci est un exemple.</b> Ton espace est injoignable pour l’instant.</div>
          <button class="btn btn-secondary btn-sm" onClick=${() => S.session.retry()}>Réessayer</button>
        </div>`);
    } else if (data) {
      const sync = data.sync;
      // L'espace existe, mais l'accès est repassé en simple consultation.
      if (app.readOnly && sync.state !== 'blocked')
        out.push(html`<div class="banner banner-warn" key="readonly" role="status">
          <${Icon} name="lock" size=${18} />
          <div class="banner-main"><b>Consultation seule.</b> Ton accès ne permet plus d’enregistrer : ce que tu modifies ne sera pas gardé.</div>
        </div>`);
      if (sync.state === 'blocked') {
        const discard = async () => {
          const ok = await S.confirm({ title: 'Abandonner ces modifications ?', text: S.count(sync.waiting, 'modification non enregistrée sera perdue', 'modifications non enregistrées seront perdues') + '.', confirmLabel: 'Abandonner', danger: true });
          if (ok) app.store.discardPending();
        };
        out.push(html`<div class="banner banner-crit" key="blocked" role="alert">
          <${Icon} name="alert" size=${18} />
          <div class="banner-main"><b>Enregistrement impossible.</b> ${blockedText(sync.code)}</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <button class="btn btn-secondary btn-sm" onClick=${() => app.store.retry()}>Réessayer</button>
            <button class="btn btn-ghost btn-sm" onClick=${discard}>Abandonner</button>
          </div>
        </div>`);
      } else if (data.offline || data.listenError || sync.state === 'retry') {
        out.push(html`<div class="banner" key="offline" role="status">
          <${Icon} name="offline" size=${18} />
          <div class="banner-main"><b>Hors connexion.</b> ${sync.waiting ? S.count(sync.waiting, 'modification sera envoyée', 'modifications seront envoyées') + ' au retour du réseau.' : 'Tu vois la dernière version connue.'}</div>
          <button class="btn btn-secondary btn-sm" onClick=${() => app.store.retry()}>Réessayer</button>
        </div>`);
      }
    }
    return out.length ? html`<div style="display:flex;flex-direction:column;gap:8px">${out}</div>` : null;
  }

  // Une catégorie et son stop loss : jauge, chiffres, projection.
  function CatRow({ st, settings, compact }) {
    const c = st.cat;
    const today = S.today();
    let note = null;
    if (!compact) {
      if (st.state === 'stop') note = { tone: 'crit', icon: 'lock', text: settings.stopMode === 'lock' ? 'Verrouillé : toute nouvelle dépense demande confirmation' : 'Stop loss atteint' };
      else if (st.willHit && st.hitDate > today) note = { tone: 'warn', icon: 'clock', text: st.hitDate === st.range.end ? 'À ce rythme, atteint en toute fin de période' : 'À ce rythme, atteint vers le ' + S.fmtDate(st.hitDate) };
      else if (st.projected != null && st.spent > 0 && st.daysLeft > 1) note = { tone: '', icon: null, text: 'Projection : ≈ ' + m0(st.projected) + ' en fin de ' + S.PERIOD_LABEL[st.per] };
    }
    return html`
      <button class="cat" onClick=${() => S.openSheet(S.CatDetailSheet, { id: c.id })}>
        <div class="cat-top">
          <span aria-hidden="true">${c.e}</span>
          <span class="cat-name">${c.n}</span>
          <${Pill} state=${st.state} />
        </div>
        <${Meter} ratio=${st.ratio} state=${st.state} alert=${settings.alertPct / 100} pace=${st.elapsed} label=${c.n + ' : ' + S.pct(st.ratio) + ' du stop loss'} />
        <div class="cat-nums">
          <span><b>${ma(st.spent)}</b> sur ${ma(st.lim)} ${S.PERIOD_OF[st.per]}</span>
          <span class=${st.left < 0 ? 'crit' : ''}>${st.left >= 0 ? 'reste ' + ma(st.left) : 'dépassé de ' + ma(-st.left)}</span>
        </div>
        ${note && html`<div class=${'cat-note ' + note.tone}>${note.icon && html`<${Icon} name=${note.icon} size=${14} stroke=${2.2} />`}<span>${note.text}</span></div>`}
      </button>
    `;
  }

  function GoalRow({ g }) {
    const st = S.goalStatus(g, S.today());
    let note = '';
    if (!st.done && st.perMonth != null) note = st.late ? 'Échéance dépassée' : m0(st.perMonth) + ' par mois d’ici le ' + S.fmtDateEnd(g.due);
    return html`
      <button class="cat" onClick=${() => S.openSheet(S.GoalSheet, { id: g.id })}>
        <div class="cat-top">
          <span aria-hidden="true">${g.e}</span>
          <span class="cat-name">${g.n}</span>
          ${st.done ? html`<${Pill} state="ok" label="Atteint" />` : html`<span class="muted small num">${S.pct(st.ratio)}</span>`}
        </div>
        <${Meter} ratio=${st.ratio} state="good" label=${g.n + ' : ' + S.pct(st.ratio) + ' de l’objectif'} />
        <div class="cat-nums">
          <span><b>${ma(st.saved)}</b> sur ${ma(st.target)}</span>
          <span>${st.done ? '' : 'reste ' + ma(st.left)}</span>
        </div>
        ${note && html`<div class="cat-note"><${Icon} name=${st.late ? 'alert' : 'calendar'} size=${14} />${note}</div>`}
      </button>
    `;
  }

  const KIND_ICON = { warn: ['warn', 'alert'], good: ['good', 'okcircle'], info: ['info', 'info'] };
  function InsightRow({ it }) {
    const k = KIND_ICON[it.kind] || KIND_ICON.info;
    const body = html`<span class=${'alert-icon ' + k[0]}><${Icon} name=${k[1]} size=${18} /></span>
      <span style="flex:1;min-width:0"><span class="insight-title" style="display:block">${it.title}</span><span class="insight-text" style="display:block">${it.text}</span></span>`;
    const go = it.cat ? () => S.openSheet(S.CatDetailSheet, { id: it.cat }) : it.id === 'subs' ? () => S.go('bilan') : null;
    return go ? html`<button class="alert" onClick=${go}>${body}<${Icon} name="right" size=${18} class="row-chev" /></button>` : html`<div class="alert">${body}</div>`;
  }

  /* ---------- Accueil ---------- */
  function HomeScreen({ app }) {
    const data = app.data;
    const store = app.store;
    const today = S.today();
    const [allInsights, setAllInsights] = useState(false);
    const m = useMemo(() => {
      const ov = S.overview(data.index, data.cats, data.rec, data.settings, today);
      const statuses = S.allCatStatuses(data.cats, data.index, today, data.settings);
      const insights = S.insights(data.index, data.cats, data.rec, data.settings, today, ov);
      let spentToday = 0;
      S.eachInRange(data.index, today, today, (tx) => {
        if (tx.t === 'x' && !(data.cats[tx.c] && data.cats[tx.c].g === 'save')) spentToday += tx.a;
      });
      return { ov, statuses, insights, spentToday };
    }, [S.dataKey(app)]);
    const ov = m.ov;
    const sum = ov.sum;
    const settings = data.settings;
    const end = S.monthEnd(ov.ym);
    const monthName = S.fmtMonth(ov.ym, false).toLowerCase();
    const prevName = S.fmtMonth(ov.prevYm, false).toLowerCase();
    const empty = data.txs.length === 0;
    const openTx = (tx) => S.openSheet(S.TxSheet, { tx });

    // Chiffre vedette
    const capped = ov.mode !== 'none';
    const hero = capped ? { label: ov.upcomingOut > 0 ? 'Reste à dépenser, charges à venir déduites' : 'Reste à dépenser ce mois-ci', cents: ov.free } : { label: 'Dépensé ce mois-ci', cents: sum.consumed };
    let heroSub = null;
    if (capped) {
      if (ov.free > 0) heroSub = ov.daysLeft === 1 ? html`Dernier jour du mois : <b>${m0(ov.free)}</b> pour aujourd’hui.` : html`Soit <b>${m0(ov.perDay)}</b> par jour jusqu’au ${S.fmtDateEnd(end)}`;
      else if (ov.left > 0) heroSub = html`Tes charges à venir (${m0(ov.upcomingOut)}) dépassent ce qu’il te reste.`;
      else heroSub = ov.mode === 'cap' ? html`Plafond du mois dépassé de <b>${m0(-ov.left)}</b>.` : html`Tu as dépensé <b>${m0(-ov.left)}</b> de plus que tes revenus.`;
    }
    const meterState = ov.mode === 'cap' ? ov.state : ov.left != null && ov.left < 0 ? 'stop' : 'ok';

    // Repères du jour et de fin de mois
    const dayBudget = capped && ov.free + m.spentToday > 0 ? Math.floor((ov.free + m.spentToday) / ov.daysLeft) : null;
    const todayOver = dayBudget != null && m.spentToday > dayBudget;
    let projDelta = null;
    if (ov.projected != null) {
      if (ov.cap) {
        const d = ov.projected - ov.cap;
        projDelta = d > 0 ? { cls: 'crit', icon: 'up', text: m0(d) + ' de trop' } : { cls: 'good', icon: 'dn', text: m0(-d) + ' de marge' };
      } else if (ov.usual) projDelta = { cls: '', icon: null, text: 'd’habitude ' + m0(ov.usual) };
    }

    // Stop loss en alerte
    const limited = m.statuses.filter((s) => s.lim > 0);
    const stops = limited.filter((s) => s.state === 'stop');
    const warns = limited.filter((s) => s.state === 'warn');
    const names = (list, withPct) => {
      const shown = list.slice(0, 3).map((s) => s.cat.n + (withPct ? ' (' + S.pct(s.ratio) + ')' : ''));
      return shown.join(', ') + (list.length > 3 ? ' et ' + S.count(list.length - 3, 'autre', 'autres') : '');
    };
    const openAlert = (list) => (list.length === 1 ? S.openSheet(S.CatDetailSheet, { id: list[0].cat.id }) : S.go('budgets'));

    // Courbe du mois
    const hasPace = sum.consumed > 0 || !!ov.prevCum;
    let paceSub;
    if (ov.prevSameDay > 0) {
      const r = sum.consumed / ov.prevSameDay - 1;
      paceSub = ma(sum.consumed) + ' dépensés au ' + (ov.dayIndex + 1) + ' ' + monthName + ' : ' + (Math.abs(r) < 0.02 ? 'autant qu’en ' + prevName : S.signedPct(r) + ' par rapport à ' + prevName) + ' à la même date.';
    } else paceSub = ma(sum.consumed) + ' dépensés en ' + S.count(ov.dayIndex + 1, 'jour', 'jours') + ', hors épargne.';
    const legend = [{ label: 'Ce mois', color: 'var(--series-1)', shape: 'line' }];
    if (ov.prevCum) legend.push({ label: S.cap(prevName), color: 'var(--series-muted)', shape: 'line' });
    if (ov.projected != null && ov.dayIndex < ov.days - 1) legend.push({ label: 'Projection', color: 'transparent', shape: 'dots' });
    const paceTable = () => {
      const rows = [];
      for (let i = 0; i < ov.days; i++) rows.push([i + 1 + ' ' + S.fmtMonthShort(ov.ym), i <= ov.dayIndex ? m0(ov.cum[i]) : '—', ov.prevCum ? m0(ov.prevCum[Math.min(i, ov.prevCum.length - 1)]) : '—']);
      return { head: ['Jour', 'Ce mois (cumul)', ov.prevCum ? S.cap(prevName) : 'Mois précédent'], rows };
    };

    const insights = allInsights ? m.insights : m.insights.slice(0, 3);
    const goals = Object.values(data.goals).sort((a, b) => a.c - b.c);

    return html`
      <${Header} title=${S.fmtMonth(ov.ym)} sub=${'Jour ' + (ov.dayIndex + 1) + ' sur ' + ov.days + (ov.daysLeft > 1 ? ' · ' + S.count(ov.daysLeft - 1, 'jour restant', 'jours restants') : ' · dernier jour du mois')}>
        <button class="icon-btn" aria-label="Réglages" onClick=${() => S.go('reglages')}><${Icon} name="sliders" size=${22} /></button>
      <//>
      <${Banners} app=${app} />

      <section class="card card-pad">
        <${Hero} label=${hero.label} cents=${hero.cents}>
          ${heroSub && html`<div class="hero-sub">${heroSub}</div>`}
        <//>
        ${capped
          ? html`
              <div style="margin-top:12px">
                <${Meter} large=${true} ratio=${ov.ratio} state=${meterState} alert=${ov.mode === 'cap' ? settings.alertPct / 100 : 0} pace=${ov.elapsed} label=${S.pct(ov.ratio) + (ov.mode === 'cap' ? ' du plafond du mois' : ' des revenus du mois')} />
              </div>
              <div class="cat-nums" style="margin-top:4px">
                <span><b>${ma(ov.used)}</b> ${ov.mode === 'cap' ? 'dépensés' : 'sortis'}</span>
                <span>sur ${ma(ov.base)}${ov.mode === 'cap' ? ' de plafond' : ' de revenus'}</span>
              </div>
            `
          : html`<div class="hero-sub">Sans plafond ni revenus, impossible de te dire ce qu’il te reste. <button class="link" style="color:var(--ink);text-decoration:underline" onClick=${() => S.openSheet(S.LimitsSheet)}>Fixer un plafond</button></div>`}
      </section>

      ${stops.length > 0 &&
      html`<button class="banner banner-crit" style="text-align:left" onClick=${() => openAlert(stops)}>
        <span class="alert-icon stop" style="background:var(--crit-solid);color:var(--on-crit)"><${Icon} name="lock" size=${17} /></span>
        <span class="banner-main"><b style="display:block">${S.plural(stops.length, 'Stop loss atteint', 'Stop loss atteints')}</b><span>${names(stops)}</span></span>
        <${Icon} name="right" size=${18} />
      </button>`}
      ${warns.length > 0 &&
      html`<button class="banner banner-warn" style="text-align:left" onClick=${() => openAlert(warns)}>
        <span class="alert-icon warn" style="background:none"><${Icon} name="alert" size=${19} /></span>
        <span class="banner-main"><b style="display:block">Bientôt au stop loss</b><span>${names(warns, true)}</span></span>
        <${Icon} name="right" size=${18} />
      </button>`}

      ${empty
        ? html`<section class="card">
            <${Empty} icon="wallet" title=${app.mode === 'real' ? 'Ton espace est prêt' : 'Aucune opération'} text="Ajoute ta première dépense avec le bouton +, ou importe un relevé de ta banque.">
              <button class="btn btn-primary" onClick=${() => S.addTx()}>Ajouter une dépense</button>
              <button class="btn btn-ghost btn-sm" style="margin-top:4px" onClick=${() => S.openImport()}>Importer un relevé</button>
            <//>
          </section>`
        : html`
            <div class="stats">
              <div class="card stat">
                <div class="stat-label">Aujourd’hui</div>
                <div class="stat-value num">${m0(m.spentToday)}</div>
                <div class=${'stat-delta' + (todayOver ? ' crit' : '')}>${dayBudget != null ? (todayOver ? 'repère dépassé (' + m0(dayBudget) + ')' : 'repère du jour : ' + m0(dayBudget)) : 'dépensé ce jour'}</div>
              </div>
              <div class="card stat">
                <div class="stat-label">Projeté fin de mois</div>
                <div class="stat-value num">${ov.projected != null ? '≈ ' + m0(ov.projected) : '—'}</div>
                <div class=${'stat-delta ' + (projDelta ? projDelta.cls : '')}>${projDelta ? html`${projDelta.icon && html`<${Icon} name=${projDelta.icon} size=${13} stroke=${2.4} />`}${projDelta.text}` : ov.projected != null ? 'projection' : 'pas assez de recul'}</div>
              </div>
            </div>
          `}

      ${data.review > 0 &&
      html`<button class="banner" style="text-align:left" onClick=${() => S.go('operations', { filter: 'review' })}>
        <span class="alert-icon warn"><${Icon} name="info" size=${18} /></span>
        <span class="banner-main"><b style="display:block">${S.count(data.review, 'opération à vérifier', 'opérations à vérifier')}</b><span class="muted">Ajoutées automatiquement : confirme-les d’un geste.</span></span>
        <${Icon} name="right" size=${18} />
      </button>`}

      ${hasPace &&
      html`<${ChartCard} title="Rythme du mois" sub=${paceSub} legend=${legend} table=${paceTable()}>
        <${PaceChart} days=${ov.days} dayIndex=${ov.dayIndex} cum=${ov.cum} prevCum=${ov.prevCum} prevLabel=${S.cap(prevName)} cap=${ov.cap} projected=${ov.projected} ym=${ov.ym} label=${'Dépenses cumulées de ' + monthName + '. ' + paceSub} />
      <//>`}

      ${!empty &&
      html`
        <${SectionHd} title="Stop loss" link=${limited.length ? 'Tout voir' : null} onLink=${() => S.go('budgets')} />
        ${limited.length
          ? html`<div class="card list">${limited.slice(0, 4).map((st) => html`<${CatRow} key=${st.cat.id} st=${st} settings=${settings} compact=${true} />`)}</div>`
          : html`<div class="card list">
              <button class="alert" onClick=${() => S.go('budgets')}>
                <span class="alert-icon info"><${Icon} name="shield" size=${18} /></span>
                <span style="flex:1;min-width:0"><span class="insight-title" style="display:block">Pose ton premier stop loss</span><span class="insight-text" style="display:block">Un montant à ne pas dépasser, par catégorie.</span></span>
                <${Icon} name="right" size=${18} class="row-chev" />
              </button>
            </div>`}
      `}

      ${m.insights.length > 0 &&
      html`
        <${SectionHd} title="À retenir" link=${m.insights.length > 3 ? (allInsights ? 'Réduire' : 'Tout voir (' + m.insights.length + ')') : null} onLink=${() => setAllInsights(!allInsights)} />
        <div class="card list">${insights.map((it) => html`<${InsightRow} key=${it.id} it=${it} />`)}</div>
      `}

      ${ov.upcoming.length > 0 &&
      html`
        <${SectionHd} title="À venir ce mois-ci" link="Gérer" onLink=${() => S.go('reglages')} />
        <div class="card list">
          ${ov.upcoming.slice(0, 4).map((u) => {
            const c = S.catOf(data.cats, u.r.c);
            const days = S.diffDays(today, u.date);
            return html`<button class="row" key=${u.id} onClick=${() => S.openSheet(S.RecSheet, { id: u.id })}>
              <span class="emo" aria-hidden="true">${c.e}</span>
              <span class="row-main"><span class="row-title" style="display:block">${u.r.n || c.n}</span><span class="row-sub" style="display:block">${S.cap(S.fmtDate(u.date))} · ${days === 1 ? 'demain' : 'dans ' + days + ' jours'}</span></span>
              <span class=${'row-end' + (u.r.t === 'i' ? ' good' : '')}>${u.r.t === 'i' ? S.money(u.r.a, { sign: true }) : S.money(-u.r.a)}</span>
            </button>`;
          })}
        </div>
        ${ov.upcoming.length > 4 && html`<p class="hint center" style="margin-top:-6px">et ${ov.upcoming.length - 4} de plus d’ici la fin du mois.</p>`}
      `}

      ${goals.length > 0 &&
      html`
        <${SectionHd} title="Objectifs" link="Nouveau" onLink=${() => S.openSheet(S.GoalSheet)} />
        <div class="card list">${goals.map((g) => html`<${GoalRow} key=${g.id} g=${g} />`)}</div>
      `}

      ${!empty &&
      html`
        <${SectionHd} title="Dernières opérations" link="Tout voir" onLink=${() => S.go('operations')} />
        <div class="card list">${data.txs.slice(0, 5).map((tx) => html`<${TxRow} key=${tx.id} tx=${tx} cats=${data.cats} showDate=${true} onOpen=${openTx} onDelete=${(t) => S.removeTx(store, t)} />`)}</div>
      `}
    `;
  }

  /* ---------- Opérations ---------- */
  const NO_FILTER = { type: 'all', cat: '', day: '', ym: '' };
  const fromParams = (p) => ({ type: p.filter || 'all', cat: p.cat || '', day: p.day || '', ym: p.ym || '' });

  function TxScreen({ app, nav }) {
    const data = app.data;
    const store = app.store;
    // Arrivée depuis un autre écran avec un filtre (un jour du bilan, une catégorie…).
    const seen = useRef(-1);
    let applied = null;
    if (seen.current !== nav.seq) {
      seen.current = nav.seq;
      const p = nav.params || {};
      if (p.day || p.cat || p.ym || p.filter) {
        applied = fromParams(p);
        S.setKept('tx.filter', applied);
        S.setKept('tx.query', '');
      }
    }
    const [query, setQuery] = S.useKept('tx.query', '');
    const [f, setF] = S.useKept('tx.filter', NO_FILTER);
    const [limit, setLimit] = useState(60);
    const sentinel = useRef(null);
    if (applied && (f !== applied || query)) {
      setF(applied);
      setQuery('');
    }
    const cat = f.cat && data.cats[f.cat] ? f.cat : '';
    const filtered = !!(query.trim() || f.type !== 'all' || cat || f.day || f.ym);

    const m = useMemo(() => {
      const q = S.normLabel(query);
      const qNum = query.replace(/\s/g, '').replace('.', ',');
      const hasDigit = /\d/.test(qNum);
      const list = [];
      const dayNet = {};
      const monthOut = {};
      let out = 0;
      let inc = 0;
      for (const tx of data.txs) {
        if (f.type === 'review' ? !tx.rv : f.type !== 'all' && tx.t !== f.type) continue;
        if (cat && tx.c !== cat) continue;
        if (f.day && tx.d !== f.day) continue;
        if (f.ym && tx.d.slice(0, 7) !== f.ym) continue;
        if (q || hasDigit) {
          const text = S.normLabel(tx.n + ' ' + S.catOf(data.cats, tx.c).n);
          const amount = (tx.a / 100).toFixed(2).replace('.', ',');
          if (!((q && text.indexOf(q) >= 0) || (hasDigit && amount.indexOf(qNum) >= 0))) continue;
        }
        list.push(tx);
        const signed = tx.t === 'i' ? tx.a : -tx.a;
        dayNet[tx.d] = (dayNet[tx.d] || 0) + signed;
        if (tx.t === 'i') inc += tx.a;
        else {
          out += tx.a;
          const ym = tx.d.slice(0, 7);
          monthOut[ym] = (monthOut[ym] || 0) + tx.a;
        }
      }
      return { list, dayNet, monthOut, out, inc };
    }, [S.dataKey(app), query, f, cat]);

    useEffect(() => setLimit(60), [query, f]);
    const more = m.list.length > limit;
    useEffect(() => {
      const el = sentinel.current;
      if (!el || typeof IntersectionObserver === 'undefined') return undefined;
      const io = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting) setLimit((n) => n + 60);
        },
        { root: el.closest('.scroller'), rootMargin: '500px' }
      );
      io.observe(el);
      return () => io.disconnect();
    }, [more, limit]);

    // Regroupement par jour, avec un intertitre à chaque changement de mois.
    const blocks = [];
    let group = null;
    let lastYm = '';
    const showMonths = !f.day && !f.ym;
    for (const tx of m.list.slice(0, limit)) {
      if (!group || group.d !== tx.d) {
        const ym = tx.d.slice(0, 7);
        if (showMonths && ym !== lastYm) {
          blocks.push({ month: ym });
          lastYm = ym;
        }
        group = { d: tx.d, txs: [] };
        blocks.push(group);
      }
      group.txs.push(tx);
    }

    const setType = (type) => setF(Object.assign({}, f, { type }));
    const clear = () => {
      setF(NO_FILTER);
      setQuery('');
    };
    const pickCat = () => S.openSheet(S.CatPickSheet, { type: f.type === 'i' ? 'i' : 'x', value: cat, allowNone: true, noneLabel: 'Toutes', title: 'Filtrer par catégorie', onPick: (id) => setF(Object.assign({}, f, { cat: id })) });
    const validateAll = () => {
      try {
        for (const tx of m.list) if (tx.rv) store.saveTx(Object.assign({}, tx, { rv: 0 }), tx);
        S.toast({ icon: 'check', kind: 'good', title: 'Opérations validées' });
        setType('all');
      } catch (e) {
        S.fail(e);
      }
    };
    const types = [
      ['all', 'Tout'],
      ['x', 'Dépenses'],
      ['i', 'Revenus'],
    ];
    if (data.review > 0 || f.type === 'review') types.push(['review', 'À vérifier' + (data.review ? ' · ' + data.review : '')]);
    const catObj = cat ? data.cats[cat] : null;
    const total = [];
    if (m.out) total.push(S.money(-m.out, { cents: 'never' }));
    if (m.inc) total.push(S.money(m.inc, { sign: true, cents: 'never' }));

    return html`
      <${Header} title="Opérations" sub=${data.txs.length ? S.count(m.list.length, 'opération', 'opérations') + (total.length ? ' · ' + total.join(' · ') : '') : 'Toutes tes dépenses et tes revenus'}>
        <button class="icon-btn" aria-label="Importer un relevé" onClick=${() => S.openImport()}><${Icon} name="upload" size=${22} /></button>
      <//>
      <${Banners} app=${app} />
      ${data.txs.length > 0 &&
      html`
        <div class="search">
          <${Icon} name="search" size=${18} />
          <input class="input" type="search" placeholder="Rechercher un libellé, un montant" aria-label="Rechercher" autocomplete="off" enterkeyhint="search" value=${query} onInput=${(e) => setQuery(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} />
        </div>
        <div class="chips" role="group" aria-label="Filtres">
          ${types.map(([v, label]) => html`<button key=${v} class="chip plain" aria-pressed=${f.type === v ? 'true' : 'false'} onClick=${() => setType(v)}>${label}</button>`)}
          ${catObj
            ? html`<button class="chip" aria-pressed="true" aria-label=${'Retirer le filtre ' + catObj.n} onClick=${() => setF(Object.assign({}, f, { cat: '' }))}><span aria-hidden="true">${catObj.e}</span><span class="t">${catObj.n}</span><${Icon} name="x" size=${14} stroke=${2.4} /></button>`
            : html`<button class="chip plain dashed" onClick=${pickCat}>Catégorie</button>`}
          ${f.day && html`<button class="chip plain" aria-pressed="true" aria-label="Retirer le filtre de date" onClick=${() => setF(Object.assign({}, f, { day: '' }))}>${S.fmtDate(f.day)}<${Icon} name="x" size=${14} stroke=${2.4} /></button>`}
          ${f.ym && html`<button class="chip plain" aria-pressed="true" aria-label="Retirer le filtre de mois" onClick=${() => setF(Object.assign({}, f, { ym: '' }))}>${S.fmtMonth(f.ym)}<${Icon} name="x" size=${14} stroke=${2.4} /></button>`}
        </div>
      `}
      ${f.type === 'review' && m.list.length > 0 && html`<button class="btn btn-secondary btn-sm" onClick=${validateAll}><${Icon} name="check" size=${16} />Tout valider (${m.list.length})</button>`}
      ${!data.txs.length
        ? html`<section class="card">
            <${Empty} icon="list" title="Aucune opération pour l’instant" text="Chaque dépense que tu ajoutes apparaît ici, classée par jour.">
              <button class="btn btn-primary" onClick=${() => S.addTx()}>Ajouter une dépense</button>
              <button class="btn btn-ghost btn-sm" style="margin-top:4px" onClick=${() => S.openImport()}>Importer un relevé</button>
            <//>
          </section>`
        : !m.list.length
          ? html`<section class="card">
              <${Empty} icon="search" title="Aucun résultat" text="Aucune opération ne correspond à ces critères.">
                <button class="btn btn-secondary btn-sm" onClick=${clear}>Effacer les filtres</button>
              <//>
            </section>`
          : blocks.map((b) =>
              b.month
                ? html`<div class="section-hd" key=${'m' + b.month}>
                    <h2 class="section-title">${S.fmtMonth(b.month)}</h2>
                    ${m.monthOut[b.month] > 0 && html`<span class="muted small num">${m0(m.monthOut[b.month])} dépensés</span>`}
                  </div>`
                : html`<div key=${b.d}>
                    <div class="day-hd" style="margin-bottom:8px;padding-top:0"><span>${S.fmtDayRelative(b.d)}</span><span class="num">${S.money(m.dayNet[b.d], { sign: true })}</span></div>
                    <div class="card list">${b.txs.map((tx) => html`<${TxRow} key=${tx.id} tx=${tx} cats=${data.cats} onOpen=${(t) => S.openSheet(S.TxSheet, { tx: t })} onDelete=${(t) => S.removeTx(store, t)} />`)}</div>
                  </div>`
            )}
      ${more && html`<div ref=${sentinel}><button class="btn btn-secondary btn-sm btn-full" onClick=${() => setLimit(limit + 120)}>Afficher la suite (${m.list.length - limit})</button></div>`}
      ${filtered && m.list.length > 0 && !more && html`<button class="btn btn-ghost btn-sm" onClick=${clear}>Effacer les filtres</button>`}
    `;
  }

  /* ---------- Stop loss ---------- */
  function BudgetScreen({ app }) {
    const data = app.data;
    const today = S.today();
    const settings = data.settings;
    const [showArch, setShowArch] = S.useKept('budgets.arch', false);
    const m = useMemo(() => {
      const ov = S.overview(data.index, data.cats, data.rec, settings, today);
      const statuses = S.allCatStatuses(data.cats, data.index, today, settings);
      return { ov, statuses };
    }, [S.dataKey(app)]);
    const ov = m.ov;
    const limited = m.statuses.filter((s) => s.lim > 0);
    const free = m.statuses.filter((s) => !s.lim);
    const incomeCats = data.catList.filter((c) => c.t === 'i' && !c.arch);
    const archived = data.catList.filter((c) => c.arch);
    const goals = Object.values(data.goals).sort((a, b) => a.c - b.c);
    const nStop = limited.filter((s) => s.state === 'stop').length;
    const nWarn = limited.filter((s) => s.state === 'warn').length;
    let sub;
    if (nStop) sub = S.count(nStop, 'stop loss atteint', 'stop loss atteints') + (nWarn ? ', ' + nWarn + ' en alerte' : '');
    else if (nWarn) sub = S.count(nWarn, 'catégorie en alerte', 'catégories en alerte');
    else sub = limited.length ? 'Tous tes stop loss tiennent' : 'Un montant à ne pas dépasser, par catégorie';
    const newCat = (type) => S.openSheet(S.CatSheet, { presetType: type });
    const editCap = () => S.openSheet(S.LimitsSheet);

    return html`
      <${Header} title="Stop loss" sub=${sub}>
        <button class="icon-btn" aria-label="Nouvelle catégorie" onClick=${() => newCat('x')}><${Icon} name="plus" size=${24} /></button>
      <//>
      <${Banners} app=${app} />

      <section class="card card-pad">
        <div style="display:flex;align-items:center;gap:10px">
          <h2 class="card-title" style="flex:1;min-width:0">Plafond du mois</h2>
          ${ov.cap > 0 && html`<${Pill} state=${ov.state} />`}
          <button class="link" onClick=${editCap}>${ov.cap ? 'Modifier' : 'Définir'}</button>
        </div>
        ${ov.cap
          ? html`
              <div style="margin-top:10px"><${Meter} large=${true} ratio=${ov.sum.consumed / ov.cap} state=${ov.state} alert=${settings.alertPct / 100} pace=${ov.elapsed} label=${S.pct(ov.sum.consumed / ov.cap) + ' du plafond du mois'} /></div>
              <div class="cat-nums" style="margin-top:4px">
                <span><b>${ma(ov.sum.consumed)}</b> sur ${ma(ov.cap)}</span>
                <span class=${ov.sum.consumed > ov.cap ? 'crit' : ''}>${ov.sum.consumed <= ov.cap ? 'reste ' + ma(ov.cap - ov.sum.consumed) : 'dépassé de ' + ma(ov.sum.consumed - ov.cap)}</span>
              </div>
              <p class="card-sub" style="margin-top:8px">Ton stop loss global : toutes tes dépenses du mois, hors épargne.${ov.projected != null && ov.daysLeft > 1 ? ' À ce rythme : ≈ ' + m0(ov.projected) + ' en fin de mois.' : ''}</p>
            `
          : html`<p class="card-sub" style="margin-top:6px">Un stop loss global sur l’ensemble de tes dépenses du mois, en plus de ceux par catégorie.</p>`}
      </section>

      <${SectionHd} title="Par catégorie" link="Nouvelle" onLink=${() => newCat('x')} />
      ${limited.length > 0 &&
      html`
        <div class="card list">${limited.map((st) => html`<${CatRow} key=${st.cat.id} st=${st} settings=${settings} />`)}</div>
        <div class="legend" style="padding:0 4px;margin-top:-4px" aria-hidden="true">
          <span class="legend-item"><i class="key-track" style="--mark:var(--surface)"></i>seuil d’alerte (${settings.alertPct} %)</span>
          <span class="legend-item"><i class="key-track" style="--mark:var(--ink-3)"></i>rythme régulier à ce jour</span>
        </div>
      `}
      ${free.length > 0 &&
      html`
        ${limited.length > 0 && html`<div class="day-hd" style="margin-bottom:-4px"><span>Sans stop loss</span><span>ce mois-ci</span></div>`}
        <div class="card list">
          ${free.map(
            (st) => html`<button class="row" key=${st.cat.id} onClick=${() => S.openSheet(S.CatDetailSheet, { id: st.cat.id })}>
              <span class="emo" aria-hidden="true">${st.cat.e}</span>
              <span class="row-main"><span class="row-title" style="display:block">${st.cat.n}</span><span class="row-sub" style="display:block">${st.count ? S.count(st.count, 'opération', 'opérations') : 'Aucune opération'}</span></span>
              <span class="row-end">${ma(st.spent)}</span>
              <${Icon} name="right" size=${18} class="row-chev" />
            </button>`
          )}
        </div>
      `}
      ${!limited.length &&
      !free.length &&
      html`<section class="card">
        <${Empty} icon="shield" title="Aucune catégorie" text="Crée une catégorie, puis fixe-lui un stop loss.">
          <button class="btn btn-primary" onClick=${() => newCat('x')}>Nouvelle catégorie</button>
        <//>
      </section>`}

      <${SectionHd} title="Revenus" link="Nouvelle" onLink=${() => newCat('i')} />
      ${incomeCats.length > 0
        ? html`<div class="card list">
            ${incomeCats.map((c) => {
              const got = ov.sum.incomeByCat[c.id];
              return html`<button class="row" key=${c.id} onClick=${() => S.openSheet(S.CatSheet, { id: c.id })}>
                <span class="emo" aria-hidden="true">${c.e}</span>
                <span class="row-main"><span class="row-title" style="display:block">${c.n}</span><span class="row-sub" style="display:block">${got ? S.count(got.count, 'revenu', 'revenus') + ' ce mois-ci' : 'Rien ce mois-ci'}</span></span>
                <span class=${'row-end' + (got ? ' good' : '')}>${got ? S.money(got.total, { sign: true, cents: 'auto' }) : ma(0)}</span>
                <${Icon} name="right" size=${18} class="row-chev" />
              </button>`;
            })}
          </div>`
        : html`<p class="hint" style="margin:0 4px">Aucune catégorie de revenu.</p>`}

      <${SectionHd} title="Objectifs d’épargne" link="Nouveau" onLink=${() => S.openSheet(S.GoalSheet)} />
      ${goals.length > 0
        ? html`<div class="card list">${goals.map((g) => html`<${GoalRow} key=${g.id} g=${g} />`)}</div>`
        : html`<p class="hint" style="margin:0 4px">Un voyage, un fonds de secours, un achat : fixe un montant et suis ta progression.</p>`}

      ${archived.length > 0 &&
      html`
        <button class="btn btn-ghost btn-sm" aria-expanded=${showArch ? 'true' : 'false'} onClick=${() => setShowArch(!showArch)}>${showArch ? 'Masquer' : 'Afficher'} les catégories archivées (${archived.length})</button>
        ${showArch &&
        html`<div class="card list">
          ${archived.map(
            (c) => html`<button class="row" key=${c.id} onClick=${() => S.openSheet(S.CatSheet, { id: c.id })}>
              <span class="emo" aria-hidden="true">${c.e}</span>
              <span class="row-main"><span class="row-title" style="display:block">${c.n}</span><span class="row-sub" style="display:block">Archivée · ${c.t === 'i' ? 'revenu' : 'dépense'}</span></span>
              <${Icon} name="right" size=${18} class="row-chev" />
            </button>`
          )}
        </div>`}
      `}
    `;
  }

  Object.assign(S, { Header, SectionHd, Banners, CatRow, GoalRow, HomeScreen, TxScreen, BudgetScreen });
})(window.Seuil);
