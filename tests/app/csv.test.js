const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load');
const S = load('2026-12-15');
S.setCurrency('EUR');

const run = (text, positiveIs) => {
  const { rows, delimiter } = S.parseCsv(text);
  const map = S.detectCsvMapping(rows);
  const res = S.csvRowsToTxs(rows, map, positiveIs);
  return { rows, delimiter, map, ...res };
};

test('relevé français : point-virgule, virgule décimale, montants signés', () => {
  const r = run('﻿Date;Libellé;Montant\r\n12/12/2026;CB CARREFOUR MARKET PARIS 11;-45,90\r\n11/12/2026;VIR SALAIRE ACME;2 150,00\r\n10/12/2026;"PRLV ""NETFLIX"";COM";-13,49\r\n\r\n');
  assert.equal(r.delimiter, ';');
  assert.equal(r.map.header, 0);
  assert.equal(r.txs.length, 3);
  assert.deepEqual(r.txs[0], { d: '2026-12-12', a: 4590, t: 'x', n: 'CB CARREFOUR MARKET PARIS 11' });
  assert.deepEqual(r.txs[1], { d: '2026-12-11', a: 215000, t: 'i', n: 'VIR SALAIRE ACME' });
  assert.equal(r.txs[2].n, 'PRLV "NETFLIX";COM');
  assert.equal(r.skipped, 0);
});

test('colonnes débit / crédit, lignes de préambule, date de valeur ignorée', () => {
  const r = run('Compte courant n° 000123;;;;\nSolde au 15/12/2026;1 234,56;;;\n\nDate;Date de valeur;Libellé;Débit euros;Crédit euros\n05/12/2026;06/12/2026;LOYER DECEMBRE;780,00;\n28/11/2026;28/11/2026;SALAIRE;;2150,00\n01/12/2026;01/12/2026;NAVIGO;88,80;\nTOTAL;;;868,80;2150,00\n');
  assert.equal(r.map.header, 2);
  assert.equal(r.map.date, 0);
  assert.equal(r.map.label, 2);
  assert.equal(r.map.debit, 3);
  assert.equal(r.map.credit, 4);
  assert.equal(r.txs.length, 3);
  assert.deepEqual(r.txs.map((t) => t.t + t.a), ['x78000', 'i215000', 'x8880']);
  assert.equal(r.skipped, 1); // la ligne TOTAL n'a pas de date
});

test('export anglais à virgules, dates ISO avec heure', () => {
  const r = run('Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nCARD_PAYMENT,Current,2026-12-10 18:22:01,2026-12-11 09:00:00,Uber Eats,-23.40,0.00,EUR,COMPLETED,512.10\nTOPUP,Current,2026-12-09 08:00:00,2026-12-09 08:00:01,"Top-up, card",100.00,0.00,EUR,COMPLETED,535.50\n');
  assert.equal(r.delimiter, ',');
  assert.equal(r.map.order, 'ymd');
  assert.equal(r.txs.length, 2);
  assert.deepEqual(r.txs[0], { d: '2026-12-10', a: 2340, t: 'x', n: 'Uber Eats' });
  assert.deepEqual(r.txs[1], { d: '2026-12-09', a: 10000, t: 'i', n: 'Top-up, card' });
});

test('sans en-tête : colonnes devinées d’après le contenu', () => {
  const r = run('03/12/2026;PAIEMENT CB MONOPRIX;-32,10;EUR\n04/12/2026;PAIEMENT CB SNCF INTERNET;-64,00;EUR\n05/12/2026;VIREMENT RECU MARTIN;50,00;EUR\n');
  assert.equal(r.map.header, -1);
  assert.equal(r.map.date, 0);
  assert.equal(r.map.label, 1);
  assert.equal(r.map.amount, 2);
  assert.deepEqual(r.txs.map((t) => t.t + t.a), ['x3210', 'x6400', 'i5000']);
});

test('montants tous positifs : dépenses par défaut, réglable', () => {
  const csv = 'Date;Description;Montant\n01/12/2026;Lidl;12,00\n02/12/2026;Zara;30,00\n';
  assert.deepEqual(run(csv).txs.map((t) => t.t), ['x', 'x']);
  assert.deepEqual(run(csv, 'i').txs.map((t) => t.t), ['i', 'i']);
});

