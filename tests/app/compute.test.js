const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load');

const TODAY = '2026-12-15';
const S = load(TODAY);
S.setCurrency('EUR');
const NB = ' ', NNB = ' ';
const plain = (s) => s.replace(/[  ]/g, ' ');

let n = 0;
const tx = (d, a, c, t, extra) => Object.assign({ id: 't' + n++, d, a, c, t: t || 'x', n: '' }, extra || {});
const cats = {
  food: { id: 'food', n: 'Courses', e: '🛒', t: 'x', g: 'need', lim: 30000, per: 'm' },
  rest: { id: 'rest', n: 'Restaurants', e: '🍽️', t: 'x', g: 'want', lim: 12000, per: 'm' },
  rent: { id: 'rent', n: 'Logement', e: '🏠', t: 'x', g: 'need', lim: 80000, per: 'm' },
  fun: { id: 'fun', n: 'Loisirs', e: '🎬', t: 'x', g: 'want', lim: 2500, per: 'w' },
  save: { id: 'save', n: 'Épargne', e: '🐷', t: 'x', g: 'save', lim: 0, per: 'm' },
  pay: { id: 'pay', n: 'Salaire', e: '💼', t: 'i', g: 'need', lim: 0, per: 'm' },
};
const settings = { cur: 'EUR', budget: 180000, income: 215000, stopMode: 'lock', alertPct: 80 };

