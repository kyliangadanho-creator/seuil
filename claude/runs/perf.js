// Gros volume : 3 ans d'opérations (≈ 6 500) dans un espace réel local ; temps d'affichage de chaque onglet.
const { open } = require('../lib/harness.js');
(async () => {
  const t = await open({});
  const { page, errors } = t;
  const res = await page.evaluate(async () => {
    const s = window.Seuil;
    s.session.create(s.starterConfig({ cur: 'EUR', income: 240000, budget: 190000, cats: s.STARTER_CATS.map((c) => Object.assign({ on: true, lim: c.share ? Math.round(240000 * c.share) : 0 }, c)) }));
    await new Promise((r) => setTimeout(r, 300));
    const st = s.session.getState();
    const cats = st.data.catList.filter((c) => c.t === 'x');
    const inc = st.data.catList.find((c) => c.t === 'i');
    const txs = [];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let d = s.addDays(s.today(), -3 * 365);
    while (d <= s.today()) {
      const n = 3 + Math.floor(rnd() * 6);
      for (let i = 0; i < n; i++) { const c = cats[Math.floor(rnd() * cats.length)]; txs.push({ a: 200 + Math.floor(rnd() * 6000), t: 'x', c: c.id, d, n: 'Achat ' + Math.floor(rnd() * 400) }); }
      if (d.slice(8) === '28') txs.push({ a: 240000, t: 'i', c: inc.id, d, n: 'Salaire' });
      d = s.addDays(d, 1);
    }
    const t0 = performance.now();
    st.store.importTxs(txs);
    const t1 = performance.now();
    await st.store.settle(8000);
    const t2 = performance.now();
    return { count: txs.length, importMs: Math.round(t1 - t0), settleMs: Math.round(t2 - t1), bytes: JSON.stringify(localStorage).length };
  });
  const times = {};
  for (const r of ['accueil', 'operations', 'budgets', 'bilan', 'reglages', 'accueil']) {
    times[r] = await page.evaluate(async (route) => {
      const t0 = performance.now();
      window.Seuil.go(route);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Math.round(performance.now() - t0);
    }, r);
    await page.waitForTimeout(300);
  }
  const yearMs = await page.evaluate(async () => { window.Seuil.go('bilan'); await new Promise((r) => setTimeout(r, 200)); const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Année'); const t0 = performance.now(); b.click(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - t0); });
  const addMs = await page.evaluate(async () => { const s = window.Seuil; const st = s.session.getState(); const c = st.data.catList.find((x) => x.t === 'x'); const t0 = performance.now(); st.store.saveTx({ a: 1234, t: 'x', c: c.id, d: s.today(), n: 'Test' }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - t0); });
  console.log(JSON.stringify({ res, times, yearMs, addMs, errors }));
  await t.full('90-volume-accueil');
  await t.close();
})().catch((e) => { console.error(e); process.exit(1); });
