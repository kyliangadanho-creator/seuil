/* Seuil — core.js
 * Espace de noms, dates, montants et petits utilitaires. Aucune dépendance au DOM :
 * ce fichier (comme compute.js, csv.js et demo.js) se teste aussi sous Node.
 */
(function (S) {
  'use strict';

  S.VERSION = '1.0.0';

  /* ---------- Identifiants ---------- */
  const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
  S.uid = function (prefix) {
    let r = '';
    for (let i = 0; i < 6; i++) r += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)];
    return (prefix || '') + Date.now().toString(36) + r;
  };

  /* ---------- Dates : toujours des chaînes locales 'AAAA-MM-JJ' ---------- */
  const pad = (n) => (n < 10 ? '0' : '') + n;
  S.now = () => new Date(); // remplaçable dans les tests
  S.ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  S.today = () => S.ymd(S.now());
  // Midi plutôt que minuit : aucun changement d'heure ne peut faire glisser le jour.
  S.parseYmd = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), 12);
  S.isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && S.ymd(S.parseYmd(s)) === s;
  S.ymOf = (s) => s.slice(0, 7);
  S.addDays = (s, n) => {
    const d = S.parseYmd(s);
    d.setDate(d.getDate() + n);
    return S.ymd(d);
  };
  S.addMonths = (ym, n) => {
    let y = +ym.slice(0, 4);
    let m = +ym.slice(5, 7) - 1 + n;
    y += Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    return y + '-' + pad(m + 1);
  };
  S.daysInMonth = (ym) => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
  S.monthStart = (ym) => ym + '-01';
  S.monthEnd = (ym) => ym + '-' + pad(S.daysInMonth(ym));
  S.dayOfWeek = (s) => (S.parseYmd(s).getDay() + 6) % 7; // 0 = lundi
  S.weekStart = (s) => S.addDays(s, -S.dayOfWeek(s));
  S.diffDays = (a, b) => Math.round((S.parseYmd(b) - S.parseYmd(a)) / 86400000);

  // Période ('w' semaine, 'm' mois, 'y' année) contenant la date de référence.
  S.periodRange = (period, ref) => {
    if (period === 'w') {
      const s = S.weekStart(ref);
      return { start: s, end: S.addDays(s, 6) };
    }
    if (period === 'y') {
      const y = ref.slice(0, 4);
      return { start: y + '-01-01', end: y + '-12-31' };
    }
    const ym = S.ymOf(ref);
    return { start: S.monthStart(ym), end: S.monthEnd(ym) };
  };
  // Une date située dans la n-ième période précédente.
  S.prevPeriodRef = (period, ref, n) => {
    n = n || 1;
    if (period === 'w') return S.addDays(S.weekStart(ref), -7 * n);
    if (period === 'y') return +ref.slice(0, 4) - n + '-06-15';
    return S.addMonths(S.ymOf(ref), -n) + '-15';
  };
  S.PERIOD_LABEL = { w: 'semaine', m: 'mois', y: 'année' };
  S.PERIOD_THIS = { w: 'cette semaine', m: 'ce mois-ci', y: 'cette année' };

  /* ---------- Formats de date ---------- */
  const LOCALE = 'fr-FR';
  const dtfCache = {};
  const dtf = (key, opts) => dtfCache[key] || (dtfCache[key] = new Intl.DateTimeFormat(LOCALE, opts));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  S.cap = cap;

  S.fmtMonth = (ym, withYear) => {
    const d = S.parseYmd(ym + '-15');
    return cap(withYear === false ? dtf('m', { month: 'long' }).format(d) : dtf('my', { month: 'long', year: 'numeric' }).format(d));
  };
  S.fmtMonthShort = (ym) => dtf('ms', { month: 'short' }).format(S.parseYmd(ym + '-15')).replace('.', '');
  // « 15 déc. » — avec l'année si ce n'est pas l'année en cours
  S.fmtDate = (s) => {
    const d = S.parseYmd(s);
    const sameYear = s.slice(0, 4) === S.today().slice(0, 4);
    return sameYear ? dtf('dm', { day: 'numeric', month: 'short' }).format(d) : dtf('dmy', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  };
  // En fin de phrase : « 15 déc. » sans doubler le point.
  S.fmtDateEnd = (s) => S.fmtDate(s).replace(/\.$/, '') + '.';
  // « lundi 15 décembre »
  S.fmtDateLong = (s) => {
    const d = S.parseYmd(s);
    const sameYear = s.slice(0, 4) === S.today().slice(0, 4);
    return sameYear
      ? dtf('wdm', { weekday: 'long', day: 'numeric', month: 'long' }).format(d)
      : dtf('wdmy', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  };
  // Les dates récentes se lisent en relatif, les autres en absolu.
  S.fmtDayRelative = (s) => {
    const t = S.today();
    if (s === t) return "Aujourd'hui";
    if (s === S.addDays(t, -1)) return 'Hier';
    if (s === S.addDays(t, 1)) return 'Demain';
    return cap(S.fmtDateLong(s));
  };
  S.WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  S.WEEKDAYS_SHORT = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

  /* ---------- Devises et montants ----------
   * Les montants sont des entiers en centimes (12,50 € = 1250), y compris pour
   * les devises sans décimales : l'affichage s'adapte, le stockage ne change pas.
   */
  S.CURRENCIES = [
    { code: 'EUR', label: 'Euro', locale: 'fr-FR' },
    { code: 'CHF', label: 'Franc suisse', locale: 'fr-CH' },
    { code: 'CAD', label: 'Dollar canadien', locale: 'fr-CA' },
    { code: 'USD', label: 'Dollar américain', locale: 'fr-FR' },
    { code: 'GBP', label: 'Livre sterling', locale: 'fr-FR' },
    { code: 'XOF', label: 'Franc CFA (BCEAO)', locale: 'fr-FR' },
    { code: 'XAF', label: 'Franc CFA (BEAC)', locale: 'fr-FR' },
    { code: 'MAD', label: 'Dirham marocain', locale: 'fr-FR' },
    { code: 'TND', label: 'Dinar tunisien', locale: 'fr-FR' },
    { code: 'DZD', label: 'Dinar algérien', locale: 'fr-FR' },
  ];
  const NO_DECIMALS = { XOF: 1, XAF: 1, DZD: 1 };

  let cur = null;
  S.setCurrency = function (code) {
    const def = S.CURRENCIES.find((c) => c.code === code) || S.CURRENCIES[0];
    const digits = NO_DECIMALS[def.code] ? 0 : 2;
    const mk = (min, max, extra) => new Intl.NumberFormat(def.locale, Object.assign({ style: 'currency', currency: def.code, minimumFractionDigits: min, maximumFractionDigits: max }, extra || {}));
    cur = {
      code: def.code,
      locale: def.locale,
      digits,
      full: mk(digits, digits),
      whole: mk(0, 0),
      number: new Intl.NumberFormat(def.locale, { minimumFractionDigits: 0, maximumFractionDigits: digits }),
      compact: new Intl.NumberFormat(def.locale, { notation: 'compact', maximumFractionDigits: 1 }),
    };
    cur.symbol = (cur.whole.formatToParts(0).find((p) => p.type === 'currency') || { value: def.code }).value;
    cur.decimal = (cur.full.formatToParts(1.5).find((p) => p.type === 'decimal') || { value: ',' }).value;
    return cur;
  };
  S.currency = () => cur || S.setCurrency('EUR');

  const MINUS = '−'; // vrai signe moins
  const fixMinus = (s) => s.replace(/^-/, MINUS);

  /* money(1250) → « 12,50 € » · options :
   *   sign  : true pour afficher « + » devant un montant positif
   *   cents : 'never' pour arrondir à l'unité, 'auto' pour masquer « ,00 »
   */
  S.money = function (cents, opts) {
    const c = S.currency();
    opts = opts || {};
    if (cents == null || !isFinite(cents)) return '—';
    const v = cents / 100;
    let useWhole = c.digits === 0 || opts.cents === 'never' || (opts.cents === 'auto' && Math.round(cents) % 100 === 0);
    let out = (useWhole ? c.whole : c.full).format(useWhole ? Math.round(v) : v);
    out = fixMinus(out);
    if (opts.sign && cents > 0) out = '+' + out;
    return out;
  };
  // Montant découpé pour l'affichage typographique : partie entière, décimales, symbole.
  S.moneyParts = function (cents, opts) {
    const c = S.currency();
    opts = opts || {};
    const neg = cents < 0;
    const abs = Math.abs(cents) / 100;
    const whole = c.digits === 0 || opts.cents === 'never';
    const parts = (whole ? c.whole : c.full).formatToParts(whole ? Math.round(abs) : abs);
    let int = '';
    let frac = '';
    let symbol = '';
    let symbolFirst = false;
    let seenNumber = false;
    for (const p of parts) {
      if (p.type === 'integer' || p.type === 'group') {
        int += p.value;
        seenNumber = true;
      } else if (p.type === 'fraction') frac = p.value;
      else if (p.type === 'currency') {
        symbol = p.value;
        symbolFirst = !seenNumber;
      }
    }
    return { neg, int, frac, decimal: c.decimal, symbol, symbolFirst, sign: neg ? MINUS : opts.sign && cents > 0 ? '+' : '' };
  };
  // Graduations d'axe : « 1,2 k € »
  S.moneyCompact = function (cents) {
    const c = S.currency();
    const v = cents / 100;
    if (Math.abs(v) < 10000) return fixMinus(c.whole.format(Math.round(v)));
    return fixMinus(c.compact.format(v)) + ' ' + c.symbol;
  };
  S.pct = (ratio, digits) => (ratio == null || !isFinite(ratio) ? '—' : fixMinus((ratio * 100).toFixed(digits || 0).replace('.', ',')) + ' %');
  S.signedPct = (ratio) => (ratio > 0 ? '+' : '') + S.pct(ratio);

  /* Lit un montant saisi ou importé : « 1 234,56 », « -12.5 », « 1.234,56 € », « (45,00) » → centimes.
   * Renvoie null si ce n'est pas un nombre. */
  S.parseAmount = function (input) {
    if (typeof input === 'number') return isFinite(input) ? Math.round(input * 100) : null;
    if (input == null) return null;
    let s = String(input).trim();
    if (!s) return null;
    const neg = /^\(.*\)$/.test(s) || /[-−]/.test(s);
    s = s.replace(/[^0-9.,]/g, '');
    if (!/[0-9]/.test(s)) return null;
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    let decPos = -1;
    if (lastComma >= 0 && lastDot >= 0) decPos = Math.max(lastComma, lastDot);
    else {
      const pos = Math.max(lastComma, lastDot);
      if (pos >= 0) {
        const sep = s[pos];
        const count = s.split(sep).length - 1;
        const after = s.length - pos - 1;
        // « 1.234 » ou « 1,234,567 » : séparateur de milliers ; sinon séparateur décimal
        if (count === 1 && !(after === 3 && pos > 0 && pos <= 3 && sep === '.')) decPos = pos;
        else if (count === 1 && after !== 3) decPos = pos;
      }
    }
    let intPart = decPos >= 0 ? s.slice(0, decPos) : s;
    let fracPart = decPos >= 0 ? s.slice(decPos + 1) : '';
    intPart = intPart.replace(/[.,]/g, '');
    fracPart = fracPart.replace(/[.,]/g, '');
    const v = parseFloat((intPart || '0') + '.' + (fracPart || '0'));
    if (!isFinite(v)) return null;
    const cents = Math.round(v * 100);
    return neg ? -cents : cents;
  };

  /* ---------- Divers ---------- */
  const pluralRules = new Intl.PluralRules('fr');
  S.plural = (n, one, many) => (pluralRules.select(n) === 'one' ? one : many);
  S.count = (n, one, many) => n + ' ' + S.plural(n, one, many);
  S.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  S.sum = (arr, fn) => {
    let t = 0;
    for (let i = 0; i < arr.length; i++) t += fn ? fn(arr[i]) : arr[i];
    return t;
  };
  // Clé de comparaison d'un libellé : minuscules, sans accents ni ponctuation, chiffres longs retirés.
  S.normLabel = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/\b\d{3,}\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  // Fusion à la manière de la base : les objets fusionnent en profondeur, tout le reste remplace.
  S.deepMerge = function (target, patch) {
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch;
    const out = target && typeof target === 'object' && !Array.isArray(target) ? Object.assign({}, target) : {};
    for (const k of Object.keys(patch)) {
      const pv = patch[k];
      out[k] = pv !== null && typeof pv === 'object' && !Array.isArray(pv) ? S.deepMerge(out[k], pv) : pv;
    }
    return out;
  };
  S.isEmptyObject = (o) => !o || Object.keys(o).length === 0;
})((typeof window !== 'undefined' ? window : globalThis).Seuil = (typeof window !== 'undefined' ? window : globalThis).Seuil || {});
