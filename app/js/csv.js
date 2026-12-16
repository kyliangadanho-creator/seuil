/* Seuil — csv.js
 * Import d'un relevé bancaire (CSV) et export des opérations. Sans DOM.
 */
(function (S) {
  'use strict';

  const norm = (s) =>
    String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  /* ---------- Lecture ---------- */
  function countOutsideQuotes(line, ch) {
    let n = 0;
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') q = !q;
      else if (c === ch && !q) n++;
    }
    return n;
  }

  S.parseCsv = function (text) {
    text = String(text || '').replace(/^﻿/, '');
    const sample = text
      .split(/\r\n|\n|\r/)
      .filter((l) => l.trim())
      .slice(0, 25);
    let delimiter = ';';
    let best = 0;
    for (const cand of [';', '\t', ',', '|']) {
      const counts = sample.map((l) => countOutsideQuotes(l, cand)).sort((a, b) => a - b);
      const median = counts.length ? counts[Math.floor(counts.length / 2)] : 0;
      if (median > best) {
        best = median;
        delimiter = cand;
      }
    }
    const rows = [];
    let row = [];
    let field = '';
    let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else q = false;
        } else field += c;
      } else if (c === '"' && field === '') q = true;
      else if (c === delimiter) {
        row.push(field);
        field = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field);
        field = '';
        if (row.some((v) => v.trim() !== '')) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.some((v) => v.trim() !== '')) rows.push(row);
    return { delimiter, rows: rows.map((r) => r.map((v) => v.trim())) };
  };

  /* ---------- Dates ---------- */
  const pad = (n) => (n < 10 ? '0' : '') + n;
  // Renvoie 'AAAA-MM-JJ' ou null. `order` : 'dmy' (défaut), 'mdy' ou 'ymd'.
  S.parseDateFlexible = function (s, order) {
    s = String(s || '').trim();
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
    let y;
    let mo;
    let d;
    if (m) {
      y = +m[1];
      mo = +m[2];
      d = +m[3];
    } else {
      m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})(?!\d)/.exec(s);
      if (!m) return null;
      d = +m[1];
      mo = +m[2];
      y = +m[3];
      if (order === 'mdy') {
        const t = d;
        d = mo;
        mo = t;
      }
      if (y < 100) y += y < 70 ? 2000 : 1900;
    }
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 1970 && y <= 2100)) return null;
    const out = y + '-' + pad(mo) + '-' + pad(d);
    return S.isYmd(out) ? out : null;
  };
  const looksDate = (s) => /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/. ]\d{1,2}[-/. ](\d{2}|\d{4}))(\D|$)/.test(String(s || '').trim());
  const looksAmount = (s) => {
    s = String(s || '').trim();
    return s !== '' && /\d/.test(s) && /^[-+−(]?\s*[\d\s.,'  ]+\)?\s*(€|eur|chf|usd|\$|£|cad|xof|fcfa|mad|dh)?$/i.test(s) && S.parseAmount(s) !== null;
  };

  /* ---------- Repérage des colonnes ---------- */
  const HEAD = {
    valueDate: /^(date (de )?valeur|value date)/,
    date: /^(date|jour|booking date|transaction date|completed date|started date|posted date)/,
    label: /(libelle|label|description|intitule|objet|motif|detail|merchant|payee|beneficiaire|tiers|communication|nom|name|reference)/,
    debit: /(debit|sortie|paid out|withdrawal|depense|money out)/,
    credit: /(credit|entree|paid in|deposit|recette|money in)/,
    amount: /^(montant|amount|somme|valeur)/,
    category: /(categorie|category)/,
  };

  S.detectCsvMapping = function (rows) {
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const map = { header: -1, date: -1, label: -1, amount: -1, debit: -1, credit: -1, order: 'dmy', width };
    // Ligne d'en-tête : la première, parmi les 20 premières, à nommer au moins deux colonnes connues.
    for (let i = 0; i < Math.min(rows.length, 20); i++) {
      const cells = rows[i].map(norm);
      const found = { date: -1, label: -1, amount: -1, debit: -1, credit: -1 };
      cells.forEach((c, j) => {
        if (!c) return;
        if (HEAD.valueDate.test(c)) return;
        if (found.date < 0 && HEAD.date.test(c)) found.date = j;
        else if (found.debit < 0 && HEAD.debit.test(c)) found.debit = j;
        else if (found.credit < 0 && HEAD.credit.test(c)) found.credit = j;
        else if (found.amount < 0 && HEAD.amount.test(c)) found.amount = j;
        else if (found.label < 0 && HEAD.label.test(c) && !HEAD.category.test(c)) found.label = j;
      });
      const hits = Object.values(found).filter((v) => v >= 0).length;
      if (hits >= 2 && found.date >= 0) {
        Object.assign(map, found, { header: i });
        break;
      }
    }
    const body = rows.slice(map.header + 1, map.header + 201);
    const frac = (j, test) => {
      let ok = 0;
      let n = 0;
      for (const r of body) {
        const v = r[j];
        if (v === undefined || v === '') continue;
        n++;
        if (test(v)) ok++;
      }
      return n ? ok / n : 0;
    };
    const filled = (j) => body.filter((r) => r[j] !== undefined && r[j] !== '').length / Math.max(1, body.length);
    if (map.date < 0) {
      let bestJ = -1;
      let bestF = 0.6;
      for (let j = 0; j < width; j++) {
        const f = frac(j, looksDate) * (filled(j) > 0.5 ? 1 : 0);
        if (f > bestF) {
          bestF = f;
          bestJ = j;
        }
      }
      map.date = bestJ;
    }
    if (map.amount < 0 && map.debit < 0 && map.credit < 0) {
      // Colonne de montants : numérique, et de préférence avec des décimales ou des signes.
      let bestJ = -1;
      let bestScore = 0;
      for (let j = 0; j < width; j++) {
        if (j === map.date) continue;
        const f = frac(j, looksAmount);
        if (f < 0.8 || filled(j) < 0.5) continue;
        const dec = frac(j, (v) => /[.,]\d{1,2}\)?\s*\D*$/.test(v) || /^[-−(]/.test(v));
        const score = f + dec;
        if (score > bestScore) {
          bestScore = score;
          bestJ = j;
        }
      }
      map.amount = bestJ;
    }
    if (map.label < 0) {
      let bestJ = -1;
      let bestLen = 0;
      for (let j = 0; j < width; j++) {
        if (j === map.date || j === map.amount || j === map.debit || j === map.credit) continue;
        if (frac(j, looksAmount) > 0.8 || frac(j, looksDate) > 0.8) continue;
        const len = body.reduce((t, r) => t + (r[j] ? r[j].length : 0), 0) / Math.max(1, body.length);
        if (len > bestLen) {
          bestLen = len;
          bestJ = j;
        }
      }
      map.label = bestJ;
    }
    // Ordre jour/mois : on ne bascule en « mois d'abord » que si les données l'imposent.
    if (map.date >= 0) {
      let firstOver = false;
      let secondOver = false;
      let ymd = 0;
      let n = 0;
      for (const r of body) {
        const v = (r[map.date] || '').trim();
        if (!v) continue;
        n++;
        if (/^\d{4}/.test(v)) {
          ymd++;
          continue;
        }
        const m = /^(\d{1,2})\D(\d{1,2})\D/.exec(v);
        if (!m) continue;
        if (+m[1] > 12) firstOver = true;
        if (+m[2] > 12) secondOver = true;
      }
      map.order = n && ymd / n > 0.5 ? 'ymd' : secondOver && !firstOver ? 'mdy' : 'dmy';
    }
    map.ok = map.date >= 0 && (map.amount >= 0 || map.debit >= 0 || map.credit >= 0);
    return map;
  };

  /* ---------- Lignes → opérations ----------
   * `positiveIs` : sens d'un montant positif dans une colonne unique ('auto', 'x' dépense, 'i' revenu).
   * En 'auto' : s'il existe des montants négatifs, ils sont les dépenses ; sinon tout est dépense.
   */
  S.csvRowsToTxs = function (rows, map, positiveIs) {
    const out = [];
    let skipped = 0;
    const body = rows.slice(map.header + 1);
    let hasNeg = false;
    if (map.amount >= 0) {
      for (const r of body) {
        const v = S.parseAmount(r[map.amount]);
        if (v !== null && v < 0) {
          hasNeg = true;
          break;
        }
      }
    }
    const mode = positiveIs && positiveIs !== 'auto' ? positiveIs : hasNeg ? 'i' : 'x';
    for (const r of body) {
      const d = S.parseDateFlexible(r[map.date], map.order);
      let a = null;
      let t = 'x';
      if (map.amount >= 0) {
        const v = S.parseAmount(r[map.amount]);
        if (v !== null && v !== 0) {
          a = Math.abs(v);
          t = v > 0 ? mode : mode === 'i' ? 'x' : 'i';
        }
      }
      if (a === null && map.debit >= 0) {
        const v = S.parseAmount(r[map.debit]);
        if (v) {
          a = Math.abs(v);
          t = 'x';
        }
      }
      if (a === null && map.credit >= 0) {
        const v = S.parseAmount(r[map.credit]);
        if (v) {
          a = Math.abs(v);
          t = 'i';
        }
      }
      if (!d || a === null || a <= 0 || a > 1e11) {
        skipped++;
        continue;
      }
      const label = map.label >= 0 ? String(r[map.label] || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
      out.push({ d, a, t, n: label });
    }
    return { txs: out, skipped, mode, hasNeg };
  };

  /* ---------- Identifiants stables et doublons ---------- */
  S.hash = function (str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  };
  // Un même fichier importé deux fois donne les mêmes identifiants : rien n'est doublé.
  S.assignImportIds = function (txs) {
    const seen = {};
    for (const tx of txs) {
      const fp = tx.d + '|' + tx.t + '|' + tx.a + '|' + S.normLabel(tx.n);
      const k = (seen[fp] = (seen[fp] || 0) + 1);
      tx.id = 'i_' + S.hash(fp) + S.hash(fp.split('').reverse().join('')).slice(0, 3) + (k > 1 ? '_' + k : '');
    }
    return txs;
  };
  // Opération déjà présente (saisie à la main, par exemple) : même date, même montant, même sens.
  S.findDuplicates = function (txs, index) {
    const have = {};
    for (const tx of index.all) {
      const k = tx.d + '|' + tx.t + '|' + tx.a;
      (have[k] || (have[k] = [])).push(tx);
    }
    for (const tx of txs) {
      const list = have[tx.d + '|' + tx.t + '|' + tx.a];
      tx.dup = !!(list && list.length);
      tx.same = !!(list && list.some((o) => o.id === tx.id));
    }
    return txs;
  };

  /* ---------- Catégorie probable ---------- */
  // Indices par mots-clés, rattachés aux catégories de départ (champ `k`).
  const HINTS = [
    ['logement', /\b(loyer|foncia|edf|engie|totalenergies elec|eau de|veolia|assurance habitation|syndic|charges locatives)\b/],
    ['courses', /\b(carrefour|leclerc|lidl|aldi|auchan|monoprix|intermarche|franprix|casino|super u|hyper u|picard|biocoop|naturalia|marche|boulangerie|primeur|grand frais|colruyt|migros|coop)\b/],
    ['restaurants', /\b(restaurant|resto|mcdo|mcdonald|burger|kfc|deliveroo|uber eats|ubereats|just eat|sushi|pizza|brasserie|cafe|starbucks|bistro|kebab|tacos|boulanger paul|crous)\b/],
    ['transport', /\b(sncf|ratp|navigo|uber|bolt|taxi|essence|carburant|total|esso|shell|bp|peage|vinci autoroute|parking|blablacar|lime|velib|tcl|tisseo|ouigo|trainline|flixbus)\b/],
    ['abonnements', /\b(netflix|spotify|deezer|disney|prime video|amazon prime|canal|youtube premium|apple com bill|icloud|free mobile|free telecom|orange|sfr|bouygues|sosh|red by|basic fit|fitness park|salle de sport|chatgpt|openai|claude|anthropic|google one|microsoft)\b/],
    ['sante', /\b(pharmacie|doctolib|medecin|docteur|dentiste|opticien|mutuelle|laboratoire|hopital|kine)\b/],
    ['loisirs', /\b(cinema|ugc|pathe|gaumont|fnac|steam|playstation|nintendo|xbox|concert|ticketmaster|musee|bowling|bar|pub)\b/],
    ['shopping', /\b(amazon|zalando|zara|h m|uniqlo|shein|vinted|decathlon|ikea|leroy merlin|action|nike|adidas|sephora|apple store|darty|boulanger|aliexpress|temu|asos|kiabi)\b/],
    ['epargne', /\b(livret|epargne|pea|assurance vie|trade republic|boursorama vie|virement epargne|ldds)\b/],
  ];
  const INCOME_HINTS = [['salaire', /\b(salaire|paie|paye|remuneration|virement salaire|net a payer)\b/]];
  S.ruleKey = (label) => S.normLabel(label).replace(/ /g, '_').slice(0, 60);

  S.guessCategory = function (label, type, rules, cats) {
    const key = S.ruleKey(label);
    const want = type === 'i' ? 'i' : 'x';
    if (key && rules && rules[key] && cats[rules[key]] && cats[rules[key]].t === want && !cats[rules[key]].arch) return { id: rules[key], why: 'rule' };
    const text = S.normLabel(label);
    if (text) {
      for (const [k, re] of want === 'i' ? INCOME_HINTS : HINTS) {
        if (!re.test(text)) continue;
        for (const id in cats) if (cats[id].k === k && cats[id].t === want && !cats[id].arch) return { id, why: 'hint' };
      }
    }
    for (const id in cats) if (cats[id].k === (want === 'i' ? 'autres_revenus' : 'autres') && cats[id].t === want && !cats[id].arch) return { id, why: 'default' };
    return { id: '', why: 'none' };
  };

  /* ---------- Export ---------- */
  const cell = (v) => {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise les formules à l'ouverture dans un tableur
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  S.txsToCsv = function (txs, cats) {
    const lines = ['Date;Type;Catégorie;Libellé;Montant'];
    const sorted = txs.slice().sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : (a.ts || 0) - (b.ts || 0)));
    for (const tx of sorted) {
      const amount = ((tx.t === 'i' ? tx.a : -tx.a) / 100).toFixed(2).replace('.', ',');
      lines.push([tx.d.slice(8, 10) + '/' + tx.d.slice(5, 7) + '/' + tx.d.slice(0, 4), tx.t === 'i' ? 'Revenu' : 'Dépense', cell(S.catOf(cats, tx.c).n), cell(tx.n || ''), amount].join(';'));
    }
    return '﻿' + lines.join('\r\n') + '\r\n';
  };
})((typeof window !== 'undefined' ? window : globalThis).Seuil);
