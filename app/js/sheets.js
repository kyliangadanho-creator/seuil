/* Seuil — sheets.js
 * Feuilles de saisie : opération (avec contrôle du stop loss), catégorie, détail d'une
 * catégorie, récurrence, objectif, import d'un relevé, création de l'espace.
 */
(function (S) {
  'use strict';
  const { useState, useEffect, useMemo, useRef } = window.preactHooks;
  const html = S.html;
  const { Icon, Sheet, Segmented, Switch, Pill, Meter, HoldButton, Keypad, MoneyInput, TxRow, Empty } = S;

  S.useApp = () => S.useSource(S.session);
  const base = (p) => ({ open: p.open, isTop: p.isTop, onClose: p.onClose });
  const fail = (e) => {
    const code = e && e.code;
    S.toast({ icon: 'alert', kind: 'crit', title: code === 'month_full' ? 'Trop d’opérations sur ce mois' : 'Enregistrement impossible', sub: code === 'month_full' ? 'Ce mois ne peut plus en recevoir.' : 'Réessaie dans un instant.' });
  };
  S.fail = fail;

  /* ---------- Actions partagées ---------- */
  S.removeTx = function (store, tx) {
    store.deleteTx(tx);
    S.toast({
      icon: 'trash',
      title: 'Opération supprimée',
      sub: S.money(tx.a) + (tx.n ? ' · ' + tx.n : ''),
      action: {
        label: 'Annuler',
        run: () => {
          try {
            store.saveTx(tx, null);
          } catch (e) {
            fail(e);
          }
        },
      },
    });
  };
  const PERIOD_OF = { w: 'par semaine', m: 'par mois', y: 'par an' };
  S.PERIOD_OF = PERIOD_OF;

  /* ---------- Opération : ajouter ou modifier ---------- */
  function TxSheet(p) {
    const app = S.useApp();
    const data = app.data;
    const store = app.store;
    const editing = p.tx || null;
    const preset = p.preset || {};
    const [type, setType] = useState(editing ? editing.t : preset.t || 'x');
    const [raw, setRaw] = useState(editing ? S.centsToRaw(editing.a) : '');
    const [cat, setCat] = useState(editing ? editing.c : preset.c || '');
    const [date, setDate] = useState(editing ? editing.d : preset.d || S.today());
    const [note, setNote] = useState(editing ? editing.n : '');
    const [shake, setShake] = useState(0);
    const touched = useRef(!!(editing || preset.c));
    const digits = S.currency().digits;
    const amount = S.rawToCents(raw);
    const version = data ? data.version : 0;

    const cats = useMemo(() => {
      if (!data) return [];
      const use = {};
      S.eachInRange(data.index, S.addDays(S.today(), -90), S.today(), (tx) => {
        use[tx.c] = (use[tx.c] || 0) + 1;
      });
      return data.catList.filter((c) => c.t === type && (!c.arch || c.id === cat)).sort((a, b) => (use[b.id] || 0) - (use[a.id] || 0) || a.o - b.o);
    }, [version, type]);

    const catObj = data && cat ? data.cats[cat] : null;
    const chk = data && type === 'x' && catObj ? S.checkStop(catObj, amount, date, data.index, data.settings, editing && editing.id) : { lim: 0, crosses: false };
    const glob = data && type === 'x' ? S.checkGlobal(amount, date, catObj, data.index, data.cats, data.settings, editing && editing.id) : { lim: 0, crosses: false };
    const crosses = amount > 0 && (chk.crosses || glob.crosses);
    const lock = crosses && data && data.settings.stopMode === 'lock';
    const ready = amount > 0 && (!!cat || !cats.length);

    const onKey = (k) => {
      const next = S.amountKey(raw, k, digits);
      if (next === null) setShake((n) => n + 1);
      else setRaw(next);
    };

    const submit = () => {
      if (!ready || !data) {
        if (!amount) setShake((n) => n + 1);
        return;
      }
      const label = note.trim();
      const tx = { a: amount, t: type, c: cat, d: date, n: label, ov: type === 'x' && crosses ? 1 : 0, rv: 0, src: editing ? editing.src : '', rid: editing ? editing.rid : '' };
      let id;
      try {
        id = store.saveTx(editing ? Object.assign({ id: editing.id }, tx) : tx, editing);
        if (label && cat && touched.current && data.rules[S.ruleKey(label)] !== cat) store.saveRule(S.ruleKey(label), cat);
      } catch (e) {
        fail(e);
        return;
      }
      const saved = Object.assign({ id }, tx);
      const undo = {
        label: 'Annuler',
        run: () => {
          try {
            if (editing) store.saveTx(editing, saved);
            else store.deleteTx(saved);
          } catch (e) {
            fail(e);
          }
        },
      };
      const name = catObj ? catObj.n : 'Sans catégorie';
      if (type === 'x' && chk.lim && chk.after >= chk.lim) {
        S.haptic('stop');
        S.toast({ icon: 'lock', kind: 'crit', title: name + (chk.crosses ? ' : stop loss dépassé' : ' : stop loss atteint'), sub: S.money(chk.after, { cents: 'auto' }) + ' sur ' + S.money(chk.lim, { cents: 'auto' }), action: undo });
      } else if (type === 'x' && glob.crosses) {
        S.haptic('stop');
        S.toast({ icon: 'lock', kind: 'crit', title: 'Plafond du mois dépassé', sub: S.money(glob.after, { cents: 'auto' }) + ' sur ' + S.money(glob.lim, { cents: 'auto' }), action: undo });
      } else if (type === 'x' && chk.lim && chk.after >= chk.alertAt) {
        S.haptic('warn');
        S.toast({ icon: 'alert', kind: 'warn', title: name + ' : ' + S.pct(chk.after / chk.lim) + ' du stop loss', sub: 'Reste ' + S.money(chk.left, { cents: 'auto' }), action: undo });
      } else {
        S.haptic('ok');
        S.toast({ icon: 'check', kind: 'good', title: editing ? 'Opération modifiée' : type === 'i' ? 'Revenu ajouté' : 'Dépense ajoutée', sub: S.money(amount) + ' · ' + name, action: undo });
      }
      p.onClose();
    };

    // Clavier physique : chiffres, virgule, retour arrière, Entrée.
    const live = useRef(null);
    live.current = { onKey, submit, lock };
    useEffect(() => {
      if (!p.open || !p.isTop) return undefined;
      const fn = (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const el = document.activeElement;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
        if (/^\d$/.test(e.key)) live.current.onKey(e.key);
        else if (e.key === ',' || e.key === '.') live.current.onKey('.');
        else if (e.key === 'Backspace') live.current.onKey('del');
        else if (e.key === 'Enter' && !live.current.lock && !(el && el.tagName === 'BUTTON')) live.current.submit();
        else return;
        e.preventDefault();
      };
      document.addEventListener('keydown', fn);
      return () => document.removeEventListener('keydown', fn);
    }, [p.open, p.isTop]);

    // La catégorie choisie (à l'ouverture, ou devinée d'après la note) reste visible dans le bandeau.
    const chipsRef = useRef(null);
    useEffect(() => {
      const el = chipsRef.current;
      const on = el && el.querySelector('[aria-pressed="true"]');
      if (!on) return;
      const left = on.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
      if (left < el.scrollLeft + 16 || left + on.offsetWidth > el.scrollLeft + el.clientWidth - 16) el.scrollTo({ left: Math.max(0, left - (el.clientWidth - on.offsetWidth) / 2), behavior: S.reducedMotion() ? 'auto' : 'smooth' });
    }, [cat, type]);

    if (!data) return null;

    // Ligne d'état du stop loss, mise à jour à chaque chiffre tapé.
    let line = null;
    if (type === 'x' && catObj) {
      const span = S.PERIOD_THIS[chk.per || 'm'];
      if (!chk.lim) line = glob.crosses && amount ? { tone: 'crit', icon: 'lock', text: 'Dépasse ton plafond du mois de ' + S.money(glob.overBy, { cents: 'auto' }) + '.' } : null;
      else if (!amount) line = chk.locked ? { tone: 'crit', icon: 'lock', text: 'Stop loss atteint ' + span + ' : ' + S.money(chk.before, { cents: 'auto' }) + ' sur ' + S.money(chk.lim, { cents: 'auto' }) + '.' } : { tone: '', text: 'Reste ' + S.money(chk.lim - chk.before, { cents: 'auto' }) + ' sur ' + S.money(chk.lim, { cents: 'auto' }) + ' ' + span + '.' };
      else if (chk.crosses) line = { tone: 'crit', icon: 'lock', text: (chk.locked ? 'Stop loss déjà atteint : dépassement de ' : 'Dépasse ton stop loss de ') + S.money(chk.overBy, { cents: 'auto' }) + ' (' + S.money(chk.after, { cents: 'auto' }) + ' sur ' + S.money(chk.lim, { cents: 'auto' }) + ')' + (glob.crosses ? ', et ton plafond du mois.' : '.') };
      else if (glob.crosses) line = { tone: 'crit', icon: 'lock', text: 'Dépasse ton plafond du mois de ' + S.money(glob.overBy, { cents: 'auto' }) + '.' };
      else if (chk.after === chk.lim) line = { tone: 'warn', icon: 'alert', text: 'Tu atteins pile ton stop loss de ' + S.money(chk.lim, { cents: 'auto' }) + '.' };
      else if (chk.after >= chk.alertAt) line = { tone: 'warn', icon: 'alert', text: 'Après : ' + S.pct(chk.after / chk.lim) + ' du stop loss, il restera ' + S.money(chk.left, { cents: 'auto' }) + '.' };
      else line = { tone: '', text: 'Après : il restera ' + S.money(chk.left, { cents: 'auto' }) + ' sur ' + S.money(chk.lim, { cents: 'auto' }) + ' ' + span + '.' };
    } else if (type === 'x' && !catObj && glob.crosses && amount) line = { tone: 'crit', icon: 'lock', text: 'Dépasse ton plafond du mois de ' + S.money(glob.overBy, { cents: 'auto' }) + '.' };

    const shown = S.formatRaw(raw);
    const symbolFirst = S.moneyParts(0).symbolFirst;
    const cur = html`<span class="cur">${S.currency().symbol}</span>`;
    const verb = editing ? 'Enregistrer' : 'Ajouter';
    const dateLabel = date === S.today() ? 'Aujourd’hui' : date === S.addDays(S.today(), -1) ? 'Hier' : S.fmtDate(date);

    const top = html`
      <div style="display:flex;align-items:center;gap:8px;padding:0 8px 6px 16px">
        <div style="flex:1;min-width:0">
          <${Segmented}
            label="Type d’opération"
            value=${type}
            options=${[
              { value: 'x', label: 'Dépense' },
              { value: 'i', label: 'Revenu' },
            ]}
            onChange=${(t) => {
              setType(t);
              setCat('');
              touched.current = false;
            }}
          />
        </div>
        ${editing &&
        html`<button
          class="icon-btn"
          aria-label="Supprimer l’opération"
          onClick=${() => {
            S.removeTx(store, editing);
            p.onClose();
          }}
        >
          <${Icon} name="trash" />
        </button>`}
        <button class="icon-btn" aria-label="Fermer" onClick=${p.onClose}><${Icon} name="x" /></button>
      </div>
    `;
    const footer = html`
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px">
        <${Keypad} onKey=${onKey} decimal=${S.currency().decimal} noDecimal=${!digits} />
        ${lock
          ? html`<${HoldButton} class="btn btn-crit btn-full fit" icon="lock" label="Maintenir pour dépasser" disabled=${!ready} onConfirm=${submit} />`
          : html`<button class=${'btn btn-full fit ' + (crosses ? 'btn-crit' : 'btn-primary')} disabled=${!ready} onClick=${submit}>${crosses ? verb + ' quand même' : !amount ? verb : !cat && cats.length ? 'Choisis une catégorie' : verb + ' ' + S.money(amount, { cents: 'auto' })}</button>`}
      </div>
    `;
    return html`
      <${Sheet} ...${base(p)} label=${editing ? 'Modifier l’opération' : 'Nouvelle opération'} top=${top} footer=${footer}>
        <div class="stack">
          <div key=${shake} class=${'amount' + (!raw ? ' is-empty' : '') + (shown.length > 7 ? ' long' : '') + (shake ? ' shake' : '')} aria-live="polite" aria-label=${'Montant : ' + S.money(amount)}>
            ${symbolFirst && cur}<span class="val">${shown}</span>${!symbolFirst && cur}
          </div>
          <div class="chips" role="group" aria-label="Catégorie" ref=${chipsRef}>
            ${cats.map(
              (c) => html`<button
                key=${c.id}
                class="chip"
                aria-pressed=${c.id === cat ? 'true' : 'false'}
                onClick=${() => {
                  touched.current = true;
                  setCat(c.id);
                }}
              >
                <span aria-hidden="true">${c.e}</span><span class="t">${c.n}</span>
              </button>`
            )}
            <button
              class="chip dashed plain"
              onClick=${() =>
                S.openSheet(CatSheet, {
                  presetType: type,
                  onSaved: (id) => {
                    touched.current = true;
                    setCat(id);
                  },
                })}
            >
              <${Icon} name="plus" size=${16} /> Nouvelle
            </button>
          </div>
          <div class=${'stopline ' + (line ? line.tone : '')} role="status">${line && line.icon && html`<${Icon} name=${line.icon} size=${15} stroke=${2.2} />`}<span>${line ? line.text : ' '}</span></div>
          <div class="tx-meta">
            <button class="date-btn" onClick=${() => S.pickDate({ value: date, max: S.today(), onPick: setDate, title: 'Date de l’opération' })}><${Icon} name="calendar" size=${17} />${dateLabel}</button>
            <input
              class="input"
              type="text"
              placeholder="Note (facultatif)"
              aria-label="Note"
              maxlength="80"
              autocomplete="off"
              enterkeyhint="done"
              value=${note}
              onInput=${(e) => {
                const v = e.target.value;
                setNote(v);
                if (!touched.current) {
                  const g = S.guessCategory(v, type, data.rules, data.cats);
                  if (g.why === 'rule' || g.why === 'hint') setCat(g.id);
                }
              }}
              onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()}
            />
          </div>
        </div>
      <//>
    `;
  }

  /* ---------- Choix d'une catégorie ---------- */
  function CatPickSheet(p) {
    const app = S.useApp();
    const list = app.data ? app.data.catList.filter((c) => c.t === p.type && !c.arch) : [];
    return html`
      <${Sheet} ...${base(p)} title=${p.title || 'Catégorie'}>
        <div class="chips wrap">
          ${list.map(
            (c) => html`<button
              key=${c.id}
              class="chip"
              aria-pressed=${c.id === p.value ? 'true' : 'false'}
              onClick=${() => {
                p.onPick(c.id);
                p.onClose();
              }}
            >
              <span aria-hidden="true">${c.e}</span><span class="t">${c.n}</span>
            </button>`
          )}
          ${p.allowNone &&
          html`<button
            class="chip plain"
            aria-pressed=${!p.value ? 'true' : 'false'}
            onClick=${() => {
              p.onPick('');
              p.onClose();
            }}
          >
            ${p.noneLabel || 'Toutes'}
          </button>`}
        </div>
      <//>
    `;
  }

  /* ---------- Catégorie : créer ou modifier ---------- */
  function CatSheet(p) {
    const app = S.useApp();
    const data = app.data;
    const store = app.store;
    const existing = data && p.id ? data.cats[p.id] : null;
    const [name, setName] = useState(existing ? existing.n : '');
    const [emoji, setEmoji] = useState(existing ? existing.e : '🧾');
    const [type] = useState(existing ? existing.t : p.presetType || 'x');
    const [group, setGroup] = useState(existing ? existing.g : 'want');
    const [lim, setLim] = useState(existing ? existing.lim : 0);
    const [per, setPer] = useState(existing ? existing.per : 'm');
    const [err, setErr] = useState('');
    const suggestion = useMemo(() => (data && existing && type === 'x' ? S.suggestLimit(data.index, existing.id, per, S.today()) : null), [per, data && data.version]);
    // À l'ouverture, l'icône choisie est amenée dans la partie visible du bandeau.
    const strip = useRef(null);
    useEffect(() => {
      const el = strip.current;
      const on = el && el.querySelector('[aria-pressed="true"]');
      if (on) el.scrollLeft = Math.max(0, on.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft - (el.clientWidth - on.offsetWidth) / 2);
    }, []);
    if (!data) return null;
    const count = existing ? data.txs.reduce((n, tx) => n + (tx.c === existing.id ? 1 : 0), 0) : 0;

    const save = () => {
      const n = name.trim();
      if (!n) return setErr('Donne un nom à la catégorie.');
      const clash = data.catList.find((c) => c.t === type && c.id !== (existing && existing.id) && c.n.toLowerCase() === n.toLowerCase());
      if (clash) return setErr('Une catégorie porte déjà ce nom.');
      const body = { n: n.slice(0, 30), e: emoji || '🧾', t: type, g: type === 'x' ? group : 'need', lim: type === 'x' ? lim : 0, per };
      if (!existing) {
        body.o = data.catList.reduce((m, c) => Math.max(m, c.o), 0) + 1;
        body.c = Date.now();
        body.arch = false;
      }
      try {
        const id = store.saveCat(existing ? existing.id : null, body);
        S.haptic('ok');
        S.toast({ icon: 'check', kind: 'good', title: existing ? 'Catégorie modifiée' : 'Catégorie créée', sub: emoji + ' ' + n + (body.lim ? ' · stop loss ' + S.money(body.lim, { cents: 'auto' }) + ' ' + PERIOD_OF[per] : '') });
        p.onSaved && p.onSaved(id);
        p.onClose();
      } catch (e) {
        fail(e);
      }
    };
    const archive = () => {
      store.saveCat(existing.id, { arch: !existing.arch });
      S.toast({ icon: 'check', title: existing.arch ? 'Catégorie réactivée' : 'Catégorie archivée', sub: existing.arch ? '' : 'Son historique est conservé.' });
      p.onClose();
    };
    const remove = async () => {
      const ok = await S.confirm({
        title: 'Supprimer « ' + existing.n + ' » ?',
        text: count ? S.count(count, 'opération passera', 'opérations passeront') + ' en « Sans catégorie ». Pour garder l’historique rangé, archive plutôt la catégorie.' : 'Cette catégorie n’a aucune opération.',
        confirmLabel: 'Supprimer',
        danger: true,
      });
      if (!ok) return;
      store.deleteCat(existing.id);
      S.toast({ icon: 'trash', title: 'Catégorie supprimée' });
      p.onClose();
      p.onDeleted && p.onDeleted();
    };

    return html`
      <${Sheet} ...${base(p)} title=${existing ? 'Modifier la catégorie' : type === 'i' ? 'Nouvelle catégorie de revenu' : 'Nouvelle catégorie'} footer=${html`<button class="btn btn-primary" onClick=${save}>${existing ? 'Enregistrer' : 'Créer la catégorie'}</button>`}>
        <div class="field">
          <label class="label" for="cat-name">Nom</label>
          <div style="display:flex;gap:8px">
            <span class="emo" style="width:48px;height:48px;font-size:24px" aria-hidden="true">${emoji}</span>
            <input
              class="input"
              id="cat-name"
              type="text"
              maxlength="30"
              autocomplete="off"
              enterkeyhint="done"
              placeholder=${type === 'i' ? 'Ex. Freelance' : 'Ex. Animaux'}
              value=${name}
              onInput=${(e) => {
                setName(e.target.value);
                setErr('');
              }}
              onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()}
            />
          </div>
          ${err && html`<p class="hint err" role="alert">${err}</p>`}
        </div>
        ${type === 'x' &&
        html`
          <div class="field">
            <label class="label" for="cat-lim">Stop loss</label>
            <${MoneyInput} id="cat-lim" label="Stop loss" value=${lim} onChange=${setLim} placeholder="Aucun" />
            <div style="margin-top:8px"><${Segmented} label="Période du stop loss" value=${per} options=${[{ value: 'w', label: 'Par semaine' }, { value: 'm', label: 'Par mois' }, { value: 'y', label: 'Par an' }]} onChange=${setPer} /></div>
            ${suggestion
              ? html`<p class="hint">
                  D’habitude : ${S.money(suggestion.average, { cents: 'never' })} ${PERIOD_OF[per]} (moyenne sur ${S.count(suggestion.periods, 'période', 'périodes')}).${' '}
                  <button class="link" style="font-size:13px;color:var(--ink);text-decoration:underline" onClick=${() => setLim(suggestion.amount)}>Fixer à ${S.money(suggestion.amount, { cents: 'never' })}</button>
                </p>`
              : html`<p class="hint">Le montant à ne pas dépasser. Alerte à ${data.settings.alertPct} %, ${data.settings.stopMode === 'lock' ? 'verrouillage' : 'avertissement'} à 100 %. Laisse vide pour ne pas en mettre.</p>`}
          </div>
        `}
        <div class="field">
          <span class="label">Icône</span>
          <div class="emoji-grid strip" role="group" aria-label="Icône" ref=${strip}>${S.EMOJIS.map((e) => html`<button key=${e} class="emoji-btn" aria-pressed=${e === emoji ? 'true' : 'false'} aria-label=${'Icône ' + e} onClick=${() => setEmoji(e)}>${e}</button>`)}</div>
        </div>
        ${type === 'x' &&
        html`
          <div class="field">
            <span class="label">Famille</span>
            <${Segmented} label="Famille" value=${group} options=${[{ value: 'need', label: 'Besoin' }, { value: 'want', label: 'Envie' }, { value: 'save', label: 'Épargne' }]} onChange=${setGroup} />
            <p class="hint">${S.GROUPS[group].hint}. Sert au partage 50 / 30 / 20 du bilan.</p>
          </div>
        `}
        ${existing &&
        html`<div style="display:flex;gap:10px;margin-top:20px">
          <button class="btn btn-secondary btn-sm" style="flex:1" onClick=${archive}>${existing.arch ? 'Réactiver' : 'Archiver'}</button>
          <button class="btn btn-danger btn-sm" style="flex:1" onClick=${remove}>Supprimer</button>
        </div>`}
      <//>
    `;
  }

  /* ---------- Détail d'une catégorie ---------- */
  function CatDetailSheet(p) {
    const app = S.useApp();
    const data = app.data;
    const [cut, setCut] = useState(20);
    const cat = data ? data.cats[p.id] : null;
    const today = S.today();
    const st = useMemo(() => (cat ? S.catStatus(cat, data.index, today, data.settings) : null), [data && data.version, p.id]);
    const history = useMemo(() => {
      if (!cat) return [];
      const out = [];
      for (let k = 5; k >= 0; k--) {
        const r = S.periodRange(cat.per, k ? S.prevPeriodRef(cat.per, today, k) : today);
        let total = 0;
        S.eachInRange(data.index, r.start, r.end, (tx) => {
          if (tx.t === 'x' && tx.c === cat.id) total += tx.a;
        });
        const label = cat.per === 'm' ? S.fmtMonthShort(S.ymOf(r.start)) : cat.per === 'y' ? r.start.slice(0, 4) : +r.start.slice(8, 10) + '/' + +r.start.slice(5, 7);
        const title = cat.per === 'm' ? S.fmtMonth(S.ymOf(r.start)) : cat.per === 'y' ? 'Année ' + r.start.slice(0, 4) : 'Semaine du ' + S.fmtDate(r.start);
        out.push({ label, title, values: [total] });
      }
      return out;
    }, [data && data.version, p.id]);
    if (!data || !cat || !st) return null;
    const recent = [];
    S.eachInRange(data.index, st.range.start, st.range.end, (tx) => {
      if (tx.t === 'x' && tx.c === cat.id) recent.push(tx);
    });
    const span = S.PERIOD_THIS[st.per];
    const monthlyUsual = st.usual ? (st.per === 'w' ? (st.usual * 52) / 12 : st.per === 'y' ? st.usual / 12 : st.usual) : 0;
    const saving = Math.round((monthlyUsual * cut) / 100);
    const edit = () => S.openSheet(CatSheet, { id: cat.id, onDeleted: p.onClose });
    const hasHistory = history.some((d, i) => i < 5 && d.values[0] > 0);

    return html`
      <${Sheet}
        ...${base(p)}
        title=${cat.e + '  ' + cat.n}
        headerEnd=${html`<button class="icon-btn" aria-label="Modifier la catégorie" onClick=${edit}><${Icon} name="pencil" /></button>`}
        footer=${html`<button class="btn btn-secondary" onClick=${edit}>Modifier</button><button class="btn btn-primary" onClick=${() => S.openSheet(TxSheet, { preset: { c: cat.id, t: 'x' } })}>Ajouter une dépense</button>`}
      >
        <div class="stack-lg">
          <div>
            <div style="display:flex;align-items:center;gap:8px;justify-content:space-between">
              <div class="hero-label">Dépensé ${span}</div>
              <${Pill} state=${st.state} />
            </div>
            <div class="stat-value num" style="font-size:34px;margin-top:2px">${S.money(st.spent)}</div>
            ${st.lim
              ? html`
                  <div style="margin-top:8px"><${Meter} large=${true} ratio=${st.ratio} state=${st.state} alert=${data.settings.alertPct / 100} pace=${st.elapsed} label=${S.pct(st.ratio) + ' du stop loss'} /></div>
                  <div class="cat-nums" style="margin-top:4px"><span>${S.pct(st.ratio)} du stop loss</span><span>${S.money(st.lim, { cents: 'auto' })} ${PERIOD_OF[st.per]}</span></div>
                `
              : html`<p class="hint">Aucun stop loss sur cette catégorie. <button class="link" style="font-size:13px;color:var(--ink);text-decoration:underline" onClick=${edit}>En définir un</button></p>`}
          </div>
          ${st.lim > 0 &&
          html`<div>
            <div class="kv"><span>${st.left >= 0 ? 'Reste' : 'Dépassement'}</span><span class=${st.left < 0 ? 'crit' : ''}>${S.money(Math.abs(st.left))}</span></div>
            ${st.left > 0 && html`<div class="kv"><span>Soit par jour, sur ${S.count(st.daysLeft, 'jour', 'jours')}</span><span>${S.money(st.perDay, { cents: 'never' })}</span></div>`}
            ${st.projected != null && html`<div class="kv"><span>Projection en fin de période</span><span class=${st.projected > st.lim ? 'crit' : ''}>≈ ${S.money(st.projected, { cents: 'never' })}</span></div>`}
            ${st.willHit && st.state !== 'stop' && html`<div class="kv"><span>Stop loss atteint vers le</span><span>${S.fmtDate(st.hitDate)}</span></div>`}
            ${st.usualToDate != null && st.periods > 0 && html`<div class="kv"><span>D’habitude à ce stade</span><span>${S.money(st.usualToDate, { cents: 'never' })}</span></div>`}
            <p class="hint">Le trait gris sur la jauge marque où tu en serais avec des dépenses régulières. ${st.method === 'history' ? 'La projection part de tes ' + S.count(st.periods, 'dernière période', 'dernières périodes') + ', ajustée à ton rythme actuel.' : st.method === 'linear' ? 'La projection prolonge le rythme de tes dépenses courantes.' : ''}</p>
          </div>`}
          ${hasHistory &&
          html`<div>
            <div class="card-title" style="margin-bottom:8px">${st.per === 'w' ? 'Les 6 dernières semaines' : st.per === 'y' ? 'Les 6 dernières années' : 'Les 6 derniers mois'}</div>
            ${st.lim > 0 && html`<div style="margin-bottom:10px"><${S.Legend} items=${[{ label: 'Dépensé', color: 'var(--series-1)' }, { label: 'Stop loss', color: 'transparent', shape: 'dash' }]} /></div>`}
            <${S.Columns} height=${150} data=${history} series=${[{ name: 'Dépensé', color: 'var(--series-1)' }]} refLine=${st.lim ? { value: st.lim, label: 'Stop loss' } : null} label=${'Dépenses de ' + cat.n + ' sur 6 périodes'} />
          </div>`}
          ${monthlyUsual > 0 &&
          html`<div>
            <div class="card-title">Et si tu réduisais ?</div>
            <p class="card-sub">Avec ${cut} % de moins : <b style="color:var(--ink)">${S.money(saving, { cents: 'never' })}</b> par mois, <b style="color:var(--ink)">${S.money(saving * 12, { cents: 'never' })}</b> par an.</p>
            <input type="range" min="5" max="50" step="5" value=${cut} aria-label="Réduction en pourcentage" onInput=${(e) => setCut(+e.target.value)} />
          </div>`}
          <div>
            <div class="card-title" style="margin-bottom:6px">Opérations ${span}</div>
            ${recent.length
              ? html`<div class="card list" style="box-shadow:0 0 0 1px var(--ring)">${recent.slice(0, 12).map((tx) => html`<${TxRow} key=${tx.id} tx=${tx} cats=${data.cats} hideCat=${true} showDate=${true} onOpen=${(t) => S.openSheet(TxSheet, { tx: t })} />`)}</div>
                  ${recent.length > 12 && html`<p class="hint center">et ${recent.length - 12} autres, visibles dans Opérations.</p>`}`
              : html`<p class="hint">Aucune dépense ${span}.</p>`}
          </div>
        </div>
      <//>
    `;
  }

  /* ---------- Opération récurrente ---------- */
  function RecSheet(p) {
    const app = S.useApp();
    const data = app.data;
    const store = app.store;
    const existing = data && p.id ? data.rec[p.id] : null;
    const from = existing || p.preset || {};
    const [name, setName] = useState(from.n || '');
    const [amount, setAmount] = useState(from.a || 0);
    const [type, setType] = useState(from.t || 'x');
    const [cat, setCat] = useState(from.c || '');
    const [day, setDay] = useState(from.day || +S.today().slice(8, 10));
    const [start, setStart] = useState(existing ? existing.start : S.today());
    const [on, setOn] = useState(existing ? existing.on : true);
    const [err, setErr] = useState('');
    if (!data) return null;
    const cats = data.catList.filter((c) => c.t === type && (!c.arch || c.id === cat));
    const save = () => {
      if (!name.trim()) return setErr('Donne un libellé.');
      if (!(amount > 0)) return setErr('Indique un montant.');
      if (!cat && cats.length) return setErr('Choisis une catégorie.');
      try {
        store.saveRec(existing ? existing.id : null, { n: name.trim().slice(0, 60), a: amount, t: type, c: cat, day: S.clamp(Math.round(day) || 1, 1, 31), start, on });
        S.toast({ icon: 'repeat', title: existing ? 'Récurrence modifiée' : 'Récurrence créée', sub: name.trim() + ' · ' + S.money(amount) + ' le ' + day + ' de chaque mois' });
        p.onClose();
      } catch (e) {
        fail(e);
      }
    };
    const remove = async () => {
      if (!(await S.confirm({ title: 'Supprimer cette récurrence ?', text: 'Les opérations déjà créées sont conservées.', confirmLabel: 'Supprimer', danger: true }))) return;
      store.saveRec(existing.id, null);
      S.toast({ icon: 'trash', title: 'Récurrence supprimée' });
      p.onClose();
    };
    return html`
      <${Sheet} ...${base(p)} title=${existing ? 'Modifier la récurrence' : 'Nouvelle récurrence'} footer=${html`<button class="btn btn-primary" onClick=${save}>${existing ? 'Enregistrer' : 'Créer'}</button>`}>
        <${Segmented}
          label="Type"
          value=${type}
          options=${[{ value: 'x', label: 'Dépense' }, { value: 'i', label: 'Revenu' }]}
          onChange=${(t) => {
            setType(t);
            setCat('');
          }}
        />
        <div class="field" style="margin-top:14px">
          <label class="label" for="rec-name">Libellé</label>
          <input class="input" id="rec-name" type="text" maxlength="60" autocomplete="off" placeholder=${type === 'i' ? 'Ex. Salaire' : 'Ex. Loyer'} value=${name} onInput=${(e) => (setName(e.target.value), setErr(''))} />
        </div>
        <div class="field">
          <label class="label" for="rec-amount">Montant</label>
          <${MoneyInput} id="rec-amount" label="Montant" value=${amount} onChange=${(v) => (setAmount(v), setErr(''))} />
        </div>
        <div class="field">
          <span class="label">Catégorie</span>
          <div class="chips wrap">${cats.map((c) => html`<button key=${c.id} class="chip chip-sm" aria-pressed=${c.id === cat ? 'true' : 'false'} onClick=${() => (setCat(c.id), setErr(''))}><span aria-hidden="true">${c.e}</span><span class="t">${c.n}</span></button>`)}</div>
        </div>
        <div class="field">
          <label class="label" for="rec-day">Jour du mois</label>
          <div style="display:flex;gap:8px;align-items:center">
            <button class="icon-btn soft" aria-label="Jour précédent" onClick=${() => setDay(Math.max(1, day - 1))}><${Icon} name="minus" /></button>
            <input class="input num center" id="rec-day" style="width:80px" type="text" inputmode="numeric" value=${day} onInput=${(e) => setDay(S.clamp(parseInt(e.target.value.replace(/\D/g, ''), 10) || 1, 1, 31))} />
            <button class="icon-btn soft" aria-label="Jour suivant" onClick=${() => setDay(Math.min(31, day + 1))}><${Icon} name="plus" /></button>
          </div>
          <p class="hint">${day > 28 ? 'Les mois plus courts, l’opération tombe le dernier jour du mois. ' : ''}L’opération est ajoutée automatiquement chaque mois, à l’ouverture de l’app.</p>
        </div>
        <div class="field">
          <span class="label">À partir du</span>
          <button class="date-btn" onClick=${() => S.pickDate({ value: start, quick: false, max: S.addDays(S.today(), 366), onPick: setStart, title: 'Première échéance à partir du' })}><${Icon} name="calendar" size=${17} />${S.fmtDate(start)}</button>
          ${start < S.monthStart(S.ymOf(S.today())) && html`<p class="hint">Les échéances passées depuis cette date seront ajoutées d’un coup.</p>`}
        </div>
        <div class="field" style="display:flex;align-items:center;justify-content:space-between;gap:12px">
          <span style="font-weight:600">Active</span>
          <${Switch} checked=${on} onChange=${setOn} label="Récurrence active" />
        </div>
        ${err && html`<p class="hint err" role="alert">${err}</p>`}
        ${existing && html`<button class="btn btn-danger btn-sm btn-full" style="margin-top:18px" onClick=${remove}>Supprimer la récurrence</button>`}
      <//>
    `;
  }

  /* ---------- Objectif d'épargne ---------- */
  function GoalSheet(p) {
    const app = S.useApp();
    const data = app.data;
    const store = app.store;
    const existing = data && p.id ? data.goals[p.id] : null;
    const [name, setName] = useState(existing ? existing.n : '');
    const [emoji, setEmoji] = useState(existing ? existing.e : '🎯');
    const [target, setTarget] = useState(existing ? existing.target : 0);
    const [saved, setSaved] = useState(existing ? existing.saved : 0);
    const [add, setAdd] = useState(0);
    const [due, setDue] = useState(existing ? existing.due : '');
    const [err, setErr] = useState('');
    if (!data) return null;
    const save = () => {
      if (!name.trim()) return setErr('Donne un nom à l’objectif.');
      if (!(target > 0)) return setErr('Indique le montant visé.');
      try {
        store.saveGoal(existing ? existing.id : null, { n: name.trim().slice(0, 40), e: emoji, target, saved: saved + add, due: due || '', c: existing ? existing.c || Date.now() : Date.now() });
        const done = saved + add >= target;
        S.haptic(done ? 'ok' : 'tap');
        S.toast({ icon: done ? 'okcircle' : 'flag', kind: done ? 'good' : '', title: done ? 'Objectif atteint' : existing ? 'Objectif mis à jour' : 'Objectif créé', sub: emoji + ' ' + name.trim() });
        p.onClose();
      } catch (e) {
        fail(e);
      }
    };
    const remove = async () => {
      if (!(await S.confirm({ title: 'Supprimer cet objectif ?', confirmLabel: 'Supprimer', danger: true }))) return;
      store.saveGoal(existing.id, null);
      p.onClose();
    };
    return html`
      <${Sheet} ...${base(p)} title=${existing ? 'Objectif' : 'Nouvel objectif'} footer=${html`<button class="btn btn-primary" onClick=${save}>${existing ? 'Enregistrer' : 'Créer l’objectif'}</button>`}>
        <div class="field">
          <label class="label" for="goal-name">Nom</label>
          <input class="input" id="goal-name" type="text" maxlength="40" autocomplete="off" placeholder="Ex. Voyage, permis, fonds de secours" value=${name} onInput=${(e) => (setName(e.target.value), setErr(''))} />
        </div>
        <div class="field">
          <span class="label">Icône</span>
          <div class="chips">${['🎯', '✈️', '🏖️', '🚗', '🏠', '💻', '🎓', '💍', '🛟', '🎁', '🚲', '📈'].map((e) => html`<button key=${e} class="emoji-btn" style="flex:none;width:44px" aria-pressed=${e === emoji ? 'true' : 'false'} aria-label=${'Icône ' + e} onClick=${() => setEmoji(e)}>${e}</button>`)}</div>
        </div>
        <div class="field">
          <label class="label" for="goal-target">Montant visé</label>
          <${MoneyInput} id="goal-target" label="Montant visé" value=${target} onChange=${(v) => (setTarget(v), setErr(''))} />
        </div>
        <div class="field">
          <label class="label" for="goal-saved">Déjà mis de côté</label>
          <${MoneyInput} id="goal-saved" label="Déjà mis de côté" value=${saved} onChange=${setSaved} />
        </div>
        ${existing &&
        html`<div class="field">
          <label class="label" for="goal-add">Ajouter un versement</label>
          <${MoneyInput} id="goal-add" label="Versement" value=${add} onChange=${setAdd} />
        </div>`}
        <div class="field">
          <span class="label">Échéance (facultatif)</span>
          <div style="display:flex;gap:8px">
            <button class="date-btn" onClick=${() => S.pickDate({ value: due || S.today(), quick: false, min: S.today(), onPick: setDue, title: 'Échéance' })}><${Icon} name="calendar" size=${17} />${due ? S.fmtDate(due) : 'Choisir'}</button>
            ${due && html`<button class="btn btn-ghost btn-sm" style="height:44px" onClick=${() => setDue('')}>Retirer</button>`}
          </div>
        </div>
        ${err && html`<p class="hint err" role="alert">${err}</p>`}
        ${existing && html`<button class="btn btn-danger btn-sm btn-full" style="margin-top:18px" onClick=${remove}>Supprimer l’objectif</button>`}
      <//>
    `;
  }

  /* ---------- Import d'un relevé bancaire (CSV) ---------- */
  function decodeFile(buf) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (e) {
      return new TextDecoder('windows-1252').decode(buf); // exports bancaires anciens
    }
  }
  function ImportSheet(p) {
    const app = S.useApp();
    const data = app.data;
    const store = app.store;
    const [text, setText] = useState('');
    const [parsed, setParsed] = useState(null);
    const [positive, setPositive] = useState('auto');
    const [rows, setRows] = useState([]);
    const [err, setErr] = useState('');
    const [limit, setLimit] = useState(60);
    const fileRef = useRef(null);
    if (!data) return null;

    const analyse = (content, positiveIs) => {
      setErr('');
      const csv = S.parseCsv(content);
      const map = S.detectCsvMapping(csv.rows);
      if (!map.ok) {
        setParsed(null);
        return setErr('Je ne trouve pas de colonnes « date » et « montant » dans ce fichier. Vérifie qu’il s’agit bien d’un export CSV de ta banque.');
      }
      const res = S.csvRowsToTxs(csv.rows, map, positiveIs);
      if (!res.txs.length) {
        setParsed(null);
        return setErr('Aucune opération lisible dans ce fichier.');
      }
      S.assignImportIds(res.txs);
      S.findDuplicates(res.txs, data.index);
      for (const tx of res.txs) {
        const g = S.guessCategory(tx.n, tx.t, data.rules, data.cats);
        tx.c = g.id;
        tx.on = !tx.dup && tx.d <= S.today();
        tx.manual = false;
      }
      res.txs.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
      setParsed({ skipped: res.skipped, hasNeg: res.hasNeg, content });
      setRows(res.txs);
      setLimit(60);
    };
    const onFile = (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) return setErr('Fichier trop volumineux (5 Mo au maximum).');
      const reader = new FileReader();
      reader.onload = () => {
        const content = decodeFile(reader.result);
        setText(content);
        analyse(content, positive);
      };
      reader.onerror = () => setErr('Lecture du fichier impossible.');
      reader.readAsArrayBuffer(file);
      e.target.value = '';
    };
    const selected = rows.filter((r) => r.on);
    const patch = (i, change) => setRows(rows.map((r, j) => (j === i ? Object.assign({}, r, change) : r)));
    const doImport = () => {
      try {
        store.importTxs(selected.map((r) => ({ id: r.id, a: r.a, t: r.t, c: r.c, d: r.d, n: r.n, src: 'import' })));
        const learned = {};
        for (const r of selected) if (r.manual && r.c && r.n) learned[S.ruleKey(r.n)] = r.c;
        for (const k in learned) if (k) store.saveRule(k, learned[k]);
        S.haptic('ok');
        S.toast({ icon: 'check', kind: 'good', title: S.count(selected.length, 'opération importée', 'opérations importées') });
        p.onClose();
      } catch (e) {
        fail(e);
      }
    };

    const footer = parsed
      ? html`<button class="btn btn-secondary fit" onClick=${() => (setParsed(null), setRows([]))}>Retour</button><button class="btn btn-primary" disabled=${!selected.length} onClick=${doImport}>Importer ${selected.length || ''}</button>`
      : html`<button class="btn btn-primary" disabled=${!text.trim()} onClick=${() => analyse(text, positive)}>Analyser</button>`;

    return html`
      <${Sheet} ...${base(p)} full=${!!parsed} title="Importer un relevé" footer=${footer}>
        ${!parsed
          ? html`
              <p class="hint" style="margin:0 0 14px">Depuis le site ou l’app de ta banque, exporte tes opérations au format <b>CSV</b>, puis choisis le fichier ici. Les colonnes sont reconnues automatiquement.</p>
              <input ref=${fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange=${onFile} />
              <button class="btn btn-secondary btn-full" onClick=${() => fileRef.current && fileRef.current.click()}><${Icon} name="file" size=${18} />Choisir un fichier CSV</button>
              <div class="field" style="margin-top:16px">
                <label class="label" for="csv-text">Ou colle son contenu</label>
                <textarea class="input" id="csv-text" spellcheck="false" placeholder="Date;Libellé;Montant" value=${text} onInput=${(e) => (setText(e.target.value), setErr(''))}></textarea>
              </div>
              ${err && html`<p class="hint err" role="alert">${err}</p>`}
            `
          : html`
              <p class="hint" style="margin:0 0 12px">
                ${S.count(rows.length, 'opération lue', 'opérations lues')}${parsed.skipped ? ', ' + S.count(parsed.skipped, 'ligne ignorée', 'lignes ignorées') : ''}. ${rows.some((r) => r.dup) ? 'Celles qui ressemblent à une opération déjà présente sont décochées.' : ''} Touche une catégorie pour la changer : le
                choix est retenu pour les prochains imports.
              </p>
              ${!parsed.hasNeg &&
              html`<div style="margin-bottom:12px">
                <${Segmented}
                  label="Sens des montants"
                  value=${positive === 'i' ? 'i' : 'x'}
                  options=${[{ value: 'x', label: 'Ce sont des dépenses' }, { value: 'i', label: 'Ce sont des revenus' }]}
                  onChange=${(v) => {
                    setPositive(v);
                    analyse(parsed.content, v);
                  }}
                />
              </div>`}
              <div>
                ${rows.slice(0, limit).map((r, i) => {
                  const c = S.catOf(data.cats, r.c);
                  return html`
                    <div class="import-row" key=${r.id}>
                      <button class="check" role="checkbox" aria-checked=${r.on ? 'true' : 'false'} aria-label=${'Importer ' + (r.n || 'cette opération')} onClick=${() => patch(i, { on: !r.on })}><${Icon} name="check" size=${16} stroke=${3} /></button>
                      <div style="flex:1;min-width:0">
                        <div class="row-title">${r.n || 'Sans libellé'}</div>
                        <div class="row-sub">${S.fmtDate(r.d)}${r.dup ? ' · déjà présente ?' : ''}${r.d > S.today() ? ' · date future' : ''}</div>
                      </div>
                      <div style="text-align:right;flex:none">
                        <div class=${'row-end' + (r.t === 'i' ? ' good' : '')}>${r.t === 'i' ? S.money(r.a, { sign: true }) : S.money(-r.a)}</div>
                        <button class="link" style="font-size:12.5px" onClick=${() => S.openSheet(CatPickSheet, { type: r.t, value: r.c, onPick: (id) => patch(i, { c: id, manual: true }) })}>${c.e} ${c.n}</button>
                      </div>
                    </div>
                  `;
                })}
              </div>
              ${rows.length > limit && html`<button class="btn btn-secondary btn-sm btn-full" style="margin-top:12px" onClick=${() => setLimit(limit + 200)}>Afficher la suite (${rows.length - limit})</button>`}
            `}
      <//>
    `;
  }

  /* ---------- Création de l'espace (premier lancement) ---------- */
  const CREATE_ERR = {
    quota_exceeded: 'L’espace de stockage est plein.',
    not_granted: 'L’enregistrement n’est pas accordé dans cette vue.',
    revoked: 'L’accès à l’enregistrement a été retiré.',
    unavailable: 'Ton espace n’est pas joignable. Réessaie dans un instant.',
  };
  function OnboardingSheet(p) {
    const [step, setStep] = useState(0);
    const [cur, setCur] = useState('EUR');
    const [income, setIncome] = useState(0);
    const [budget, setBudget] = useState(0);
    const [cats, setCats] = useState(() => S.STARTER_CATS.map((c) => Object.assign({ on: true, lim: 0, edited: false }, c)));
    const symbol = useMemo(() => {
      try {
        const part = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: cur }).formatToParts(0).find((x) => x.type === 'currency');
        return part ? part.value : cur;
      } catch (e) {
        return cur;
      }
    }, [cur]);
    // Stop loss proposés à partir des revenus (parts indicatives), tant que l'utilisateur ne les a pas modifiés.
    const suggest = (inc) => setCats((list) => list.map((c) => (c.edited ? c : Object.assign({}, c, { lim: inc > 0 && c.share ? S.niceRound(inc * c.share) : 0 }))));
    const [busy, setBusy] = useState(false);
    // On n'annonce « Espace créé » qu'une fois l'enregistrement accepté.
    const finish = async () => {
      if (busy) return;
      const kept = cats.filter((c) => c.on);
      setBusy(true);
      const res = await S.session.create(S.starterConfig({ cur, income, budget, cats: kept }));
      setBusy(false);
      if (!res.ok) {
        S.haptic('warn');
        if (res.code === 'read_only') {
          // Accès en simple consultation : inutile de laisser la personne réessayer ici.
          p.onClose();
          S.openSheet(S.OwnCopySheet, { refused: true });
        } else S.toast({ icon: 'alert', kind: 'crit', title: 'Espace non créé', sub: CREATE_ERR[res.code] || 'Vérifie ta connexion, puis réessaie.' });
        return;
      }
      S.haptic('ok');
      const withStop = kept.filter((c) => c.lim > 0).length;
      if (res.pending) S.toast({ icon: 'clock', kind: 'warn', title: 'Espace en attente d’envoi', sub: 'Il sera enregistré dès que la connexion revient.' });
      else S.toast({ icon: 'check', kind: 'good', title: 'Espace créé', sub: S.count(kept.length, 'catégorie', 'catégories') + (withStop ? ' · ' + S.count(withStop, 'stop loss', 'stop loss') : '') });
      p.onClose();
      S.go('accueil');
    };
    const steps = 3;
    const next = () => {
      if (step === 1) suggest(income);
      setStep(step + 1);
    };
    const footer = html`
      ${step > 0 && html`<button class="btn btn-secondary fit" disabled=${busy} onClick=${() => setStep(step - 1)}>Retour</button>`}
      ${step < steps - 1 ? html`<button class="btn btn-primary" onClick=${next}>Continuer</button>` : html`<button class="btn btn-primary" disabled=${busy} aria-busy=${busy ? 'true' : null} onClick=${finish}>${busy ? 'Création…' : 'Créer mon espace'}</button>`}
    `;
    return html`
      <${Sheet} ...${base(p)} locked=${busy} title=${['Ta devise', 'Ton cadre du mois', 'Tes catégories'][step]} footer=${footer}>
        <div class="steps" aria-hidden="true">${[0, 1, 2].map((i) => html`<i key=${i} class=${i === step ? 'on' : ''}></i>`)}</div>
        ${step === 0 &&
        html`
          <p class="hint" style="margin:0 0 12px">${S.session.getState().storage === 'cloud' ? 'Tes données sont enregistrées dans ton espace privé et te suivent sur tous tes appareils.' : 'Tes données sont enregistrées sur cet appareil, dans ce navigateur.'} Tout se modifie ensuite dans Réglages.</p>
          <div class="card list" style="box-shadow:0 0 0 1px var(--ring)" role="radiogroup" aria-label="Devise">
            ${S.CURRENCIES.map(
              (c) => html`<button key=${c.code} class="row" style="min-height:50px" role="radio" aria-checked=${c.code === cur ? 'true' : 'false'} onClick=${() => setCur(c.code)}>
                <span class="row-main"><span class="row-title">${c.label}</span></span>
                <span class="muted small">${c.code}</span>
                <span class="check" aria-checked=${c.code === cur ? 'true' : 'false'} style="border-radius:50%"><${Icon} name="check" size=${15} stroke=${3} /></span>
              </button>`
            )}
          </div>
        `}
        ${step === 1 &&
        html`
          <p class="hint" style="margin:0 0 14px">Deux repères facultatifs. Ils servent à calculer ce qu’il te reste à dépenser, jour par jour.</p>
          <div class="field">
            <label class="label" for="ob-income">Revenus par mois</label>
            <${MoneyInput} id="ob-income" label="Revenus par mois" value=${income} onChange=${setIncome} symbol=${symbol} />
          </div>
          <div class="field">
            <label class="label" for="ob-budget">Plafond de dépenses par mois</label>
            <${MoneyInput} id="ob-budget" label="Plafond de dépenses par mois" value=${budget} onChange=${setBudget} symbol=${symbol} placeholder="Aucun" />
            <p class="hint">
              Ton stop loss global : au-delà, l’app te prévient et te demande confirmation.
              ${income > 0 && html` <button class="link" style="font-size:13px;color:var(--ink);text-decoration:underline" onClick=${() => setBudget(S.niceRound(income * 0.8))}>Mettre 80 % de mes revenus</button>`}
            </p>
          </div>
        `}
        ${step === 2 &&
        html`
          <p class="hint" style="margin:0 0 6px">Garde celles qui te parlent et fixe un stop loss mensuel où tu veux${income > 0 ? ' (proposés d’après tes revenus)' : ''}. Tu pourras en créer d’autres à tout moment.</p>
          <div>
            ${cats.map(
              (c, i) => html`
                <div class="import-row" key=${c.k}>
                  <button class="check" role="checkbox" aria-checked=${c.on ? 'true' : 'false'} aria-label=${'Garder ' + c.n} onClick=${() => setCats(cats.map((x, j) => (j === i ? Object.assign({}, x, { on: !x.on }) : x)))}><${Icon} name="check" size=${16} stroke=${3} /></button>
                  <span class="emo emo-sm" aria-hidden="true">${c.e}</span>
                  <div style="flex:1;min-width:0;opacity:${c.on ? 1 : 0.45}"><div class="row-title">${c.n}</div></div>
                  <div style="width:128px;flex:none;opacity:${c.on ? 1 : 0.45}">
                    <${MoneyInput} label=${'Stop loss ' + c.n} value=${c.lim} symbol=${symbol} placeholder="Aucun" onChange=${(v) => setCats((list) => list.map((x, j) => (j === i ? Object.assign({}, x, { lim: v, edited: true }) : x)))} />
                  </div>
                </div>
              `
            )}
          </div>
        `}
      <//>
    `;
  }

  Object.assign(S, { TxSheet, CatSheet, CatPickSheet, CatDetailSheet, RecSheet, GoalSheet, ImportSheet, OnboardingSheet });
})(window.Seuil);
