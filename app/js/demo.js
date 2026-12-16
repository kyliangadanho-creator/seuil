/* Seuil — demo.js
 * Catégories de départ et jeu de données d'exemple (affiché tant que l'utilisateur
 * n'a pas créé son propre espace ; jamais enregistré). Sans DOM.
 */
(function (S) {
  'use strict';

  // `share` : part indicative des revenus, pour proposer un stop loss de départ.
  S.STARTER_CATS = [
    { k: 'logement', n: 'Logement', e: '🏠', g: 'need', share: 0.33 },
    { k: 'courses', n: 'Courses', e: '🛒', g: 'need', share: 0.14 },
    { k: 'transport', n: 'Transport', e: '🚇', g: 'need', share: 0.06 },
    { k: 'abonnements', n: 'Abonnements', e: '📱', g: 'need', share: 0.04 },
    { k: 'sante', n: 'Santé', e: '💊', g: 'need', share: 0.03 },
    { k: 'restaurants', n: 'Restaurants', e: '🍽️', g: 'want', share: 0.06 },
    { k: 'loisirs', n: 'Loisirs', e: '🎬', g: 'want', share: 0.05 },
    { k: 'shopping', n: 'Shopping', e: '🛍️', g: 'want', share: 0.05 },
    { k: 'epargne', n: 'Épargne', e: '🐷', g: 'save', share: 0 },
    { k: 'autres', n: 'Autres', e: '📦', g: 'want', share: 0.04 },
  ];
  S.STARTER_INCOME = [
    { k: 'salaire', n: 'Salaire', e: '💼' },
    { k: 'autres_revenus', n: 'Autres revenus', e: '✨' },
  ];
  S.EMOJIS = ['🏠', '🛒', '🍽️', '☕', '🍺', '🚇', '🚗', '⛽', '🚲', '✈️', '📱', '💻', '🎬', '🎮', '🎵', '📚', '🛍️', '👕', '👟', '💄', '💊', '🏥', '🏋️', '⚽', '🐶', '🐱', '👶', '🎁', '🎓', '💼', '🧾', '🏦', '🐷', '📈', '💡', '🔧', '🧹', '🌱', '🏖️', '🎉', '💇', '🚬', '🎰', '🙏', '❤️', '📦', '✨', '💰', '🪙', '🧃'];

  S.DEFAULT_SETTINGS = { cur: 'EUR', budget: 0, income: 0, stopMode: 'lock', alertPct: 80 };

  // Document de configuration d'un nouvel espace.
  S.starterConfig = function (opts) {
    const now = Date.now();
    const cats = {};
    let o = 0;
    for (const c of opts.cats) {
      cats[c.id || 'c_' + c.k] = { n: c.n, e: c.e, t: 'x', g: c.g, lim: c.lim > 0 ? c.lim : 0, per: c.per || 'm', o: o++, k: c.k, c: now };
    }
    for (const c of S.STARTER_INCOME) cats['c_' + c.k] = { n: c.n, e: c.e, t: 'i', g: 'need', lim: 0, per: 'm', o: o++, k: c.k, c: now };
    return {
      v: 1,
      s: { cur: opts.cur || 'EUR', budget: opts.budget > 0 ? opts.budget : 0, income: opts.income > 0 ? opts.income : 0, stopMode: 'lock', alertPct: 80, created: now },
      cats,
      rec: {},
      goals: {},
      rules: {},
    };
  };

  /* ---------- Données d'exemple ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const DEMO_LIMITS = { logement: 85000, courses: 32000, transport: 11000, abonnements: 9000, sante: 4000, restaurants: 12000, loisirs: 2500, shopping: 15000, autres: 6000, epargne: 0 };
  const FIXED = [
    { id: 'loyer', n: 'Loyer', a: 78000, c: 'logement', day: 3 },
    { id: 'elec', n: 'EDF Électricité', a: 5800, c: 'logement', day: 10 },
    { id: 'navigo', n: 'Pass Navigo', a: 8880, c: 'transport', day: 1 },
    { id: 'salle', n: 'Basic-Fit', a: 2499, c: 'abonnements', day: 5 },
    { id: 'mobile', n: 'Free Mobile', a: 1599, c: 'abonnements', day: 8 },
    { id: 'netflix', n: 'Netflix', a: 1349, c: 'abonnements', day: 12 },
    { id: 'spotify', n: 'Spotify', a: 1112, c: 'abonnements', day: 15 },
    { id: 'livret', n: 'Virement Livret A', a: 15000, c: 'epargne', day: 29 },
    { id: 'salaire', n: 'Salaire', a: 215000, c: 'salaire', day: 28, t: 'i' },
  ];
  // [catégorie, opérations par semaine, montant mini, montant maxi, libellés]
  const VARIABLE = [
    ['courses', 2.6, 1400, 7200, ['Carrefour Market', 'Lidl', 'Monoprix', 'Franprix', 'Marché du dimanche', 'Biocoop', 'Picard']],
    ['restaurants', 1.5, 850, 3400, ['Déjeuner bistrot', 'Sushi Shop', 'Uber Eats', 'Pizzeria Luigi', 'Burger & frites', 'Café en terrasse', 'Boulangerie']],
    ['loisirs', 0.9, 700, 2600, ['Cinéma UGC', 'Verres entre amis', 'Bowling', 'Expo au musée', 'Jeu Steam']],
    ['shopping', 0.6, 1500, 8900, ['Zara', 'Decathlon', 'Fnac', 'Vinted', 'Amazon', 'Uniqlo']],
    ['transport', 0.35, 600, 3800, ['Uber', 'SNCF', 'Lime', 'Taxi']],
    ['sante', 0.22, 700, 3000, ['Pharmacie', 'Médecin généraliste']],
    ['autres', 0.4, 500, 3500, ['Cadeau', 'La Poste', 'Coiffeur', 'Retrait espèces']],
  ];

  S.buildDemo = function (today) {
    today = today || S.today();
    const rnd = mulberry32(20261215);
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const thisYm = S.ymOf(today);
    const months = {};
    let seq = 0;
    const put = (tx) => {
      const ym = S.ymOf(tx.d);
      const id = tx.id || 'd' + (seq++).toString(36);
      delete tx.id;
      tx.ts = S.parseYmd(tx.d).getTime() + seq;
      (months[ym] || (months[ym] = { v: 1, items: {} })).items[id] = tx;
    };
    const cfg = S.starterConfig({ cur: 'EUR', budget: 180000, income: 215000, cats: S.STARTER_CATS.map((c) => Object.assign({}, c, { lim: DEMO_LIMITS[c.k], per: c.k === 'loisirs' ? 'w' : 'm' })) });
    cfg.s.demo = 1;
    const firstYm = S.addMonths(thisYm, -5);
    for (const f of FIXED) {
      cfg.rec['d_' + f.id] = { n: f.n, a: f.a, t: f.t || 'x', c: 'c_' + f.c, day: f.day, start: S.monthStart(firstYm), on: true };
    }
    cfg.goals.g_voyage = { n: 'Voyage au Japon', e: '✈️', target: 240000, saved: 135000, due: S.monthEnd(S.addMonths(thisYm, 6)), c: 1 };

    for (let m = 5; m >= 0; m--) {
      const ym = S.addMonths(thisYm, -m);
      const dim = S.daysInMonth(ym);
      const lastDay = m === 0 ? +today.slice(8, 10) : dim;
      const season = 1 + (m === 2 ? 0.16 : m === 4 ? -0.1 : 0); // un mois plus chargé, un plus calme
      for (const f of FIXED) {
        const day = Math.min(f.day, dim);
        if (day > lastDay) continue;
        put({ id: 'r_d_' + f.id + '_' + ym.replace('-', ''), a: f.a, t: f.t || 'x', c: 'c_' + f.c, d: ym + '-' + (day < 10 ? '0' : '') + day, n: f.n, src: 'rec', rid: 'd_' + f.id });
      }
      for (const [cat, perWeek, lo, hi, labels] of VARIABLE) {
        for (let day = 1; day <= lastDay; day++) {
          const date = ym + '-' + (day < 10 ? '0' : '') + day;
          const dow = S.dayOfWeek(date);
          const weekend = dow >= 4 ? 1.5 : 0.8; // vendredi à dimanche : plus de sorties
          if (rnd() < (perWeek / 7) * season * (cat === 'courses' || cat === 'sante' ? 1 : weekend)) {
            const a = Math.round((lo + rnd() * rnd() * (hi - lo) * 1.6) / 10) * 10;
            put({ a: Math.min(a, hi), t: 'x', c: 'c_' + cat, d: date, n: pick(labels) });
          }
        }
      }
      if (m === 3) put({ a: 12000, t: 'i', c: 'c_autres_revenus', d: ym + '-17', n: 'Remboursement Vinted' });
    }

    // Mois en cours : un stop loss atteint (Restaurants) et un en alerte (Courses), pour montrer les deux états.
    const cur = months[thisYm] || (months[thisYm] = { v: 1, items: {} });
    const spent = (cat) => {
      let t = 0;
      for (const id in cur.items) if (cur.items[id].c === 'c_' + cat && cur.items[id].t === 'x') t += cur.items[id].a;
      return t;
    };
    const day = +today.slice(8, 10);
    const dateBack = (n) => thisYm + '-' + (Math.max(1, day - n) < 10 ? '0' : '') + Math.max(1, day - n);
    const trim = (cat, max) => {
      for (const id of Object.keys(cur.items).reverse()) {
        if (spent(cat) <= max) break;
        if (cur.items[id].c === 'c_' + cat) delete cur.items[id];
      }
    };
    trim('restaurants', 9000);
    let gap = 12650 - spent('restaurants');
    if (gap > 0) {
      put({ a: Math.min(gap, 5800), t: 'x', c: 'c_restaurants', d: dateBack(1), n: 'Dîner d’anniversaire' });
      gap = 12650 - spent('restaurants');
      if (gap > 0) put({ a: gap, t: 'x', c: 'c_restaurants', d: dateBack(3), n: 'Brunch du dimanche' });
    }
    trim('courses', 26000);
    gap = 27840 - spent('courses');
    while (gap > 0) {
      const a = Math.min(gap, 6840);
      put({ a, t: 'x', c: 'c_courses', d: dateBack(Math.floor(rnd() * Math.min(day, 9))), n: pick(VARIABLE[0][4]) });
      gap -= a;
    }
    trim('shopping', 9000);
    return { app: cfg, months };
  };
})((typeof window !== 'undefined' ? window : globalThis).Seuil);