test('dates : jj/mm par défaut, mm/jj seulement si les données l’imposent', () => {
  assert.equal(run('Date,Description,Amount\n12/25/2026,Gift,-10.00\n12/03/2026,Shop,-5.00\n').txs[1].d, '2026-12-03');
  assert.equal(run('Date;Libellé;Montant\n03/12/2026;A;-1,00\n04/12/2026;B;-1,00\n').txs[0].d, '2026-12-03');
  assert.equal(S.parseDateFlexible('31/02/2026'), null);
  assert.equal(S.parseDateFlexible('05.12.26'), '2026-12-05');
  assert.equal(S.parseDateFlexible('2026-12-05T10:00:00Z'), '2026-12-05');
  assert.equal(S.parseDateFlexible('n/a'), null);
});

test('fichier illisible : rien n’est inventé', () => {
  const r = run('bonjour\nceci n’est pas un relevé\n');
  assert.equal(r.map.ok, false);
  assert.equal(run('').txs.length, 0);
});

test('identifiants stables : réimporter ne double rien ; doublons repérés', () => {
  const a = S.assignImportIds(run('Date;Libellé;Montant\n01/12/2026;Lidl;-12,00\n01/12/2026;Lidl;-12,00\n02/12/2026;Zara;-30,00\n').txs);
  const b = S.assignImportIds(run('Date;Libellé;Montant\n01/12/2026;Lidl;-12,00\n01/12/2026;Lidl;-12,00\n02/12/2026;Zara;-30,00\n').txs);
  assert.deepEqual(a.map((t) => t.id), b.map((t) => t.id));
  assert.equal(new Set(a.map((t) => t.id)).size, 3); // deux achats identiques le même jour restent deux opérations
  const index = S.buildIndex([{ id: 'x1', d: '2026-12-02', a: 3000, t: 'x', c: '', n: 'zara (saisie à la main)' }, Object.assign({}, a[0])]);
  S.findDuplicates(a, index);
  assert.deepEqual(a.map((t) => [t.dup, t.same]), [[true, true], [true, false], [true, false]]);
});

test('catégorie probable : règle apprise, mot-clé, défaut', () => {
  const cats = { c_courses: { t: 'x', k: 'courses' }, c_transport: { t: 'x', k: 'transport' }, c_autres: { t: 'x', k: 'autres' }, c_salaire: { t: 'i', k: 'salaire' }, c_perso: { t: 'x' }, c_old: { t: 'x', arch: true } };
  assert.deepEqual(S.guessCategory('CB CARREFOUR MARKET 4512', 'x', {}, cats), { id: 'c_courses', why: 'hint' });
  assert.deepEqual(S.guessCategory('SNCF INTERNET', 'x', {}, cats), { id: 'c_transport', why: 'hint' });
  assert.deepEqual(S.guessCategory('Truc inconnu', 'x', {}, cats), { id: 'c_autres', why: 'default' });
  assert.deepEqual(S.guessCategory('VIR SALAIRE ACME', 'i', {}, cats), { id: 'c_salaire', why: 'hint' });
  const rules = { [S.ruleKey('CB CARREFOUR MARKET 4512')]: 'c_perso', [S.ruleKey('Vieux')]: 'c_old' };
  assert.deepEqual(S.guessCategory('cb carrefour market 9999', 'x', rules, cats), { id: 'c_perso', why: 'rule' }); // les numéros de carte ne comptent pas
  assert.equal(S.guessCategory('Vieux', 'x', rules, cats).id, 'c_autres'); // catégorie archivée : règle ignorée
  assert.equal(S.guessCategory('X', 'x', {}, {}).id, '');
});

test('export CSV : relisible, sans formule exécutable', () => {
  const cats = { a: { id: 'a', n: 'Courses; "bio"' } };
  const csv = S.txsToCsv([{ id: '1', d: '2026-12-02', a: 1250, t: 'x', c: 'a', n: '=HYPERLINK("http://x")' }, { id: '2', d: '2026-12-01', a: 215000, t: 'i', c: 'zz', n: 'Salaire' }], cats);
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines[0], 'Date;Type;Catégorie;Libellé;Montant');
  assert.equal(lines[1], '01/12/2026;Revenu;Sans catégorie;Salaire;2150,00');
  assert.equal(lines[2], '02/12/2026;Dépense;"Courses; ""bio""";"\'=HYPERLINK(""http://x"")";-12,50');
  // aller-retour : l'export se réimporte à l'identique
  const r = run(csv);
  assert.deepEqual(r.txs.map((t) => [t.d, t.a, t.t]), [['2026-12-01', 215000, 'i'], ['2026-12-02', 1250, 'x']]);
});
