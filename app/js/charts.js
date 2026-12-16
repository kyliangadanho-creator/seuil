/* Seuil — charts.js
 * Graphiques en SVG et HTML. Règles : une seule échelle par graphique, traits fins,
 * la couleur porte l'identité d'une série (jamais le texte), une infobulle au survol
 * ou au doigt, et un tableau jumeau pour chaque graphique.
 */
(function (S) {
  'use strict';
  const { useState, useRef, useLayoutEffect } = window.preactHooks;
  const html = S.html;
  const { Icon } = S;

  // Graduations « rondes » : 0, 500, 1 000…
  function niceTicks(maxCents, count) {
    const max = Math.max(1, maxCents / 100);
    const rough = max / count;
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const n = rough / pow;
    const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
    const top = Math.ceil(max / step - 1e-9) * step;
    const ticks = [];
    for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 100));
    return { top: Math.round(top * 100), ticks };
  }
  S.niceTicks = niceTicks;

  // Infobulle, maintenue dans les limites du graphique.
  function Tip(p) {
    const ref = useRef(null);
    useLayoutEffect(() => {
      const el = ref.current;
      if (!el || !p.at) return;
      const w = el.offsetWidth;
      const left = S.clamp(p.at.x - w / 2, 0, Math.max(0, p.width - w));
      el.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(p.at.y) + 'px)';
    });
    return html`
      <div class=${'tip' + (p.at ? ' on' : '')} ref=${ref} role="status">
        ${p.at &&
        html`<div class="tip-title">${p.at.title}</div>
          ${p.at.rows.map(
            (r, i) => html`<div class="tip-row" key=${i}>${r.color && html`<i class=${'swatch ' + (r.shape || '')} style=${'background:' + r.color}></i>`}<span>${r.label}</span><b>${r.value}</b></div>`
          )}`}
      </div>
    `;
  }

  function Legend(p) {
    return html`<div class="legend">${p.items.map((it) => html`<span class="legend-item" key=${it.label}><i class=${'swatch ' + (it.shape || '')} style=${'background:' + it.color}></i>${it.label}</span>`)}</div>`;
  }

  // Cadre commun : titre, phrase-clé, légende, bascule vers le tableau des mêmes données.
  function ChartCard(p) {
    const [table, setTable] = useState(false);
    return html`
      <section class="card card-pad">
        <div class="chart-hd">
          <div class="chart-hd-main">
            <h3 class="card-title">${p.title}</h3>
            ${p.sub && html`<p class="card-sub">${p.sub}</p>`}
          </div>
          ${p.table &&
          html`<button class="table-btn" aria-pressed=${table ? 'true' : 'false'} onClick=${() => setTable(!table)}><${Icon} name=${table ? 'chart' : 'table'} size=${15} />${table ? 'Graphique' : 'Tableau'}</button>`}
        </div>
        ${table
          ? html`<div class="table-scroll" style=${p.table.rows.length > 9 ? 'max-height:260px;overflow-y:auto' : ''}>
              <table class="data-table">
                <thead>
                  <tr>
                    ${p.table.head.map((c, i) => html`<th key=${i} scope="col">${c}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${p.table.rows.map((r, i) => html`<tr key=${i}>${r.map((c, j) => (j === 0 ? html`<th key=${j} scope="row" style="font-weight:500;color:var(--ink);font-size:13px">${c}</th>` : html`<td key=${j}>${c}</td>`))}</tr>`)}
                </tbody>
              </table>
            </div>`
          : html`${p.legend && html`<div style="margin-bottom:10px"><${Legend} items=${p.legend} /></div>`}${p.children}`}
        ${p.footer || null}
      </section>
    `;
  }

  const linePath = (pts) => pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');

  /* ---------- Rythme du mois : dépenses cumulées, mois précédent, plafond, projection ---------- */
  function PaceChart(p) {
    const ref = useRef(null);
    const W = S.useSize(ref);
    const [hover, setHover] = useState(null);
    const H = 178;
    const top = 16;
    const bottom = 22;
    const plotH = H - top - bottom;
    const n = p.days;
    const di = p.dayIndex;
    const last = p.cum[p.cum.length - 1] || 0;
    const prevLast = p.prevCum ? p.prevCum[p.prevCum.length - 1] : 0;
    const scale = niceTicks(Math.max(p.cap || 0, p.projected || 0, last, prevLast, 1000) * 1.06, 3);
    const x = (i) => 2 + (i / Math.max(1, n - 1)) * (W - 4);
    const y = (v) => top + plotH - (v / scale.top) * plotH;
    const proj = p.projected != null && di < n - 1 ? p.projected : null;
    const valueAt = (i) => (i <= di ? p.cum[i] : proj != null ? last + ((proj - last) * (i - di)) / (n - 1 - di) : null);
    const prevAt = (i) => (p.prevCum ? p.prevCum[Math.min(i, p.prevCum.length - 1)] : null);

    const pick = (e) => {
      const r = ref.current.getBoundingClientRect();
      setHover(S.clamp(Math.round(((e.clientX - r.left - 2) / Math.max(1, W - 4)) * (n - 1)), 0, n - 1));
    };
    const onKey = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      setHover((i) => S.clamp((i == null ? di : i) + (e.key === 'ArrowRight' ? 1 : -1), 0, n - 1));
    };

    let body = null;
    let at = null;
    if (W > 0) {
      const cur = p.cum.map((v, i) => [x(i), y(v)]);
      const area = cur.length ? linePath(cur) + ' L' + x(cur.length - 1).toFixed(1) + ',' + y(0) + ' L' + x(0).toFixed(1) + ',' + y(0) + ' Z' : '';
      const prev = p.prevCum ? p.prevCum.slice(0, n).map((v, i) => [x(i), y(v)]) : null;
      const capY = p.cap ? y(p.cap) : null;
      const xTicks = [];
      for (let d = 0; d < n; d += 7) xTicks.push(d);
      if (n - 1 - xTicks[xTicks.length - 1] >= 3) xTicks.push(n - 1);
      body = html`
        <svg width=${W} height=${H} role="img" aria-label=${p.label} tabindex="0" onPointerMove=${pick} onPointerDown=${pick} onPointerLeave=${() => setHover(null)} onBlur=${() => setHover(null)} onKeyDown=${onKey}>
          ${scale.ticks.map((t) => html`<line key=${'g' + t} class=${t === 0 ? 'axis' : 'grid'} x1="0" x2=${W} y1=${Math.round(y(t)) + 0.5} y2=${Math.round(y(t)) + 0.5} />`)}
          ${scale.ticks.filter((t) => t > 0 && !(capY != null && Math.abs(y(t) - capY) < 13)).map((t) => html`<text key=${'t' + t} class="halo" x="0" y=${y(t) - 4}>${S.moneyCompact(t)}</text>`)}
          ${xTicks.map((d) => html`<text key=${'x' + d} x=${x(d)} y=${H - 5} text-anchor=${d === 0 ? 'start' : d === n - 1 ? 'end' : 'middle'}>${d + 1}</text>`)}
          ${prev && html`<path d=${linePath(prev)} fill="none" stroke="var(--series-muted)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />`}
          ${area && html`<path d=${area} fill="var(--series-1)" opacity="0.1" />`}
          ${capY != null &&
          html`<line class="ref" x1="0" x2=${W} y1=${capY} y2=${capY} />
            <text class="ref-label halo" x="0" y=${capY - 5}>Plafond ${S.money(p.cap, { cents: 'auto' })}</text>`}
          ${proj != null && html`<line x1=${x(di)} y1=${y(last)} x2=${x(n - 1)} y2=${y(proj)} stroke="var(--series-1)" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round" />`}
          ${cur.length > 1 && html`<path d=${linePath(cur)} fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />`}
          ${hover != null && html`<line class="cursor" x1=${x(hover)} x2=${x(hover)} y1=${top - 6} y2=${y(0)} />`}
          ${hover != null && prev && hover < prev.length && html`<circle class="dot" cx=${x(hover)} cy=${y(prevAt(hover))} r="4" fill="var(--series-muted)" />`}
          ${hover != null && hover !== di && valueAt(hover) != null && html`<circle class="dot" cx=${x(hover)} cy=${y(valueAt(hover))} r="4" fill="var(--series-1)" />`}
          <circle class="dot" cx=${x(di)} cy=${y(last)} r="5" fill="var(--series-1)" />
        </svg>
      `;
      if (hover != null) {
        const date = p.ym + '-' + (hover + 1 < 10 ? '0' : '') + (hover + 1);
        const rows = [];
        const v = valueAt(hover);
        if (v != null) rows.push(hover <= di ? { color: 'var(--series-1)', shape: 'line', label: 'Ce mois', value: S.money(v, { cents: 'never' }) } : { color: 'var(--series-1)', shape: 'line', label: 'Projection', value: '≈ ' + S.money(v, { cents: 'never' }) });
        if (p.prevCum) rows.push({ color: 'var(--series-muted)', shape: 'line', label: p.prevLabel, value: S.money(prevAt(hover), { cents: 'never' }) });
        at = { x: x(hover), y: 0, title: S.cap(S.fmtDateLong(date)), rows };
      }
    }
    return html`<div class="chart" ref=${ref} style=${'height:' + H + 'px'}>${body}<${Tip} at=${at} width=${W} /></div>`;
  }

  /* ---------- Colonnes : une ou deux séries par groupe, ligne de référence facultative ---------- */
  const roundedTop = (bx, by, bw, bh, r) => {
    r = Math.min(r, bw / 2, bh);
    return 'M' + bx + ',' + (by + bh) + ' V' + (by + r) + ' Q' + bx + ',' + by + ' ' + (bx + r) + ',' + by + ' H' + (bx + bw - r) + ' Q' + (bx + bw) + ',' + by + ' ' + (bx + bw) + ',' + (by + r) + ' V' + (by + bh) + ' Z';
  };
  function Columns(p) {
    const ref = useRef(null);
    const W = S.useSize(ref);
    const [hover, setHover] = useState(null);
    const H = p.height || 172;
    const top = 16;
    const bottom = 22;
    const plotH = H - top - bottom;
    const n = p.data.length;
    const k = p.series.length;
    let max = p.refLine ? p.refLine.value : 0;
    for (const d of p.data) for (const v of d.values) if (v > max) max = v;
    const scale = niceTicks(Math.max(max, 1000) * 1.02, 3);
    const y = (v) => top + plotH - (v / scale.top) * plotH;
    // Marge de gauche réservée aux graduations : les barres ne passent jamais dessus.
    const refText = p.refLine ? S.money(p.refLine.value, { cents: 'never' }) : '';
    let chars = refText.length * 1.08;
    for (const t of scale.ticks) if (t > 0) chars = Math.max(chars, S.moneyCompact(t).length);
    const gut = Math.ceil(chars * 5.9) + 8;
    let body = null;
    let at = null;
    if (W > 0) {
      const band = (W - gut) / n;
      const bw = Math.max(3, Math.min(24, (band * (k === 1 ? 0.56 : 0.72) - (k - 1) * 2) / k));
      const groupW = bw * k + (k - 1) * 2;
      const widest = p.data.reduce((m, d) => Math.max(m, String(d.label).length), 1);
      const labelEvery = band < widest * 6.5 + 6 ? 2 : 1;
      const refY = p.refLine ? y(p.refLine.value) : null;
      let maxI = -1;
      if (p.labelMax) p.data.forEach((d, i) => (d.values[0] > 0 && (maxI < 0 || d.values[0] > p.data[maxI].values[0]) ? (maxI = i) : 0));
      body = html`
        <svg width=${W} height=${H} role="img" aria-label=${p.label} onPointerLeave=${() => setHover(null)}>
          ${scale.ticks.map((t) => html`<line key=${'g' + t} class=${t === 0 ? 'axis' : 'grid'} x1="0" x2=${W} y1=${Math.round(y(t)) + 0.5} y2=${Math.round(y(t)) + 0.5} />`)}
          ${scale.ticks.filter((t) => t > 0 && !(refY != null && Math.abs(y(t) - refY) < 13)).map((t) => html`<text key=${'t' + t} x="0" y=${y(t) - 4}>${S.moneyCompact(t)}</text>`)}
          ${p.data.map((d, i) => {
            const gx = gut + i * band + (band - groupW) / 2;
            return html`<g key=${i} class=${'bar' + (hover != null && hover !== i ? ' dim' : '') + (p.selected != null && hover == null && p.selected !== i && p.dimOthers ? ' dim' : '')}>
              ${d.values.map((v, j) => (v > 0 ? html`<path key=${j} d=${roundedTop(gx + j * (bw + 2), y(v), bw, Math.max(1, y(0) - y(v)), 4)} fill=${p.series[j].color} />` : null))}
              ${i === maxI && html`<text x=${gx + groupW / 2} y=${y(d.values[0]) - 5} text-anchor="middle" style="fill:var(--ink);font-weight:650">${S.money(d.values[0], { cents: 'never' })}</text>`}
              ${(i % labelEvery === 0 || i === n - 1) && html`<text x=${gut + i * band + band / 2} y=${H - 5} text-anchor="middle" style=${p.selected === i ? 'fill:var(--ink);font-weight:650' : ''}>${d.label}</text>`}
            </g>`;
          })}
          ${refY != null &&
          html`<line class="ref" x1="0" x2=${W} y1=${refY} y2=${refY} />
            <text class="ref-label" x="0" y=${refY - 5}>${refText}</text>`}
          ${p.data.map(
            (d, i) =>
              html`<rect
                key=${'h' + i}
                class="hit"
                x=${gut + i * band}
                y="0"
                width=${band}
                height=${H}
                tabindex="0"
                role="button"
                aria-label=${d.title + ' : ' + d.values.map((v, j) => p.series[j].name + ' ' + S.money(v, { cents: 'never' })).join(', ')}
                onPointerEnter=${() => setHover(i)}
                onPointerDown=${() => setHover(i)}
                onFocus=${() => setHover(i)}
                onBlur=${() => setHover(null)}
                onClick=${() => p.onSelect && p.onSelect(i)}
                onKeyDown=${(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && p.onSelect) {
                    e.preventDefault();
                    p.onSelect(i);
                  }
                }}
              />`
          )}
        </svg>
      `;
      if (hover != null && p.data[hover]) {
        const d = p.data[hover];
        const rows = d.values.map((v, j) => ({ color: p.series[j].color, label: p.series[j].name, value: S.money(v, { cents: 'never' }) }));
        if (d.extra) rows.push(d.extra);
        if (p.refLine) rows.push({ color: 'transparent', shape: 'dash', label: p.refLine.label, value: refText });
        at = { x: gut + hover * band + band / 2, y: 0, title: d.title, rows };
      }
    }
    return html`<div class="chart" ref=${ref} style=${'height:' + H + 'px'}>${body}<${Tip} at=${at} width=${W} /></div>`;
  }

  /* ---------- Barres classées : catégories, une seule teinte, valeurs en clair ---------- */
  function RankBars(p) {
    const max = p.items.reduce((m, it) => Math.max(m, it.total), 0) || 1;
    return html`
      <div>
        ${p.items.map(
          (it) => html`
            <button class="rank" key=${it.id} onClick=${() => p.onPick && p.onPick(it)} aria-label=${it.cat.n + ' : ' + S.money(it.total) + ', ' + S.pct(it.share) + ' — voir le détail'}>
              <div class="rank-top">
                <span aria-hidden="true">${it.cat.e}</span>
                <span class="rank-name">${it.cat.n}</span>
                <span class="rank-val">${S.money(it.total, { cents: 'never' })}</span>
                <span class="rank-share">${S.pct(it.share)}</span>
              </div>
              <div class=${'rank-bar' + (it.muted ? ' muted' : '')} style=${'width:' + Math.max(0.5, (it.total / max) * 100).toFixed(2) + '%'}></div>
            </button>
          `
        )}
      </div>
    `;
  }

  /* ---------- Barre segmentée : les parts d'un tout (3 parts, 3 teintes fixes) ---------- */
  const PART_COLORS = { need: 'var(--series-1)', want: 'var(--series-2)', save: 'var(--series-3)' };
  function SplitBar(p) {
    const parts = p.split.parts;
    return html`
      <div>
        <div class="segbar" role="img" aria-label=${parts.map((q) => q.label + ' ' + S.pct(q.share)).join(', ')}>${parts.map((q) => (q.value > 0 ? html`<i key=${q.key} style=${'flex:' + Math.max(0.005, q.share).toFixed(4) + ' 1 0;background:' + PART_COLORS[q.key]}></i>` : null))}</div>
        <div style="margin-top:10px">
          ${parts.map(
            (q) => html`
              <div class="split-row" key=${q.key}>
                <i class="swatch" style=${'background:' + PART_COLORS[q.key]}></i>
                <span class="name">${q.label}<small>cible ${S.pct(q.target)}</small></span>
                <span class="val">${S.money(q.value, { cents: 'never' })}</span>
                <span class="share">${S.pct(q.share)}</span>
              </div>
            `
          )}
        </div>
      </div>
    `;
  }

  /* ---------- Calendrier de chaleur : intensité des dépenses jour par jour ---------- */
  function Heatmap(p) {
    const [sel, setSel] = useState(null);
    const n = p.daily.length;
    const lead = S.dayOfWeek(S.monthStart(p.ym));
    const today = S.today();
    // Cinq classes par quantiles des jours avec dépenses.
    const nz = p.daily.filter((v) => v > 0).sort((a, b) => a - b);
    const level = (v) => {
      if (!(v > 0)) return 0;
      let rank = 0;
      while (rank < nz.length && nz[rank] < v) rank++;
      return Math.min(5, 1 + Math.floor((rank * 5) / nz.length));
    };
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(null);
    for (let d = 0; d < n; d++) cells.push(d);
    const date = (d) => p.ym + '-' + (d + 1 < 10 ? '0' : '') + (d + 1);
    return html`
      <div>
        <div class="heat">
          ${S.WEEKDAYS_SHORT.map((w, i) => html`<div class="heat-dow" key=${'w' + i} aria-hidden="true">${w}</div>`)}
          ${cells.map((d, i) => {
            if (d == null) return html`<div key=${'e' + i}></div>`;
            const dt = date(d);
            const future = dt > today;
            return html`<button
              key=${dt}
              class=${'heat-cell' + (future ? ' future' : '') + (dt === today ? ' today' : '')}
              data-l=${future ? null : level(p.daily[d])}
              disabled=${future}
              aria-pressed=${sel === d ? 'true' : 'false'}
              aria-label=${S.fmtDateLong(dt) + ' : ' + S.money(p.daily[d], { cents: 'never' })}
              onClick=${() => setSel(sel === d ? null : d)}
            >
              ${d + 1}
            </button>`;
          })}
        </div>
        <div style="display:flex;justify-content:flex-end;margin-top:10px">
          <div class="heat-legend" aria-hidden="true">Moins ${[1, 2, 3, 4, 5].map((l) => html`<i key=${l} style=${'background:var(--seq-' + l + ')'}></i>`)} Plus</div>
        </div>
        <div class="heat-detail" role="status">
          ${sel == null
            ? html`<span class="muted">Touche un jour pour voir le détail.</span>`
            : html`<span style="flex:1;min-width:0"><b>${S.cap(S.fmtDateLong(date(sel)))}</b><br /><span class="muted">${p.daily[sel] > 0 ? S.money(p.daily[sel]) + ' · ' + S.count(p.counts[sel], 'dépense', 'dépenses') : 'Aucune dépense'}</span></span>
                ${p.counts[sel] > 0 && html`<button class="btn btn-secondary btn-sm" onClick=${() => p.onDay(date(sel))}>Voir</button>`}`}
        </div>
      </div>
    `;
  }

  /* ---------- Courbe miniature ---------- */
  function Spark(p) {
    const w = p.width || 64;
    const hgt = p.height || 24;
    const vals = p.values;
    const max = Math.max.apply(null, vals.concat([1]));
    const pts = vals.map((v, i) => [3 + (i / Math.max(1, vals.length - 1)) * (w - 6), hgt - 3 - (v / max) * (hgt - 6)]);
    return html`<svg class="spark" width=${w} height=${hgt} aria-hidden="true">
      <path d=${linePath(pts)} fill="none" stroke="var(--ink-3)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx=${pts[pts.length - 1][0]} cy=${pts[pts.length - 1][1]} r="2.5" fill="var(--ink)" />
    </svg>`;
  }

  Object.assign(S, { ChartCard, PaceChart, Columns, RankBars, SplitBar, Heatmap, Spark, Legend });
})(window.Seuil);