test('dates : périodes, semaines du lundi, mois', () => {
  assert.equal(S.today(), TODAY);
  assert.deepEqual(S.periodRange('m', '2026-02-10'), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(S.periodRange('m', '2028-02-10'), { start: '2028-02-01', end: '2028-02-29' });
  assert.deepEqual(S.periodRange('w', '2026-12-15'), { start: '2026-12-14', end: '2026-12-20' }); // mardi 15 → lundi 14
  assert.deepEqual(S.periodRange('w', '2026-12-20'), { start: '2026-12-14', end: '2026-12-20' }); // dimanche
  assert.deepEqual(S.periodRange('w', '2027-01-01'), { start: '2026-12-28', end: '2027-01-03' }); // à cheval sur deux années
  assert.deepEqual(S.periodRange('y', '2026-12-15'), { start: '2026-01-01', end: '2026-12-31' });
  assert.equal(S.addMonths('2026-12', 1), '2027-01');
  assert.equal(S.addMonths('2026-01', -1), '2025-12');
  assert.equal(S.addMonths('2026-03', -14), '2025-01');
  assert.equal(S.addDays('2026-03-28', 2), '2026-03-30'); // passage à l'heure d'été (29 mars 2026)
  assert.equal(S.diffDays('2026-03-28', '2026-03-30'), 2);
  assert.equal(S.diffDays('2026-10-24', '2026-10-26'), 2); // passage à l'heure d'hiver
  assert.equal(S.dayOfWeek('2026-12-14'), 0);
  assert.equal(S.dayOfWeek('2026-12-20'), 6);
  assert.ok(S.isYmd('2028-02-29'));
  assert.ok(!S.isYmd('2026-02-29'));
  assert.ok(!S.isYmd('2026-13-01'));
  assert.equal(S.periodRange('m', S.prevPeriodRef('m', '2026-03-31', 1)).start, '2026-02-01');
  assert.equal(S.periodRange('w', S.prevPeriodRef('w', '2026-12-15', 2)).start, '2026-11-30');
  assert.equal(S.periodRange('y', S.prevPeriodRef('y', '2026-12-15', 1)).start, '2025-01-01');
});

test('montants : affichage et lecture', () => {
  assert.equal(plain(S.money(125050)), '1 250,50 €');
  assert.equal(plain(S.money(-1250)), '−12,50 €');
  assert.equal(plain(S.money(1250, { sign: true })), '+12,50 €');
  assert.equal(plain(S.money(1200, { cents: 'auto' })), '12 €');
  assert.equal(plain(S.money(1250, { cents: 'auto' })), '12,50 €');
  assert.equal(plain(S.money(1299, { cents: 'never' })), '13 €');
  assert.equal(S.money(null), '—');
  assert.equal(S.money(NaN), '—');
  assert.equal(S.parseAmount('1 234,56'), 123456);
  assert.equal(S.parseAmount('1.234,56 €'), 123456);
  assert.equal(S.parseAmount('1,234.56'), 123456);
  assert.equal(S.parseAmount('-12.5'), -1250);
  assert.equal(S.parseAmount('(45,00)'), -4500);
  assert.equal(S.parseAmount('−8,90'), -890);
  assert.equal(S.parseAmount('0,07'), 7);
  assert.equal(S.parseAmount(''), null);
  assert.equal(S.parseAmount('abc'), null);
  assert.equal(S.parseAmount(12.34), 1234);
  assert.equal(S.parseAmount('19,99') + S.parseAmount('0,01'), 2000); // pas d'erreur de virgule flottante
  S.setCurrency('XOF');
  assert.equal(plain(S.money(500000)), '5 000 F CFA');
  S.setCurrency('CHF');
  assert.match(plain(S.money(125050)), /1[ ’']?250[.,]50 CHF|CHF 1[ ’']?250[.,]50/);
  S.setCurrency('EUR');
});

test('synthèse : consommé, mis de côté, revenus, taux d’épargne', () => {
  const idx = S.buildIndex([tx('2026-12-01', 78000, 'rent'), tx('2026-12-02', 5000, 'food'), tx('2026-12-03', 2000, 'rest'), tx('2026-12-04', 15000, 'save'), tx('2026-12-05', 200000, 'pay', 'i'), tx('2026-11-30', 9999, 'food'), tx('2026-12-06', 1000, 'ghost')]);
  const s = S.summarize(idx, '2026-12-01', '2026-12-31', cats);
  assert.equal(s.consumed, 86000);
  assert.equal(s.saved, 15000);
  assert.equal(s.out, 101000);
  assert.equal(s.income, 200000);
  assert.equal(s.net, 99000);
  assert.equal(s.rate, (200000 - 86000) / 200000);
  assert.equal(s.byGroup.need, 83000);
  assert.equal(s.byGroup.want, 3000); // la catégorie inconnue compte comme une envie
  assert.equal(s.byCat[''].total, 1000);
  const r = S.rank(s.byCat, cats);
  assert.ok(r.some((x) => x.id === 'save'));
  assert.ok(!S.rank(s.byCat, cats, (c) => c.g !== 'save').some((x) => x.id === 'save'));
  assert.equal(r[0].id, 'rent');
  assert.equal(r[r.length - 1].cat.n, 'Sans catégorie');
  assert.ok(Math.abs(S.sum(r, (x) => x.share) - 1) < 1e-9);
  const empty = S.summarize(S.buildIndex([]), '2026-12-01', '2026-12-31', cats);
  assert.equal(empty.rate, null);
  assert.equal(empty.out, 0);
});

test('stop loss : états ok / alerte / stop, seuil exact', () => {
  const mk = (a) => S.catStatus(cats.rest, S.buildIndex([tx('2026-12-05', a, 'rest')]), TODAY, settings);
  assert.equal(mk(5000).state, 'ok');
  assert.equal(mk(9599).state, 'ok');
  assert.equal(mk(9600).state, 'warn'); // 80 % pile
  assert.equal(mk(11999).state, 'warn');
  assert.equal(mk(12000).state, 'stop'); // 100 % pile : plus rien à dépenser
  assert.equal(mk(15000).state, 'stop');
  assert.equal(mk(15000).over, 3000);
  assert.equal(mk(15000).left, -3000);
  assert.equal(mk(15000).perDay, 0);
  const st = mk(6000);
  assert.equal(st.daysLeft, 17); // du 15 au 31 inclus
  assert.equal(st.perDay, Math.floor(6000 / 17));
  assert.equal(S.catStatus(cats.save, S.buildIndex([tx('2026-12-05', 5000, 'save')]), TODAY, settings).state, 'none');
  // seuil d'alerte réglable
  assert.equal(S.catStatus(cats.rest, S.buildIndex([tx('2026-12-05', 6000, 'rest')]), TODAY, { alertPct: 50 }).state, 'warn');
});

test('stop loss hebdomadaire et annuel : la bonne période', () => {
  const idx = S.buildIndex([tx('2026-12-13', 2000, 'fun'), tx('2026-12-14', 1000, 'fun'), tx('2026-12-15', 900, 'fun')]);
  const st = S.catStatus(cats.fun, idx, TODAY, settings);
  assert.equal(st.spent, 1900); // le dimanche 13 appartient à la semaine d'avant
  assert.equal(st.state, 'ok');
  assert.equal(st.range.start, '2026-12-14');
  assert.equal(st.daysLeft, 6);
  const yearly = { id: 'y', n: 'Vacances', t: 'x', g: 'want', lim: 100000, per: 'y' };
  const st2 = S.catStatus(yearly, S.buildIndex([tx('2026-02-01', 60000, 'y'), tx('2025-12-31', 99999, 'y'), tx('2026-08-10', 30000, 'y')]), TODAY, settings);
  assert.equal(st2.spent, 90000);
  assert.equal(st2.state, 'warn');
});

test('contrôle avant saisie : franchissement, verrou, modification', () => {
  const idx = S.buildIndex([tx('2026-12-05', 10000, 'rest', 'x', { id: 'a' }), tx('2026-11-20', 11000, 'rest')]);
  let c = S.checkStop(cats.rest, 1500, TODAY, idx, settings);
  assert.equal(c.before, 10000);
  assert.equal(c.crosses, false);
  assert.equal(c.left, 500);
  c = S.checkStop(cats.rest, 2000, TODAY, idx, settings);
  assert.equal(c.crosses, false); // atteint le plafond pile, sans le dépasser
  assert.equal(c.left, 0);
  c = S.checkStop(cats.rest, 2001, TODAY, idx, settings);
  assert.equal(c.crosses, true);
  assert.equal(c.overBy, 1);
  assert.equal(c.locked, false);
  // modifier l'opération existante ne la compte pas deux fois
  c = S.checkStop(cats.rest, 12000, '2026-12-05', idx, settings, 'a');
  assert.equal(c.before, 0);
  assert.equal(c.crosses, false);
  // une dépense datée du mois dernier se mesure au mois dernier
  c = S.checkStop(cats.rest, 2000, '2026-11-25', idx, settings);
  assert.equal(c.before, 11000);
  assert.equal(c.crosses, true);
  // déjà au plafond : verrouillé
  const idx2 = S.buildIndex([tx('2026-12-05', 12000, 'rest')]);
  c = S.checkStop(cats.rest, 100, TODAY, idx2, settings);
  assert.equal(c.locked, true);
  assert.equal(c.crosses, true);
  // franchissement du seuil d'alerte
  c = S.checkStop(cats.rest, 9700, TODAY, S.buildIndex([]), settings);
  assert.equal(c.crossesAlert, true);
  assert.equal(c.crosses, false);
  // pas de stop loss : jamais de blocage
  assert.equal(S.checkStop(cats.save, 999999, TODAY, idx, settings).crosses, false);
  assert.equal(S.checkStop(null, 999999, TODAY, idx, settings).crosses, false);
});

test('plafond global : l’épargne ne le consomme pas', () => {
  const idx = S.buildIndex([tx('2026-12-02', 170000, 'rent'), tx('2026-12-03', 50000, 'save')]);
  let c = S.checkGlobal(9000, TODAY, cats.food, idx, cats, settings);
  assert.equal(c.before, 170000);
  assert.equal(c.crosses, false);
  c = S.checkGlobal(10001, TODAY, cats.food, idx, cats, settings);
  assert.equal(c.crosses, true);
  assert.equal(S.checkGlobal(99999999, TODAY, cats.save, idx, cats, settings).crosses, false);
  assert.equal(S.checkGlobal(99999999, TODAY, cats.food, idx, cats, { budget: 0 }).crosses, false);
});

test('projection : charge fixe en début de mois (pas d’extrapolation absurde)', () => {
  const list = [];
  for (const ym of ['2026-09', '2026-10', '2026-11', '2026-12']) list.push(tx(ym + '-01', 78000, 'rent'));
  const f = S.forecast(S.buildIndex(list), (t) => t.c === 'rent', 'm', '2026-12-02', 80000);
  assert.equal(f.method, 'history');
  assert.equal(f.projected, 78000); // le loyer est payé : rien de plus n'est attendu
  assert.equal(f.hitDate, null);
});

test('projection : dépenses régulières, proche de l’habitude et ajustée au rythme', () => {
  const list = [];
  for (const ym of ['2026-09', '2026-10', '2026-11']) for (let d = 1; d <= 30; d++) list.push(tx(ym + '-' + String(d).padStart(2, '0'), 1000, 'food'));
  // décembre : même rythme
  const same = list.concat(Array.from({ length: 15 }, (_, i) => tx('2026-12-' + String(i + 1).padStart(2, '0'), 1000, 'food')));
  let f = S.forecast(S.buildIndex(same), (t) => t.c === 'food', 'm', TODAY, 30000);
  assert.equal(f.spent, 15000);
  assert.ok(Math.abs(f.projected - 30000) <= 1000, 'attendu ≈ 300 €, obtenu ' + f.projected);
  // décembre : deux fois plus vite → projection nettement au-dessus, plafond franchi avant la fin
  const fast = list.concat(Array.from({ length: 15 }, (_, i) => tx('2026-12-' + String(i + 1).padStart(2, '0'), 2000, 'food')));
  f = S.forecast(S.buildIndex(fast), (t) => t.c === 'food', 'm', TODAY, 40000);
  assert.equal(f.spent, 30000);
  assert.ok(f.projected > 50000 && f.projected < 62000, 'obtenu ' + f.projected);
  assert.ok(f.hitDate > TODAY && f.hitDate < '2026-12-31', 'date de franchissement ' + f.hitDate);
  // la projection ne descend jamais sous le déjà dépensé
  assert.ok(f.projected >= f.spent);
});

test('projection sans historique : linéaire après quelques jours seulement', () => {
  const early = S.forecast(S.buildIndex([tx('2026-12-01', 5000, 'food')]), (t) => t.c === 'food', 'm', '2026-12-02', 30000);
  assert.equal(early.projected, null); // trop tôt pour extrapoler
  const list = Array.from({ length: 10 }, (_, i) => tx('2026-12-' + String(i + 1).padStart(2, '0'), 1500, 'food'));
  const f = S.forecast(S.buildIndex(list), (t) => t.c === 'food', 'm', '2026-12-10', 30000);
  assert.equal(f.method, 'linear');
  assert.equal(f.projected, 15000 + 1500 * 21);
  assert.equal(f.hitDate, '2026-12-20'); // 150 € restants à 15 €/jour → 10 jours
});

test('projection sans historique : un loyer ou une récurrence ne sont pas prolongés chaque jour', () => {
  const any = () => true;
  // Premier mois : loyer le 3, puis de petites dépenses.
  const small = Array.from({ length: 8 }, (_, i) => tx('2026-12-' + String(i + 4).padStart(2, '0'), 2000, 'food'));
  let f = S.forecast(S.buildIndex([tx('2026-12-03', 78000, 'rent')].concat(small)), any, 'm', '2026-12-15', 180000);
  assert.equal(f.method, 'linear');
  assert.equal(f.spent, 94000);
  assert.equal(f.projected, Math.round(94000 + (16000 / 15) * 16)); // seul le courant est prolongé
  assert.equal(f.hitDate, null);
  // Une catégorie qui ne contient que le loyer : pas de projection du tout.
  f = S.forecast(S.buildIndex([tx('2026-12-03', 78000, 'rent')].concat(small)), (t) => t.c === 'rent', 'm', '2026-12-15', 80000);
  assert.equal(f.projected, null);
  assert.equal(f.hitDate, null);
  // Une opération issue d'une récurrence ne compte pas dans le rythme.
  f = S.forecast(S.buildIndex([tx('2026-12-02', 3000, 'food', 'x', { rid: 'r1' })].concat(small)), any, 'm', '2026-12-15', 0);
  assert.equal(f.projected, Math.round(19000 + (16000 / 15) * 16));
  // Deux grosses courses régulières ne sont pas écartées (aucune ne pèse la moitié du total).
  const weekly = [tx('2026-12-05', 15000, 'food'), tx('2026-12-12', 15000, 'food')].concat(Array.from({ length: 10 }, (_, i) => tx('2026-12-' + String(i + 1).padStart(2, '0'), 300, 'food')));
  f = S.forecast(S.buildIndex(weekly), any, 'm', '2026-12-15', 0);
  assert.equal(f.projected, Math.round(33000 + (33000 / 15) * 16));
  // Les charges programmées encore à venir s'ajoutent.
  f = S.forecast(S.buildIndex(small), any, 'm', '2026-12-15', 0, 78000);
  assert.equal(f.projected, Math.round(16000 + (16000 / 15) * 16) + 78000);
});

test('projection : premier mois d’utilisation commencé tard = pas d’historique faussé', () => {
  // première opération le 20 novembre : novembre n'est pas une référence valable
  const idx = S.buildIndex([tx('2026-11-20', 5000, 'food'), tx('2026-12-03', 5000, 'food')]);
  assert.equal(S.historyPeriods(idx, 'm', TODAY, 3).length, 0);
  const idx2 = S.buildIndex([tx('2026-11-03', 5000, 'food'), tx('2026-12-03', 5000, 'food')]);
  assert.equal(S.historyPeriods(idx2, 'm', TODAY, 3).length, 1);
});

test('vue d’ensemble : reste, par jour, charges à venir, modes', () => {
  const idx = S.buildIndex([tx('2026-12-03', 78000, 'rent'), tx('2026-12-10', 12000, 'food'), tx('2026-12-11', 15000, 'save')]);
  const rec = { r1: { n: 'Netflix', a: 1300, t: 'x', c: 'rest', day: 20, start: '2026-01-01', on: true }, r2: { n: 'Salaire', a: 215000, t: 'i', c: 'pay', day: 28, start: '2026-01-01', on: true }, r3: { n: 'Vieux', a: 500, t: 'x', c: 'rest', day: 25, start: '2026-01-01', end: '2026-06-30', on: true }, r4: { n: 'Pause', a: 500, t: 'x', c: 'rest', day: 25, start: '2026-01-01', on: false } };
  const ov = S.overview(idx, cats, rec, settings, TODAY);
  assert.equal(ov.mode, 'cap');
  assert.equal(ov.used, 90000); // l'épargne n'entame pas le plafond
  assert.equal(ov.left, 90000);
  assert.equal(ov.upcomingOut, 1300);
  assert.equal(ov.upcomingIn, 215000);
  assert.equal(ov.free, 88700);
  assert.equal(ov.perDay, Math.floor(88700 / 17));
  assert.equal(ov.cum.length, 15);
  assert.equal(ov.cum[14], 90000);
  assert.equal(ov.prevCum, null);
  assert.equal(ov.state, 'ok');
  // sans plafond : on raisonne sur les revenus, épargne déduite
  const ov2 = S.overview(idx, cats, rec, { budget: 0, income: 215000, alertPct: 80 }, TODAY);
  assert.equal(ov2.mode, 'income');
  assert.equal(ov2.left, 215000 - 105000);
  // ni plafond ni revenus
  const ov3 = S.overview(idx, cats, {}, { budget: 0, income: 0 }, TODAY);
  assert.equal(ov3.mode, 'none');
  assert.equal(ov3.left, null);
  assert.equal(ov3.perDay, 0);
  // plafond dépassé : jamais d'allocation négative
  const ov4 = S.overview(S.buildIndex([tx('2026-12-03', 190000, 'rent')]), cats, {}, settings, TODAY);
  assert.equal(ov4.state, 'stop');
  assert.equal(ov4.left, -10000);
  assert.equal(ov4.perDay, 0);
});

test('récurrences : occurrences échues, fin de mois, suppression respectée', () => {
  const rec = { a: { n: 'Loyer', a: 78000, t: 'x', c: 'rent', day: 31, start: '2026-09-15', on: true }, b: { n: 'Salaire', a: 215000, t: 'i', c: 'pay', day: 28, start: '2026-11-01', on: true } };
  const have = new Set(['r_a_202610']);
  const due = S.dueRecurring(rec, (ym, id) => have.has(id), TODAY);
  const ids = due.map((d) => d.id).sort();
  // septembre : le 30 (mois de 30 jours) ; octobre déjà présent ; novembre : le 30 ; décembre : le 31 n'est pas encore passé
  assert.deepEqual(ids, ['r_a_202609', 'r_a_202611', 'r_b_202611']);
  assert.equal(due.find((d) => d.id === 'r_a_202609').d, '2026-09-30');
  assert.equal(due.find((d) => d.id === 'r_b_202611').t, 'i');
  // une récurrence créée aujourd'hui pour un jour passé ne remonte pas dans le temps
  const due2 = S.dueRecurring({ c: { n: 'X', a: 100, t: 'x', c: 'rest', day: 5, start: TODAY, on: true } }, () => false, TODAY);
  assert.equal(due2.length, 0);
  // jour = aujourd'hui → échue aujourd'hui
  const due3 = S.dueRecurring({ c: { n: 'X', a: 100, t: 'x', c: 'rest', day: 15, start: '2026-12-01', on: true } }, () => false, TODAY);
  assert.equal(due3.length, 1);
  // jamais plus de 12 mois en arrière
  const due4 = S.dueRecurring({ c: { n: 'X', a: 100, t: 'x', c: 'rest', day: 1, start: '2020-01-01', on: true } }, () => false, TODAY);
  assert.equal(due4.length, 13);
});

test('charges fixes repérées dans les opérations', () => {
  const list = [];
  for (const ym of ['2026-09', '2026-10', '2026-11', '2026-12']) {
    list.push(tx(ym + '-12', 1349, 'rest', 'x', { n: 'NETFLIX.COM 4512' }));
    list.push(tx(ym + '-05', 2000 + Math.round(Math.random() * 3000), 'food', 'x', { n: 'Carrefour' }));
    list.push(tx(ym + '-20', 1500, 'food', 'x', { n: 'Carrefour' }));
  }
  list.push(tx('2026-10-03', 78000, 'rent', 'x', { n: 'Loyer' }), tx('2026-11-03', 78000, 'rent', 'x', { n: 'Loyer' }), tx('2026-12-04', 78000, 'rent', 'x', { n: 'Loyer' }));
  const subs = S.detectRecurring(S.buildIndex(list), TODAY);
  assert.deepEqual(subs.map((s) => s.label), ['Loyer', 'NETFLIX.COM 4512']);
  assert.equal(subs[1].amount, 1349);
  assert.equal(subs[1].day, 12);
});

test('bilan mensuel : évolutions, stop loss tenus, 50/30/20, texte', () => {
  const list = [tx('2026-11-01', 78000, 'rent'), tx('2026-11-10', 28000, 'food'), tx('2026-11-12', 15000, 'rest'), tx('2026-11-28', 215000, 'pay', 'i'), tx('2026-11-29', 15000, 'save'), tx('2026-10-01', 78000, 'rent'), tx('2026-10-10', 31000, 'food'), tx('2026-10-12', 6000, 'rest'), tx('2026-10-28', 215000, 'pay', 'i')];
  const b = S.bilanMonth(S.buildIndex(list), cats, settings, '2026-11', TODAY);
  assert.equal(b.sum.consumed, 121000);
  assert.equal(b.prev.consumed, 115000);
  assert.equal(b.ranking[0].id, 'rent');
  assert.ok(!b.ranking.some((x) => x.id === 'save')); // l'épargne n'est pas un poste de dépense
  assert.ok(Math.abs(S.sum(b.ranking, (x) => x.share) - 1) < 1e-9);
  assert.equal(b.moves[0].id, 'rest'); // +90 €
  assert.equal(b.moves[0].delta, 9000);
  const lim = Object.fromEntries(b.limits.map((l) => [l.cat.id, l]));
  assert.equal(lim.rest.ok, false);
  assert.equal(lim.rest.over, 3000);
  assert.equal(lim.food.ok, true);
  assert.equal(lim.fun.lim, Math.round((2500 * 30) / 7)); // stop loss hebdomadaire ramené au mois
  assert.equal(b.capOk, true);
  const sp = b.split;
  assert.equal(sp.parts[0].value, 106000);
  assert.equal(sp.parts[1].value, 15000);
  assert.equal(sp.parts[2].value, 215000 - 121000); // ce qu'il reste des revenus, versé ou non
  assert.equal(sp.moved, 15000);
  assert.equal(sp.left, 94000);
  assert.equal(sp.overspent, 0);
  assert.ok(Math.abs(S.sum(sp.parts, (p) => p.share) - 1) < 1e-9);
  const text = S.narrative(b).map(plain).join(' ');
  assert.match(text, /En novembre, tu as dépensé 1 210 € pour 2 150 € de revenus/);
  assert.match(text, /60 € de plus qu’en octobre/);
  assert.match(text, /premier poste est Logement/);
  assert.match(text, /Plus forte hausse : Restaurants, \+90 €/);
  assert.match(text, /1 stop loss dépassé sur 4 : Restaurants \(\+30 €\)/);
  // mois vide ou futur : pas de texte
  assert.deepEqual(S.narrative(S.bilanMonth(S.buildIndex(list), cats, settings, '2027-03', TODAY)), []);
  assert.deepEqual(S.narrative(S.bilanMonth(S.buildIndex([]), cats, settings, '2026-11', TODAY)), []);
});

test('bilan annuel', () => {
  const list = [];
  for (let m = 1; m <= 12; m++) {
    const ym = '2026-' + String(m).padStart(2, '0');
    list.push(tx(ym + '-01', 78000, 'rent'), tx(ym + '-10', m === 7 ? 90000 : m === 2 ? 10000 : 30000, 'food'), tx(ym + '-28', 215000, 'pay', 'i'));
  }
  const b = S.bilanYear(S.buildIndex(list), cats, settings, 2026, TODAY);
  assert.equal(b.months.length, 12);
  assert.equal(b.activeMonths, 12);
  assert.equal(b.worst.ym, '2026-07');
  assert.equal(b.best.ym, '2026-02');
  assert.equal(b.sum.income, 215000 * 12);
  const text = S.narrative(b).map(plain).join(' ');
  assert.match(text, /Depuis le début de 2026/);
  assert.match(text, /Mois le plus dépensier : juillet/);
});

test('constats : plafond en danger, catégorie au-dessus de l’habitude', () => {
  const list = [];
  for (const ym of ['2026-09', '2026-10', '2026-11']) for (let d = 1; d <= 28; d++) list.push(tx(ym + '-' + String(d).padStart(2, '0'), 300, 'rest'), tx(ym + '-' + String(d).padStart(2, '0'), 5000, 'food'));
  for (let d = 1; d <= 15; d++) list.push(tx('2026-12-' + String(d).padStart(2, '0'), 700, 'rest'), tx('2026-12-' + String(d).padStart(2, '0'), 7000, 'food'));
  const ins = S.insights(S.buildIndex(list), cats, {}, settings, TODAY);
  const ids = ins.map((i) => i.id);
  assert.ok(ids.includes('cap-over'), ids.join());
  assert.ok(ids.includes('mover-rest') || ids.includes('mover-food'), ids.join());
  assert.ok(ids.includes('hit-rest') || ids.includes('hit-food'), ids.join());
  for (const i of ins) assert.ok(i.title && i.text && !/undefined|NaN/.test(i.title + i.text), i.text);
  assert.deepEqual(S.insights(S.buildIndex([]), cats, {}, settings, TODAY), []);
});

test('stop loss conseillé et arrondis', () => {
  const list = [tx('2026-09-10', 28000, 'food'), tx('2026-10-10', 31000, 'food'), tx('2026-11-10', 30200, 'food'), tx('2026-09-02', 100, 'rest')];
  const s = S.suggestLimit(S.buildIndex(list), 'food', 'm', TODAY);
  assert.equal(s.average, Math.round((28000 + 31000 + 30200) / 3));
  assert.equal(s.amount, 30000); // 297,33 € → arrondi au palier de 25 € supérieur
  assert.equal(S.suggestLimit(S.buildIndex(list), 'fun', 'm', TODAY), null);
  assert.equal(S.niceCeil(4210), 4500);
  assert.equal(S.niceCeil(12001), 13000);
  assert.equal(S.niceCeil(100000), 100000);
});

test('objectif d’épargne', () => {
  let g = S.goalStatus({ target: 240000, saved: 135000, due: '2027-06-30' }, TODAY);
  assert.equal(g.left, 105000);
  assert.equal(g.monthsLeft, 6);
  assert.equal(g.perMonth, 17500);
  g = S.goalStatus({ target: 1000, saved: 5000 }, TODAY);
  assert.equal(g.done, true);
  assert.equal(g.ratio, 1);
  g = S.goalStatus({ target: 1000, saved: 0, due: '2026-01-01' }, TODAY);
  assert.equal(g.late, true);
});

test('jeu d’exemple : cohérent quel que soit le jour', () => {
  for (const day of ['2026-12-15', '2026-12-01', '2026-12-31', '2027-01-02', '2028-02-29', '2026-03-29']) {
    const S2 = load(day);
    S2.setCurrency('EUR');
    const demo = S2.buildDemo(day);
    const txs = [];
    for (const ym in demo.months) for (const id in demo.months[ym].items) txs.push(Object.assign({ id }, demo.months[ym].items[id]));
    assert.ok(txs.length > 150, day + ' : ' + txs.length + ' opérations');
    for (const t of txs) {
      assert.ok(S2.isYmd(t.d) && t.d <= day, 'date ' + t.d);
      assert.ok(Number.isInteger(t.a) && t.a > 0, 'montant ' + t.a);
      assert.ok(demo.app.cats[t.c], 'catégorie ' + t.c);
      assert.equal(demo.app.cats[t.c].t, t.t);
    }
    const catsD = {};
    for (const id in demo.app.cats) catsD[id] = Object.assign({ id }, demo.app.cats[id]);
    const idx = S2.buildIndex(txs);
    const rest = S2.catStatus(catsD.c_restaurants, idx, day, demo.app.s);
    const food = S2.catStatus(catsD.c_courses, idx, day, demo.app.s);
    assert.equal(rest.state, 'stop', day + ' restaurants ' + rest.spent);
    assert.equal(food.state, 'warn', day + ' courses ' + food.spent);
    // les récurrences de l'exemple sont déjà matérialisées : rien à recréer
    const have = new Set(txs.map((t) => t.id));
    assert.equal(S2.dueRecurring(demo.app.rec, (ym, id) => have.has(id), day).length, 0, day);
    const ov = S2.overview(idx, catsD, demo.app.rec, demo.app.s, day);
    assert.ok(ov.left != null && isFinite(ov.left));
    assert.ok(S2.insights(idx, catsD, demo.app.rec, demo.app.s, day).length >= 1, day);
  }
});
