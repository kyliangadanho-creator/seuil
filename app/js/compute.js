/* Seuil — compute.js
 * Tous les calculs : stop loss, projections, bilans, constats. Fonctions pures,
 * sans DOM ni stockage : elles reçoivent un index d'opérations et renvoient des chiffres.
 *
 * Vocabulaire :
 *   opération  { id, a: centimes > 0, t: 'x' dépense | 'i' revenu, c: id catégorie, d: 'AAAA-MM-JJ', n: libellé }
 *   catégorie  { id, n, e: emoji, t: 'x' | 'i', g: 'need' | 'want' | 'save', lim: stop loss en centimes, per: 'w' | 'm' | 'y' }
 *   « consommé » = dépenses hors catégories d'épargne ; « mis de côté » = dépenses des catégories d'épargne.
 */
(function (S) {
  'use strict';

  const NO_CAT = { id: '', n: 'Sans catégorie', e: '❔', t: 'x', g: 'want', lim: 0, per: 'm', missing: true };
  S.catOf = (cats, id) => (id && cats[id]) || NO_CAT;
  const groupOf = (tx, cats) => {
    const c = cats[tx.c];
    return c && (c.g === 'need' || c.g === 'save') ? c.g : 'want';
  };
  const notSaving = (cat) => cat.g !== 'save';
  S.GROUPS = {
    need: { label: 'Besoins', hint: 'L’essentiel : logement, courses, transport', target: 0.5 },
    want: { label: 'Envies', hint: 'Le plaisir : sorties, shopping, loisirs', target: 0.3 },
    save: { label: 'Épargne', hint: 'Ce que tu mets de côté', target: 0.2 },
  };

  /* ---------- Index ---------- */
  S.buildIndex = function (txs) {
    const byMonth = {};
    let first = null;
    for (let i = 0; i < txs.length; i++) {
      const tx = txs[i];
      const ym = tx.d.slice(0, 7);
      (byMonth[ym] || (byMonth[ym] = [])).push(tx);
      if (first === null || tx.d < first) first = tx.d;
    }
    return { all: txs, byMonth, months: Object.keys(byMonth).sort(), first };
  };

  S.eachInRange = function (index, start, end, fn) {
    const a = start.slice(0, 7);
    const b = end.slice(0, 7);
    const months = index.months;
    for (let i = 0; i < months.length; i++) {
      const m = months[i];
      if (m < a) continue;
      if (m > b) break;
      const list = index.byMonth[m];
      const whole = S.monthStart(m) >= start && S.monthEnd(m) <= end;
      for (let j = 0; j < list.length; j++) {
        const tx = list[j];
        if (whole || (tx.d >= start && tx.d <= end)) fn(tx);
      }
    }
  };

  S.dailyTotals = function (index, start, end, pred) {
    const n = S.diffDays(start, end) + 1;
    const out = new Array(n).fill(0);
    S.eachInRange(index, start, end, (tx) => {
      if (pred(tx)) out[S.diffDays(start, tx.d)] += tx.a;
    });
    return out;
  };

  /* ---------- Synthèse d'une période ---------- */
  S.summarize = function (index, start, end, cats) {
    const s = { start, end, income: 0, consumed: 0, saved: 0, count: 0, outCount: 0, byCat: {}, incomeByCat: {}, byGroup: { need: 0, want: 0, save: 0 } };
    S.eachInRange(index, start, end, (tx) => {
      s.count++;
      const key = tx.c && cats[tx.c] ? tx.c : '';
      if (tx.t === 'i') {
        s.income += tx.a;
        const e = s.incomeByCat[key] || (s.incomeByCat[key] = { total: 0, count: 0 });
        e.total += tx.a;
        e.count++;
      } else {
        const g = groupOf(tx, cats);
        s.byGroup[g] += tx.a;
        if (g === 'save') s.saved += tx.a;
        else s.consumed += tx.a;
        s.outCount++;
        const e = s.byCat[key] || (s.byCat[key] = { total: 0, count: 0 });
        e.total += tx.a;
        e.count++;
      }
    });
    s.out = s.consumed + s.saved;
    s.net = s.income - s.out;
    // Taux d'épargne : part des revenus qui n'a pas été consommée.
    s.rate = s.income > 0 ? (s.income - s.consumed) / s.income : null;
    return s;
  };

  // Classement des catégories d'une synthèse, de la plus lourde à la plus légère.
  // `keep(cat)` : filtre facultatif (par exemple, écarter les catégories d'épargne).
  S.rank = function (byCat, cats, keep) {
    let total = 0;
    const ids = [];
    for (const id in byCat) {
      if (keep && !keep(S.catOf(cats, id))) continue;
      ids.push(id);
      total += byCat[id].total;
    }
    const out = [];
    for (const id of ids) out.push({ id, cat: S.catOf(cats, id), total: byCat[id].total, count: byCat[id].count, share: total > 0 ? byCat[id].total / total : 0 });
    out.sort((a, b) => b.total - a.total || a.cat.n.localeCompare(b.cat.n, 'fr'));
    return out;
  };

  S.monthSeries = function (index, endYm, n, cats) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const ym = S.addMonths(endYm, -i);
      const s = S.summarize(index, S.monthStart(ym), S.monthEnd(ym), cats);
      out.push({ ym, income: s.income, consumed: s.consumed, saved: s.saved, out: s.out, net: s.net, rate: s.rate, count: s.count });
    }
    return out;
  };

  /* ---------- Projection ----------
   * « Où en serai-je à la fin de la période ? »
   * Avec de l'historique : déjà dépensé + ce qui est habituellement dépensé sur le reste
   * de la période (moyenne des 3 périodes précédentes), ajusté au rythme actuel.
   * Sans historique : prolongation linéaire, seulement après quelques jours.
   */
  function historyPeriods(index, period, today, max) {
    const out = [];
    if (!index.first) return out;
    const firstStart = S.periodRange(period, index.first).start;
    const grace = period === 'w' ? 1 : period === 'y' ? 31 : 7;
    for (let k = 1; k <= max; k++) {
      const r = S.periodRange(period, S.prevPeriodRef(period, today, k));
      if (r.end < index.first) break;
      // Une période entamée trop tard par l'utilisateur ne serait pas comparable.
      if (r.start === firstStart && S.diffDays(r.start, index.first) > grace) break;
      out.push(r);
    }
    return out;
  }
  S.historyPeriods = historyPeriods;

  S.forecast = function (index, pred, period, today, limit, planned) {
    const range = S.periodRange(period, today);
    const n = S.diffDays(range.start, range.end) + 1;
    const di = S.diffDays(range.start, today);
    const daily = S.dailyTotals(index, range.start, range.end, pred);
    let toDate = 0;
    let spent = 0;
    for (let i = 0; i < n; i++) {
      spent += daily[i];
      if (i <= di) toDate += daily[i];
    }
    const res = { range, n, di, daysLeft: n - di, elapsed: (di + 1) / n, daily, spent, toDate, projected: null, method: null, hitDate: null, usual: null, usualToDate: null, periods: 0 };
    const hist = historyPeriods(index, period, today, 3);
    if (hist.length) {
      const avgCum = new Array(n).fill(0);
      let any = false;
      for (const r of hist) {
        const d = S.dailyTotals(index, r.start, r.end, pred);
        let c = 0;
        for (let i = 0; i < n; i++) {
          if (i < d.length) c += d[i];
          avgCum[i] += c / hist.length;
        }
        let extra = 0;
        for (let i = n; i < d.length; i++) extra += d[i]; // période précédente plus longue : le surplus compte au dernier jour
        avgCum[n - 1] += extra / hist.length;
        if (c + extra > 0) any = true;
      }
      res.periods = hist.length;
      res.usual = Math.round(avgCum[n - 1]);
      res.usualToDate = Math.round(avgCum[di]);
      if (any) {
        const raw = avgCum[di] > 0 ? toDate / avgCum[di] : 1;
        const weight = S.clamp((di + 1) / (n * 0.4), 0, 1); // en début de période, le rythme actuel pèse peu
        // Un écart de rythme ne se prolonge qu'en partie : on revient en général vers l'habitude.
        const factor = 1 + (S.clamp(raw, 0.6, 1.6) - 1) * weight * 0.6;
        res.projected = Math.round(spent + (avgCum[n - 1] - avgCum[di]) * factor);
        res.method = 'history';
        if (limit > 0 && spent < limit && res.projected >= limit) {
          let hit = n - 1;
          for (let i = di + 1; i < n; i++) {
            if (spent + (avgCum[i] - avgCum[di]) * factor >= limit) {
              hit = i;
              break;
            }
          }
          res.hitDate = S.addDays(range.start, hit);
        }
      }
    }
    if (res.projected == null) {
      const minDays = period === 'w' ? 2 : period === 'y' ? 30 : 5;
      if (di + 1 >= minDays && toDate > 0) {
        // Sans historique, on prolonge le rythme des dépenses courantes. Une charge programmée
        // (récurrence) ou une grosse dépense isolée (un loyer) ne revient pas tous les jours :
        // elle compte dans le total, pas dans le rythme. Trop peu de dépenses : pas de projection.
        let base = toDate;
        let enough = true;
        if (period !== 'y') {
          const amounts = [];
          S.eachInRange(index, range.start, today, (tx) => {
            if (pred(tx) && !tx.rid) amounts.push(tx.a);
          });
          amounts.sort((a, b) => b - a);
          base = S.sum(amounts);
          let k = 0;
          while (amounts.length - k > 3 && amounts[k] >= base * 0.5) base -= amounts[k++];
          enough = amounts.length - k >= 3;
        }
        if (enough && base > 0) {
          const rate = base / (di + 1);
          const extra = planned > 0 ? planned : 0; // charges programmées encore à venir sur la période
          res.projected = Math.round(spent + rate * (n - 1 - di) + extra);
          res.method = 'linear';
          if (limit > 0 && spent < limit && res.projected >= limit) {
            res.hitDate = S.addDays(range.start, Math.min(n - 1, di + Math.ceil(Math.max(0, limit - spent - extra) / rate)));
            if (res.hitDate <= today) res.hitDate = S.addDays(today, 1) <= range.end ? S.addDays(today, 1) : range.end;
          }
        }
      }
    }
    return res;
  };

  /* ---------- Stop loss ---------- */
  const alertRatio = (settings) => S.clamp((settings && settings.alertPct) || 80, 1, 100) / 100;

  // État d'une catégorie sur sa période en cours.
  S.catStatus = function (cat, index, today, settings) {
    const per = cat.per || 'm';
    const lim = cat.lim > 0 ? cat.lim : 0;
    const f = S.forecast(index, (tx) => tx.t === 'x' && tx.c === cat.id, per, today, lim);
    let count = 0;
    S.eachInRange(index, f.range.start, f.range.end, (tx) => {
      if (tx.t === 'x' && tx.c === cat.id) count++;
    });
    const ratio = lim ? f.spent / lim : null;
    const alertAt = Math.round(lim * alertRatio(settings));
    const state = !lim ? 'none' : f.spent >= lim ? 'stop' : f.spent >= alertAt ? 'warn' : 'ok';
    const left = lim - f.spent;
    return {
      cat,
      per,
      lim,
      range: f.range,
      spent: f.spent,
      count,
      ratio,
      state,
      left,
      over: lim && left < 0 ? -left : 0,
      alertAt,
      elapsed: f.elapsed,
      daysLeft: f.daysLeft,
      perDay: lim && left > 0 ? Math.floor(left / f.daysLeft) : 0,
      projected: f.projected,
      method: f.method,
      usual: f.usual,
      usualToDate: f.usualToDate,
      periods: f.periods,
      willHit: !!f.hitDate,
      hitDate: f.hitDate,
    };
  };

  const STATE_RANK = { stop: 0, warn: 1, ok: 2, none: 3 };
  S.allCatStatuses = function (cats, index, today, settings) {
    const out = [];
    for (const id in cats) {
      const c = cats[id];
      if (c.t !== 'x' || c.arch) continue;
      out.push(S.catStatus(c, index, today, settings));
    }
    out.sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || (b.ratio || 0) - (a.ratio || 0) || b.spent - a.spent || (a.cat.o || 0) - (b.cat.o || 0));
    return out;
  };

  /* Effet d'une dépense sur le stop loss de sa catégorie, avant de l'enregistrer.
   * `excludeId` : l'opération en cours de modification, pour ne pas la compter deux fois. */
  S.checkStop = function (cat, amount, date, index, settings, excludeId) {
    const lim = cat && cat.lim > 0 ? cat.lim : 0;
    if (!lim) return { lim: 0, crosses: false, locked: false, crossesAlert: false };
    const range = S.periodRange(cat.per || 'm', date);
    let before = 0;
    S.eachInRange(index, range.start, range.end, (tx) => {
      if (tx.t === 'x' && tx.c === cat.id && tx.id !== excludeId) before += tx.a;
    });
    const after = before + amount;
    const alertAt = Math.round(lim * alertRatio(settings));
    return {
      lim,
      per: cat.per || 'm',
      range,
      before,
      after,
      left: lim - after,
      overBy: Math.max(0, after - lim),
      crosses: after > lim, // la dépense fait passer au-delà du stop loss
      locked: before >= lim, // le stop loss était déjà atteint
      crossesAlert: after >= alertAt && before < alertAt && after <= lim,
      alertAt,
    };
  };

  // Même contrôle pour le plafond mensuel global (dépenses hors épargne).
  S.checkGlobal = function (amount, date, cat, index, cats, settings, excludeId) {
    const cap = settings.budget > 0 ? settings.budget : 0;
    if (!cap || (cat && cat.g === 'save')) return { lim: 0, crosses: false, locked: false, crossesAlert: false };
    const ym = S.ymOf(date);
    let before = 0;
    S.eachInRange(index, S.monthStart(ym), S.monthEnd(ym), (tx) => {
      if (tx.t === 'x' && tx.id !== excludeId && groupOf(tx, cats) !== 'save') before += tx.a;
    });
    const after = before + amount;
    const alertAt = Math.round(cap * alertRatio(settings));
    return { lim: cap, per: 'm', before, after, left: cap - after, overBy: Math.max(0, after - cap), crosses: after > cap, locked: before >= cap, crossesAlert: after >= alertAt && before < alertAt && after <= cap, alertAt };
  };

  // Stop loss conseillé : moyenne des 3 dernières périodes complètes, arrondie au-dessus.
  S.suggestLimit = function (index, catId, period, today) {
    const hist = historyPeriods(index, period, today, 3);
    if (!hist.length) return null;
    let total = 0;
    for (const r of hist) {
      S.eachInRange(index, r.start, r.end, (tx) => {
        if (tx.t === 'x' && tx.c === catId) total += tx.a;
      });
    }
    const avg = total / hist.length;
    if (avg <= 0) return null;
    return { amount: S.niceCeil(avg), average: Math.round(avg), periods: hist.length };
  };
  S.niceCeil = function (cents) {
    const v = cents / 100;
    const step = v < 50 ? 5 : v < 200 ? 10 : v < 1000 ? 25 : v < 5000 ? 100 : v < 50000 ? 500 : 5000;
    return Math.ceil(v / step) * step * 100;
  };
  S.niceRound = function (cents) {
    const v = cents / 100;
    const step = v < 50 ? 5 : v < 200 ? 10 : v < 1000 ? 25 : v < 5000 ? 100 : v < 50000 ? 500 : 5000;
    return Math.max(step, Math.round(v / step) * step) * 100;
  };

  /* ---------- Opérations récurrentes ---------- */
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  const recDate = (r, ym) => ym + '-' + pad2(Math.min(r.day || 1, S.daysInMonth(ym)));

  // Occurrences échues qui n'existent pas encore. `hasId(ym, id)` doit aussi répondre vrai
  // pour une occurrence supprimée à la main, afin qu'elle ne revienne pas.
  S.dueRecurring = function (rec, hasId, today) {
    const out = [];
    const thisYm = S.ymOf(today);
    const floor = S.addMonths(thisYm, -12);
    for (const id in rec) {
      const r = rec[id];
      if (!r || r.on === false || !(r.a > 0) || !S.isYmd(r.start || '')) continue;
      let ym = S.ymOf(r.start) < floor ? floor : S.ymOf(r.start);
      for (; ym <= thisYm; ym = S.addMonths(ym, 1)) {
        const date = recDate(r, ym);
        if (date < r.start || date > today || (r.end && date > r.end)) continue;
        const txId = 'r_' + id + '_' + ym.replace('-', '');
        if (hasId(ym, txId)) continue;
        out.push({ id: txId, a: r.a, t: r.t === 'i' ? 'i' : 'x', c: r.c || '', d: date, n: r.n || '', src: 'rec', rid: id });
      }
    }
    return out;
  };

  // Ce qui doit encore tomber d'ici la fin du mois.
  S.upcomingRecurring = function (rec, today) {
    const ym = S.ymOf(today);
    const out = [];
    for (const id in rec) {
      const r = rec[id];
      if (!r || r.on === false || !(r.a > 0) || !S.isYmd(r.start || '')) continue;
      const date = recDate(r, ym);
      if (date > today && date >= r.start && (!r.end || date <= r.end)) out.push({ id, r, date });
    }
    out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.r.a - a.r.a));
    return out;
  };

  // Charges qui reviennent chaque mois, repérées dans les opérations (même libellé, même montant).
  S.detectRecurring = function (index, today) {
    const from = S.monthStart(S.addMonths(S.ymOf(today), -4));
    const groups = {};
    S.eachInRange(index, from, today, (tx) => {
      if (tx.t !== 'x') return;
      const key = S.normLabel(tx.n);
      if (!key) return;
      (groups[key] || (groups[key] = [])).push(tx);
    });
    const out = [];
    for (const key in groups) {
      const months = {};
      let multiple = false;
      for (const tx of groups[key]) {
        const ym = S.ymOf(tx.d);
        if (months[ym]) multiple = true;
        months[ym] = tx;
      }
      const yms = Object.keys(months).sort();
      if (multiple || yms.length < 3) continue;
      const amounts = yms.map((m) => months[m].a).sort((a, b) => a - b);
      const med = amounts[Math.floor(amounts.length / 2)];
      if (amounts[0] < med * 0.9 || amounts[amounts.length - 1] > med * 1.1) continue;
      const days = yms.map((m) => +months[m].d.slice(8, 10)).sort((a, b) => a - b);
      if (days[days.length - 1] - days[0] > 6) continue;
      const last = months[yms[yms.length - 1]];
      out.push({ key, label: last.n, amount: med, day: days[Math.floor(days.length / 2)], cat: last.c, months: yms.length, lastDate: last.d, rid: last.rid || null });
    }
    out.sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'fr'));
    return out;
  };

  /* ---------- Vue d'ensemble du mois en cours ---------- */
  S.overview = function (index, cats, rec, settings, today) {
    const ym = S.ymOf(today);
    const start = S.monthStart(ym);
    const end = S.monthEnd(ym);
    const sum = S.summarize(index, start, end, cats);
    const consumedPred = (tx) => tx.t === 'x' && groupOf(tx, cats) !== 'save';
    const cap = settings.budget > 0 ? settings.budget : 0;
    const upcoming = S.upcomingRecurring(rec || {}, today);
    let planned = 0;
    for (const u of upcoming) if (u.r.t !== 'i' && !(cats[u.r.c] && cats[u.r.c].g === 'save')) planned += u.r.a;
    const f = S.forecast(index, consumedPred, 'm', today, cap, planned);
    const declared = settings.income > 0 ? settings.income : 0;
    const incomeBase = Math.max(declared, sum.income);
    const mode = cap ? 'cap' : incomeBase > 0 ? 'income' : 'none';
    const base = mode === 'cap' ? cap : incomeBase;
    const used = mode === 'cap' ? sum.consumed : sum.out;
    const left = mode === 'none' ? null : base - used;

    let upcomingOut = 0;
    let upcomingIn = 0;
    for (const u of upcoming) {
      if (u.r.t === 'i') upcomingIn += u.r.a;
      else if (!(mode === 'cap' && cats[u.r.c] && cats[u.r.c].g === 'save')) upcomingOut += u.r.a;
    }
    const free = left == null ? null : left - upcomingOut;
    const perDay = free != null && free > 0 ? Math.floor(free / f.daysLeft) : 0;

    // Courbes cumulées : ce mois (jusqu'à aujourd'hui) et le mois précédent (complet).
    const cum = [];
    let c = 0;
    for (let i = 0; i <= f.di; i++) {
      c += f.daily[i];
      cum.push(c);
    }
    const prevYm = S.addMonths(ym, -1);
    const prevDaily = S.dailyTotals(index, S.monthStart(prevYm), S.monthEnd(prevYm), consumedPred);
    const prevCum = [];
    c = 0;
    for (let i = 0; i < prevDaily.length; i++) {
      c += prevDaily[i];
      prevCum.push(c);
    }
    const hasPrev = c > 0;
    const alertAt = Math.round(cap * alertRatio(settings));
    const state = !cap ? 'none' : sum.consumed >= cap ? 'stop' : sum.consumed >= alertAt ? 'warn' : 'ok';
    return {
      ym,
      sum,
      mode,
      cap,
      base,
      used,
      left,
      free,
      perDay,
      state,
      alertAt,
      ratio: base > 0 ? used / base : null,
      daysLeft: f.daysLeft,
      days: f.n,
      dayIndex: f.di,
      elapsed: f.elapsed,
      projected: f.projected,
      method: f.method,
      hitDate: f.hitDate,
      usual: f.usual,
      usualToDate: f.usualToDate,
      cum,
      prevYm,
      prevCum: hasPrev ? prevCum : null,
      prevSameDay: hasPrev ? prevCum[Math.min(f.di, prevCum.length - 1)] : null,
      upcoming,
      upcomingOut,
      upcomingIn,
      incomeBase,
    };
  };

  /* ---------- Règle 50 / 30 / 20 ---------- */
  S.split503020 = function (sum) {
    const need = sum.byGroup.need;
    const want = sum.byGroup.want;
    const hasIncome = sum.income > 0;
    // Avec des revenus, l'épargne est ce qu'il en reste une fois les dépenses payées
    // (versé ou non sur une catégorie d'épargne) : le même chiffre que le solde.
    // Sans revenus saisis, seuls les versements comptent.
    const left = hasIncome ? sum.income - sum.consumed : 0;
    const save = hasIncome ? Math.max(0, left) : sum.byGroup.save;
    const base = need + want + save;
    if (base <= 0) return null;
    return {
      base,
      hasIncome,
      left,
      moved: sum.byGroup.save,
      overspent: hasIncome && left < 0 ? -left : 0,
      parts: [
        { key: 'need', label: S.GROUPS.need.label, value: need, share: need / base, target: 0.5 },
        { key: 'want', label: S.GROUPS.want.label, value: want, share: want / base, target: 0.3 },
        { key: 'save', label: S.GROUPS.save.label, value: save, share: save / base, target: 0.2 },
      ],
    };
  };

  /* ---------- Constats (accueil) ---------- */
  S.insights = function (index, cats, rec, settings, today, ov) {
    const out = [];
    ov = ov || S.overview(index, cats, rec, settings, today);
    const ym = ov.ym;
    const monthName = S.fmtMonth(ym, false).toLowerCase();

    // 1. Trajectoire du mois face au plafond
    if (ov.cap && ov.projected != null && ov.state !== 'stop' && ov.dayIndex >= 4) {
      const diff = ov.projected - ov.cap;
      if (diff > ov.cap * 0.03) {
        out.push({ id: 'cap-over', kind: 'warn', weight: 100, title: 'Plafond en danger', text: 'À ce rythme, tu finirais ' + monthName + ' à ' + S.money(ov.projected, { cents: 'never' }) + ', soit ' + S.money(diff, { cents: 'never' }) + ' au-dessus de ton plafond.' });
      } else if (diff < -ov.cap * 0.05) {
        out.push({ id: 'cap-under', kind: 'good', weight: 40, title: 'Tu es dans les clous', text: 'À ce rythme, tu finirais ' + monthName + ' à ' + S.money(ov.projected, { cents: 'never' }) + ', soit ' + S.money(-diff, { cents: 'never' }) + ' sous ton plafond.' });
      }
    }

    // 2. Catégories : stop loss bientôt atteint, écarts à l'habitude
    const movers = [];
    for (const id in cats) {
      const cat = cats[id];
      if (cat.t !== 'x' || cat.arch) continue;
      const st = S.catStatus(cat, index, today, settings);
      if (st.willHit && st.state !== 'stop' && st.hitDate > today) {
        out.push({
          id: 'hit-' + id,
          kind: 'warn',
          weight: 90 - S.diffDays(today, st.hitDate),
          cat: id,
          title: cat.n + ' : stop loss en vue',
          text: 'À ce rythme, ton stop loss de ' + S.money(st.lim, { cents: 'auto' }) + ' serait atteint ' + (st.hitDate === st.range.end ? 'en toute fin de période.' : 'vers le ' + S.fmtDateEnd(st.hitDate)),
        });
      }
      if (st.per === 'm' && st.usualToDate != null && st.periods >= 2) {
        const diff = st.spent - st.usualToDate;
        if (st.usualToDate >= 2000 && Math.abs(diff) >= 1500 && st.elapsed >= 0.25) {
          const r = st.spent / st.usualToDate;
          if (r >= 1.3 || r <= 0.7) movers.push({ cat, st, diff, r });
        }
      }
    }
    movers.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    for (const m of movers.slice(0, 2)) {
      const up = m.diff > 0;
      out.push({
        id: 'mover-' + m.cat.id,
        kind: up ? 'warn' : 'good',
        weight: up ? 70 : 35,
        cat: m.cat.id,
        title: m.cat.n + (up ? ' : plus que d’habitude' : ' : moins que d’habitude'),
        text: S.money(m.st.spent, { cents: 'never' }) + ' depuis le début du mois, contre ' + S.money(m.st.usualToDate, { cents: 'never' }) + ' d’habitude à cette date (' + S.signedPct(m.r - 1) + ').',
      });
    }

    // 3. Charges récurrentes repérées
    const subs = S.detectRecurring(index, today);
    if (subs.length >= 2) {
      const monthly = S.sum(subs, (s) => s.amount);
      out.push({ id: 'subs', kind: 'info', weight: 30, title: S.count(subs.length, 'charge fixe repérée', 'charges fixes repérées'), text: S.money(monthly, { cents: 'never' }) + ' par mois, soit ' + S.money(monthly * 12, { cents: 'never' }) + ' par an. Le détail est dans le bilan.' });
    }

    // 4. Petites dépenses
    const start = S.monthStart(ym);
    let smallN = 0;
    let smallSum = 0;
    const small = S.currency().digits === 0 ? 500000 : 1000;
    S.eachInRange(index, start, today, (tx) => {
      if (tx.t === 'x' && tx.a < small) {
        smallN++;
        smallSum += tx.a;
      }
    });
    if (smallN >= 8 && ov.sum.consumed > 0 && smallSum / ov.sum.consumed >= 0.05) {
      out.push({ id: 'small', kind: 'info', weight: 25, title: 'Les petites dépenses comptent', text: smallN + ' dépenses de moins de ' + S.money(small, { cents: 'never' }) + ' depuis le début du mois : ' + S.money(smallSum, { cents: 'never' }) + ' au total.' });
    }

    // 5. Jour de la semaine le plus dépensier (8 dernières semaines complètes)
    const wEnd = S.addDays(S.weekStart(today), -1);
    const wStart = S.addDays(wEnd, -55);
    if (index.first && index.first <= wStart) {
      const byDow = [0, 0, 0, 0, 0, 0, 0];
      S.eachInRange(index, wStart, wEnd, (tx) => {
        if (tx.t === 'x' && groupOf(tx, cats) !== 'save' && !tx.rid) byDow[S.dayOfWeek(tx.d)] += tx.a;
      });
      const total = S.sum(byDow);
      let max = 0;
      for (let i = 1; i < 7; i++) if (byDow[i] > byDow[max]) max = i;
      const others = (total - byDow[max]) / 6;
      if (total > 0 && byDow[max] >= others * 1.6 && others > 0) {
        out.push({ id: 'dow', kind: 'info', weight: 20, title: 'Le ' + S.WEEKDAYS[max] + ', ça file', text: 'Sur 8 semaines, tu dépenses ' + S.money(byDow[max] / 8, { cents: 'never' }) + ' en moyenne le ' + S.WEEKDAYS[max] + ', contre ' + S.money(others / 8, { cents: 'never' }) + ' les autres jours.' });
      }
    }

    // 6. Jours sans dépense
    if (ov.dayIndex >= 6) {
      let zero = 0;
      const daily = S.dailyTotals(index, start, today, (tx) => tx.t === 'x' && !tx.rid && groupOf(tx, cats) !== 'save');
      for (const v of daily) if (v === 0) zero++;
      if (zero >= 3 && ov.sum.outCount > 0) out.push({ id: 'zero', kind: 'good', weight: 15, title: S.count(zero, 'jour sans dépense', 'jours sans dépense'), text: 'Depuis le début du mois, tu n’as rien dépensé ' + S.count(zero, 'jour', 'jours') + ' sur ' + (ov.dayIndex + 1) + '.' });
    }

    out.sort((a, b) => b.weight - a.weight);
    return out;
  };

  /* ---------- Bilan d'une période ---------- */
  // Stop loss mensuel équivalent, pour comparer sur un mois.
  S.monthlyLimit = function (cat, ym) {
    if (!(cat.lim > 0)) return 0;
    if (cat.per === 'w') return Math.round((cat.lim * S.daysInMonth(ym)) / 7);
    if (cat.per === 'y') return Math.round(cat.lim / 12);
    return cat.lim;
  };

  S.bilanMonth = function (index, cats, settings, ym, today) {
    const start = S.monthStart(ym);
    const end = S.monthEnd(ym);
    const sum = S.summarize(index, start, end, cats);
    const prevYm = S.addMonths(ym, -1);
    const prev = S.summarize(index, S.monthStart(prevYm), S.monthEnd(prevYm), cats);
    const current = ym === S.ymOf(today);
    const future = ym > S.ymOf(today);
    const ranking = S.rank(sum.byCat, cats, notSaving);
    const incomes = S.rank(sum.incomeByCat, cats);
    // Évolution par catégorie face au mois précédent
    const moves = [];
    const seen = {};
    for (const r of ranking) {
      seen[r.id] = 1;
      const before = prev.byCat[r.id] ? prev.byCat[r.id].total : 0;
      r.prev = before;
      r.delta = r.total - before;
      moves.push({ id: r.id, cat: r.cat, delta: r.delta, total: r.total, prev: before });
    }
    for (const id in prev.byCat) if (!seen[id] && notSaving(S.catOf(cats, id))) moves.push({ id, cat: S.catOf(cats, id), delta: -prev.byCat[id].total, total: 0, prev: prev.byCat[id].total });
    moves.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    // Stop loss tenus ou dépassés sur le mois
    const limits = [];
    for (const id in cats) {
      const c = cats[id];
      if (c.t !== 'x' || !(c.lim > 0)) continue;
      const lim = S.monthlyLimit(c, ym);
      const spent = sum.byCat[id] ? sum.byCat[id].total : 0;
      if (c.arch && !spent) continue;
      limits.push({ cat: c, lim, spent, over: Math.max(0, spent - lim), ok: spent <= lim, approx: c.per !== 'm' });
    }
    limits.sort((a, b) => b.over - a.over || b.spent / b.lim - a.spent / a.lim);
    // Plus grosses dépenses
    const biggest = [];
    S.eachInRange(index, start, end, (tx) => {
      if (tx.t === 'x') biggest.push(tx);
    });
    biggest.sort((a, b) => b.a - a.a || (a.d < b.d ? 1 : -1));
    const daily = S.dailyTotals(index, start, end, (tx) => tx.t === 'x' && groupOf(tx, cats) !== 'save');
    const counts = new Array(daily.length).fill(0);
    S.eachInRange(index, start, end, (tx) => {
      if (tx.t === 'x' && groupOf(tx, cats) !== 'save') counts[+tx.d.slice(8, 10) - 1]++;
    });
    // Moyenne par jour de la semaine (jours réellement écoulés)
    const lastDay = current ? today : end;
    const dowSum = [0, 0, 0, 0, 0, 0, 0];
    const dowN = [0, 0, 0, 0, 0, 0, 0];
    if (!future) {
      for (let d = start; d <= lastDay; d = S.addDays(d, 1)) dowN[S.dayOfWeek(d)]++;
      S.eachInRange(index, start, lastDay, (tx) => {
        if (tx.t === 'x' && groupOf(tx, cats) !== 'save' && !tx.rid) dowSum[S.dayOfWeek(tx.d)] += tx.a;
      });
    }
    const dow = dowSum.map((v, i) => (dowN[i] ? Math.round(v / dowN[i]) : 0));
    return {
      kind: 'm',
      ym,
      start,
      end,
      current,
      future,
      sum,
      prev,
      prevYm,
      hasPrev: prev.count > 0,
      ranking,
      incomes,
      moves,
      limits,
      biggest: biggest.slice(0, 5),
      daily,
      counts,
      dow,
      split: S.split503020(sum),
      capOk: settings.budget > 0 ? sum.consumed <= settings.budget : null,
    };
  };

  S.bilanYear = function (index, cats, settings, year, today) {
    const start = year + '-01-01';
    const end = year + '-12-31';
    const sum = S.summarize(index, start, end, cats);
    const prev = S.summarize(index, year - 1 + '-01-01', year - 1 + '-12-31', cats);
    const months = S.monthSeries(index, year + '-12', 12, cats);
    const thisYm = S.ymOf(today);
    const elapsed = months.filter((m) => m.ym <= thisYm && m.count > 0);
    const ranking = S.rank(sum.byCat, cats, notSaving);
    for (const r of ranking) {
      r.prev = prev.byCat[r.id] ? prev.byCat[r.id].total : 0;
      r.delta = r.total - r.prev;
      r.perMonth = elapsed.length ? Math.round(r.total / elapsed.length) : 0;
    }
    const biggest = [];
    S.eachInRange(index, start, end, (tx) => {
      if (tx.t === 'x') biggest.push(tx);
    });
    biggest.sort((a, b) => b.a - a.a || (a.d < b.d ? 1 : -1));
    let best = null;
    let worst = null;
    for (const m of elapsed) {
      if (m.ym === thisYm && year + '' === thisYm.slice(0, 4)) continue; // mois en cours : incomplet
      if (!best || m.consumed < best.consumed) best = m;
      if (!worst || m.consumed > worst.consumed) worst = m;
    }
    return {
      kind: 'y',
      year,
      start,
      end,
      current: year + '' === today.slice(0, 4),
      future: year + '' > today.slice(0, 4),
      sum,
      prev,
      hasPrev: prev.count > 0,
      months,
      activeMonths: elapsed.length,
      avgConsumed: elapsed.length ? Math.round(S.sum(elapsed, (m) => m.consumed) / elapsed.length) : 0,
      avgIncome: elapsed.length ? Math.round(S.sum(elapsed, (m) => m.income) / elapsed.length) : 0,
      ranking,
      incomes: S.rank(sum.incomeByCat, cats),
      biggest: biggest.slice(0, 5),
      best,
      worst: worst && best && worst.ym !== best.ym ? worst : null,
      split: S.split503020(sum),
    };
  };

  /* ---------- Bilan rédigé ---------- */
  const m0 = (c) => S.money(c, { cents: 'never' });
  S.narrative = function (b) {
    const out = [];
    const s = b.sum;
    if (b.future || s.count === 0) return out;
    if (b.kind === 'm') {
      const name = S.fmtMonth(b.ym, false).toLowerCase();
      const prevName = S.fmtMonth(b.prevYm, false).toLowerCase();
      const lead = b.current ? 'Depuis le début du mois' : 'En ' + name;
      if (s.income > 0) {
        const kept = s.income - s.consumed;
        out.push(
          lead + ', tu as dépensé ' + m0(s.consumed) + ' pour ' + m0(s.income) + ' de revenus' + (kept >= 0 ? ' : ' + m0(kept) + ' ne sont pas partis en dépenses, soit ' + S.pct(s.rate) + ' de tes revenus.' : ' : tu as dépensé ' + m0(-kept) + ' de plus que tu n’as gagné.')
        );
      } else {
        out.push(lead + ', tu as dépensé ' + m0(s.consumed) + (s.saved > 0 ? ' et mis ' + m0(s.saved) + ' de côté.' : '.'));
      }
      if (b.hasPrev && !b.current && b.prev.consumed > 0) {
        const d = s.consumed - b.prev.consumed;
        if (Math.abs(d) >= b.prev.consumed * 0.02) out.push('C’est ' + m0(Math.abs(d)) + (d > 0 ? ' de plus' : ' de moins') + ' qu’en ' + prevName + ' (' + S.signedPct(d / b.prev.consumed) + ').');
        else out.push('C’est quasiment autant qu’en ' + prevName + '.');
      }
      if (b.ranking.length) {
        const a = b.ranking[0];
        let t = 'Ton premier poste est ' + a.cat.n + ' (' + m0(a.total) + ', ' + S.pct(a.share) + ' des dépenses)';
        if (b.ranking[1]) t += ', devant ' + b.ranking[1].cat.n + ' (' + m0(b.ranking[1].total) + ')';
        out.push(t + '.');
      }
      if (b.hasPrev && !b.current) {
        const up = b.moves.find((m) => m.delta > 0 && m.delta >= 1000);
        const down = b.moves.find((m) => m.delta < 0 && -m.delta >= 1000);
        if (up) out.push('Plus forte hausse : ' + up.cat.n + ', ' + S.money(up.delta, { sign: true, cents: 'never' }) + ' par rapport à ' + prevName + '.');
        if (down) out.push('Plus forte baisse : ' + down.cat.n + ', ' + S.money(down.delta, { cents: 'never' }) + '.');
      }
      if (b.limits.length) {
        const broken = b.limits.filter((l) => !l.ok);
        if (!broken.length) out.push(b.current ? 'Aucun stop loss n’est dépassé pour l’instant.' : 'Tous tes stop loss ont tenu (' + b.limits.length + ' sur ' + b.limits.length + ').');
        else
          out.push(
            S.count(broken.length, 'stop loss dépassé', 'stop loss dépassés') +
              ' sur ' +
              b.limits.length +
              ' : ' +
              broken
                .slice(0, 3)
                .map((l) => l.cat.n + ' (' + S.money(l.over, { sign: true, cents: 'never' }) + ')')
                .join(', ') +
              (broken.length > 3 ? '…' : '.')
          );
      }
    } else {
      const lead = b.current ? 'Depuis le début de ' + b.year : 'En ' + b.year;
      if (s.income > 0)
        out.push(lead + ', tu as dépensé ' + m0(s.consumed) + ' pour ' + m0(s.income) + ' de revenus' + (s.income >= s.consumed ? ', soit un taux d’épargne de ' + S.pct(s.rate) + '.' : ' : ' + m0(s.consumed - s.income) + ' de plus que tu n’as gagné.'));
      else out.push(lead + ', tu as dépensé ' + m0(s.consumed) + '.');
      if (b.activeMonths > 1) out.push('Cela représente ' + m0(b.avgConsumed) + ' par mois en moyenne sur ' + b.activeMonths + ' mois.');
      if (b.worst && b.best) out.push('Mois le plus dépensier : ' + S.fmtMonth(b.worst.ym, false).toLowerCase() + ' (' + m0(b.worst.consumed) + ') ; le plus sobre : ' + S.fmtMonth(b.best.ym, false).toLowerCase() + ' (' + m0(b.best.consumed) + ').');
      if (b.ranking.length) {
        const a = b.ranking[0];
        out.push('Ton premier poste est ' + a.cat.n + ' : ' + m0(a.total) + ', soit ' + S.pct(a.share) + ' des dépenses.');
      }
      if (b.hasPrev && b.prev.consumed > 0 && !b.current) {
        const d = s.consumed - b.prev.consumed;
        out.push('Par rapport à ' + (b.year - 1) + ' : ' + S.money(d, { sign: true, cents: 'never' }) + ' (' + S.signedPct(d / b.prev.consumed) + ').');
      }
    }
    return out;
  };

  /* ---------- Objectifs d'épargne ---------- */
  S.goalStatus = function (goal, today) {
    const target = goal.target > 0 ? goal.target : 0;
    const saved = Math.max(0, goal.saved || 0);
    const left = Math.max(0, target - saved);
    const res = { target, saved, left, ratio: target ? Math.min(1, saved / target) : 0, done: target > 0 && saved >= target, perMonth: null, monthsLeft: null, late: false };
    if (goal.due && S.isYmd(goal.due) && left > 0) {
      const months = Math.max(0, (+goal.due.slice(0, 4) - +today.slice(0, 4)) * 12 + (+goal.due.slice(5, 7) - +today.slice(5, 7)));
      res.late = goal.due < today;
      res.monthsLeft = months;
      res.perMonth = Math.ceil(left / Math.max(1, months));
    }
    return res;
  };
})((typeof window !== 'undefined' ? window : globalThis).Seuil);
