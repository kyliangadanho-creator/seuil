/* Seuil — ui.js
 * Briques d'interface : icônes, boutons, feuilles glissantes, dialogues, notifications,
 * jauges, clavier de saisie, calendrier.
 */
(function (S) {
  'use strict';
  const { h } = window.preact;
  const { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } = window.preactHooks;
  const html = window.htm.bind(h);
  S.html = html;

  /* ---------- Typographie française : espace insécable avant « : ; ? ! % » et dans les guillemets ---------- */
  const TYPO_RE = / ([:;?!%»])/g;
  const frTypo = (s) => (s.indexOf(' ') < 0 ? s : s.replace(TYPO_RE, '\u00a0$1').replace(/« /g, '«\u00a0'));
  const prevVnode = window.preact.options.vnode;
  window.preact.options.vnode = function (vnode) {
    const p = vnode.props;
    if (p && typeof vnode.type === 'string') {
      const c = p.children;
      if (typeof c === 'string') p.children = frTypo(c);
      else if (Array.isArray(c)) for (let i = 0; i < c.length; i++) if (typeof c[i] === 'string') c[i] = frTypo(c[i]);
    }
    if (prevVnode) prevVnode(vnode);
  };

  /* ---------- Icônes (tracé 24 px, couleur du texte) ---------- */
  const ICONS = {
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    shield: 'M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3z',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h.01M14 4v4M8 10v4M16 16v4',
    right: 'M9 6l6 6-6 6',
    left: 'M15 6l-6 6 6 6',
    down: 'M6 9l6 6 6-6',
    x: 'M6 6l12 12M18 6L6 18',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
    calendar: 'M4 9h16M8 3v4M16 3v4M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    alert: 'M12 4l9 16H3L12 4zM12 10v4M12 17.2h.01',
    lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
    stop: 'M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3L8.3 3zM12 8v5M12 16.2h.01',
    repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3',
    download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
    upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
    sparkles: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z',
    table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 7.8h.01',
    pencil: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
    up: 'M7 17L17 7M9 7h8v8',
    dn: 'M7 7l10 10M17 9v8H9',
    flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
    undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    offline: 'M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 3-2.2M19 13a10 10 0 0 0-6-2.9M12 20h.01',
    okcircle: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 12.2l2.4 2.4 4.6-5',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    copy: 'M9 9h10v11H9zM5 15V4h10',
    backspace: 'M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7 6-7zM13 10l4 4M17 10l-4 4',
    target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
    wallet: 'M4 7a2 2 0 0 1 2-2h11v4M4 7v10a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2zM16 14h.01',
    file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0',
    share: 'M12 15V4M8 8l4-4 4 4M7 11H5.5v9h13v-9H17',
    mail: 'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM3.5 7.5l8.5 6 8.5-6',
    eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    eyeoff: 'M4 4l16 16M9.9 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.9 3.7M6.6 7.6A16.5 16.5 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 3.9-.9M10.1 10.3a2.5 2.5 0 0 0 3.5 3.5',
    logout: 'M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M15 16l4-4-4-4M19 12H9',
    key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM10.8 12.2L19 4M16 7l2.5 2.5M13.5 9.5l2 2',
    phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  };
  function Icon(p) {
    const size = p.size || 20;
    return html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${p.stroke || 2} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class=${p.class || null}><path d=${ICONS[p.name] || ICONS.info} /></svg>`;
  }

  /* ---------- Retour haptique (sans effet là où il n'existe pas) ---------- */
  const HAPTICS = { tap: 6, ok: [8, 40, 12], warn: [18, 60, 18], stop: [40, 70, 40, 70, 70] };
  S.haptic = function (kind) {
    try {
      if (navigator.vibrate) navigator.vibrate(HAPTICS[kind] || HAPTICS.tap);
    } catch (e) {
      /* non disponible */
    }
  };
  const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  S.reducedMotion = reducedMotion;

  /* ---------- Crochets ---------- */
  // Abonnement posé dès l'affichage (et non après le premier dessin) : aucun changement ne peut être manqué.
  function useSource(src) {
    const [, force] = useState(0);
    useLayoutEffect(() => src.subscribe(() => force((n) => (n + 1) % 1e9)), [src]);
    return src.getState();
  }
  // Monte l'élément fermé, force un calcul de style, puis l'ouvre : la transition part toujours.
  function usePresence(open, ms) {
    const [mounted, setMounted] = useState(open);
    const [shown, setShown] = useState(false);
    const ref = useRef(null);
    useLayoutEffect(() => {
      if (open) {
        if (!mounted) setMounted(true);
        else {
          if (ref.current) void ref.current.offsetHeight;
          setShown(true);
        }
        return undefined;
      }
      setShown(false);
      const t = setTimeout(() => setMounted(false), ms);
      return () => clearTimeout(t);
    }, [open, mounted]);
    return [mounted, shown, ref];
  }
  function useSize(ref) {
    const [w, setW] = useState(0);
    useLayoutEffect(() => {
      const el = ref.current;
      if (!el) return undefined;
      const measure = () => {
        const next = Math.floor(el.getBoundingClientRect().width);
        setW((prev) => (prev === next ? prev : next));
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);
    return w;
  }
  // Nombre qui glisse vers sa nouvelle valeur (court, interruptible, coupé si mouvement réduit).
  function useTween(value, ms) {
    const [shown, setShown] = useState(value);
    const from = useRef(value);
    useEffect(() => {
      if (value == null || from.current == null || reducedMotion() || from.current === value) {
        from.current = value;
        setShown(value);
        return undefined;
      }
      const a = from.current;
      const t0 = performance.now();
      let raf;
      const step = (t) => {
        const k = Math.min(1, (t - t0) / (ms || 450));
        const e = 1 - Math.pow(1 - k, 4);
        const v = Math.round(a + (value - a) * e);
        from.current = v;
        setShown(v);
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      return () => cancelAnimationFrame(raf);
    }, [value]);
    return shown;
  }

  /* ---------- Feuilles et dialogues : une pile gérée au sommet de l'app ---------- */
  const stack = { list: [], subs: new Set(), seq: 0 };
  const emitStack = () => stack.subs.forEach((fn) => fn());
  S.openSheet = function (component, props) {
    const id = ++stack.seq;
    stack.list = stack.list.concat({ id, component, props: props || {}, open: true, opener: document.activeElement });
    emitStack();
    return id;
  };
  S.closeSheet = function (id) {
    const entry = stack.list.find((e) => e.id === id);
    if (!entry || !entry.open) return;
    stack.list = stack.list.map((e) => (e.id === id ? Object.assign({}, e, { open: false }) : e));
    emitStack();
    setTimeout(() => {
      stack.list = stack.list.filter((e) => e.id !== id);
      emitStack();
    }, 540);
    const opener = entry.opener;
    if (opener && opener.focus && document.contains(opener)) {
      try {
        opener.focus({ preventScroll: true });
      } catch (e) {
        /* élément retiré entre-temps */
      }
    }
  };
  S.closeAllSheets = () => stack.list.filter((e) => e.open).forEach((e) => S.closeSheet(e.id));
  S.sheetsOpen = () => stack.list.some((e) => e.open);

  function SheetHost() {
    const [, force] = useState(0);
    useLayoutEffect(() => {
      const fn = () => force((n) => n + 1);
      stack.subs.add(fn);
      return () => stack.subs.delete(fn);
    }, []);
    const openOnes = stack.list.filter((e) => e.open);
    const top = openOnes[openOnes.length - 1];
    useEffect(() => {
      const shell = document.querySelector('.shell');
      if (shell) shell.inert = !!top;
      if (!top) return undefined;
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          S.closeSheet(top.id);
        }
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }, [top && top.id]);
    return stack.list.map((e) => h(e.component, Object.assign({ key: e.id, open: e.open, isTop: !top || e.id === top.id, onClose: () => S.closeSheet(e.id) }, e.props)));
  }

  const rubber = (over, dim, c) => (over * dim * c) / (dim + c * over);

  function Sheet(p) {
    const [mounted, shown, rootRef] = usePresence(p.open, 520);
    const sheetRef = useRef(null);
    const backRef = useRef(null);
    const drag = useRef(null);
    useEffect(() => {
      if (shown && sheetRef.current && !sheetRef.current.contains(document.activeElement)) sheetRef.current.focus({ preventScroll: true });
    }, [shown]);
    useEffect(() => {
      if (rootRef.current) rootRef.current.inert = !p.isTop || !p.open;
    }, [p.isTop, p.open, mounted]);

    // Glisser pour fermer : suivi 1:1 du doigt, écrit directement dans le style, sans état.
    const onDown = (e) => {
      if (p.locked || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (e.target.closest('button, input, a, textarea, select')) return;
      drag.current = { id: e.pointerId, y0: e.clientY, h: sheetRef.current.offsetHeight, moved: false, pts: [{ y: e.clientY, t: e.timeStamp }] };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch (err) {
        /* pointeur déjà relâché */
      }
    };
    const onMove = (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      let dy = e.clientY - d.y0;
      if (!d.moved) {
        if (Math.abs(dy) < 4) return;
        d.moved = true;
        rootRef.current.classList.add('dragging');
      }
      if (dy < 0) dy = -rubber(-dy, d.h, 0.3);
      sheetRef.current.style.transform = 'translateY(' + dy + 'px)';
      backRef.current.style.opacity = String(S.clamp(1 - Math.max(0, dy) / d.h, 0, 1));
      d.pts.push({ y: e.clientY, t: e.timeStamp });
      if (d.pts.length > 6) d.pts.shift();
    };
    const onUp = (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      if (!d.moved) return;
      const dy = e.clientY - d.y0;
      const a = d.pts[0];
      const b = d.pts[d.pts.length - 1];
      const v = b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0;
      const close = e.type !== 'pointercancel' && (dy > d.h * 0.28 || (v > 0.45 && dy > 12));
      rootRef.current.classList.remove('dragging');
      backRef.current.style.opacity = '';
      if (close) {
        sheetRef.current.style.transform = 'translateY(100%)';
        p.onClose();
      } else sheetRef.current.style.transform = '';
    };
    const dragProps = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp };

    if (!mounted) return null;
    return html`
      <div class="sheet-root" data-state=${shown ? 'open' : 'closed'} ref=${rootRef}>
        <div class="sheet-backdrop" ref=${backRef} onClick=${p.locked ? null : p.onClose}></div>
        <div class="sheet-wrap">
          <div class=${'sheet' + (p.full ? ' full' : '')} role="dialog" aria-modal="true" aria-label=${p.label || p.title} tabindex="-1" ref=${sheetRef}>
            <div class="sheet-grab" ...${dragProps}><span></span></div>
            ${p.title &&
            html`<div class="sheet-hd" ...${dragProps}>
              <h2 class="sheet-title">${p.title}</h2>
              ${p.headerEnd || null}
              ${!p.locked && html`<button class="icon-btn" aria-label="Fermer" onClick=${p.onClose}><${Icon} name="x" /></button>`}
            </div>`}
            ${p.top || null}
            <div class="sheet-body" ref=${p.bodyRef || null}>${p.children}</div>
            ${p.footer && html`<div class="sheet-ft">${p.footer}</div>`}
          </div>
        </div>
      </div>
    `;
  }

  // Confirmation : boîte centrée. Renvoie une promesse (vrai si confirmé).
  function ConfirmDialog(p) {
    const [mounted, shown, rootRef] = usePresence(p.open, 220);
    const boxRef = useRef(null);
    useEffect(() => {
      if (shown && boxRef.current) boxRef.current.focus({ preventScroll: true });
    }, [shown]);
    if (!mounted) return null;
    const done = (v) => {
      p.resolve(v);
      p.onClose();
    };
    return html`
      <div class="dialog-root" data-state=${shown ? 'open' : 'closed'} ref=${rootRef}>
        <div class="sheet-backdrop" onClick=${() => done(false)}></div>
        <div class="dialog" role="alertdialog" aria-modal="true" aria-label=${p.title} tabindex="-1" ref=${boxRef}>
          <h2 class="dialog-title">${p.title}</h2>
          ${p.text && html`<p class="dialog-text">${p.text}</p>`}
          <div class="dialog-actions">
            <button class="btn btn-secondary" onClick=${() => done(false)}>${p.cancelLabel || 'Annuler'}</button>
            ${p.hold
              ? html`<${HoldButton} class=${'btn ' + (p.danger ? 'btn-crit' : 'btn-primary')} label=${p.confirmLabel || 'Confirmer'} onConfirm=${() => done(true)} />`
              : html`<button class=${'btn ' + (p.danger ? 'btn-crit' : 'btn-primary')} onClick=${() => done(true)}>${p.confirmLabel || 'Confirmer'}</button>`}
          </div>
        </div>
      </div>
    `;
  }
  S.confirm = function (opts) {
    return new Promise((resolve) => {
      let settled = false;
      const once = (v) => {
        if (!settled) {
          settled = true;
          resolve(v);
        }
      };
      const id = S.openSheet(ConfirmDialog, Object.assign({}, opts, { resolve: once }));
      // Fermé par Échap : compte comme un refus.
      const unsub = () => {
        const entry = stack.list.find((e) => e.id === id);
        if (!entry || !entry.open) {
          once(false);
          stack.subs.delete(unsub);
        }
      };
      stack.subs.add(unsub);
    });
  };

  /* ---------- Notifications ---------- */
  const toasts = { list: [], subs: new Set(), seq: 0 };
  const emitToasts = () => toasts.subs.forEach((fn) => fn());
  S.toast = function (t) {
    const id = ++toasts.seq;
    const item = Object.assign({ id, open: true, duration: t.action ? 6000 : 3600 }, typeof t === 'string' ? { title: t } : t);
    toasts.list = toasts.list.concat(item).slice(-4);
    emitToasts();
    item.timer = setTimeout(() => S.dismissToast(id), item.duration);
    return id;
  };
  S.dismissToast = function (id) {
    const item = toasts.list.find((t) => t.id === id);
    if (!item || !item.open) return;
    clearTimeout(item.timer);
    item.open = false;
    emitToasts();
    setTimeout(() => {
      toasts.list = toasts.list.filter((t) => t.id !== id);
      emitToasts();
    }, 260);
  };

  function ToastItem(p) {
    const t = p.toast;
    const [shown, setShown] = useState(false);
    const ref = useRef(null);
    const drag = useRef(null);
    useLayoutEffect(() => {
      if (ref.current) void ref.current.offsetHeight;
      setShown(true);
    }, []);
    const onDown = (e) => {
      if (drag.current || e.target.closest('button')) return;
      drag.current = { id: e.pointerId, y0: e.clientY, t0: e.timeStamp, moved: false };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch (err) {
        /* pointeur déjà relâché */
      }
    };
    // `dir` : sens de sortie (vers le bas en bas d'écran, vers le haut en haut d'écran).
    const dir = p.top ? -1 : 1;
    const onMove = (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      let along = (e.clientY - d.y0) * dir;
      if (!d.moved && Math.abs(along) < 4) return;
      d.moved = true;
      if (along < 0) along = -rubber(-along, 60, 0.4);
      ref.current.classList.add('dragging');
      ref.current.style.transform = 'translateY(' + along * dir + 'px)';
    };
    const onUp = (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      if (!d.moved) return;
      const along = (e.clientY - d.y0) * dir;
      const v = along / Math.max(1, e.timeStamp - d.t0);
      ref.current.classList.remove('dragging');
      ref.current.style.transform = '';
      if (e.type !== 'pointercancel' && (along > 28 || v > 0.3)) S.dismissToast(t.id);
    };
    const state = t.open && shown ? 'open' : 'closed';
    return html`
      <div class="toast" role="status" data-state=${state} data-back=${p.index > 0 ? 'true' : 'false'} style=${'--i:' + p.index} ref=${ref} onPointerDown=${onDown} onPointerMove=${onMove} onPointerUp=${onUp} onPointerCancel=${onUp}>
        ${t.icon && html`<span class=${'toast-icon ' + (t.kind || '')}><${Icon} name=${t.icon} size=${20} /></span>`}
        <div class="toast-main">
          <div><b>${t.title}</b></div>
          ${t.sub && html`<div class="toast-sub">${t.sub}</div>`}
        </div>
        ${t.action &&
        html`<button
          class="toast-btn"
          onClick=${() => {
            S.dismissToast(t.id);
            t.action.run();
          }}
        >
          ${t.action.label}
        </button>`}
      </div>
    `;
  }
  function Toaster() {
    const [, force] = useState(0);
    useLayoutEffect(() => {
      const fn = () => force((n) => n + 1);
      toasts.subs.add(fn);
      stack.subs.add(fn);
      return () => {
        toasts.subs.delete(fn);
        stack.subs.delete(fn);
      };
    }, []);
    // Tant qu'une feuille est ouverte, les notifications s'affichent en haut : elles ne masquent
    // ni la saisie ni les boutons.
    // À l'ouverture d'une feuille, seules remontent les notifications qui comptent encore (alertes,
    // « Annuler ») ; les simples confirmations déjà affichées s'effacent sur place.
    const sheetOpen = stack.list.some((e) => e.open);
    const keeps = (t) => !!t.action || t.kind === 'crit' || t.kind === 'warn';
    for (const t of toasts.list) if (t.top === undefined || (sheetOpen && !t.top && keeps(t))) t.top = sheetOpen;
    const wasOpen = useRef(false);
    useEffect(() => {
      if (sheetOpen && !wasOpen.current) for (const t of toasts.list.slice()) if (t.open && !t.top && !keeps(t)) S.dismissToast(t.id);
      wasOpen.current = sheetOpen;
    }, [sheetOpen]);
    const group = (top) => {
      const list = toasts.list.filter((t) => t.top === top);
      const n = list.length;
      return html`<div class=${'toaster' + (top ? ' top' : '')} aria-live="polite">${list.map((t, i) => html`<${ToastItem} key=${t.id} toast=${t} top=${top} index=${Math.min(2, n - 1 - i)} />`)}</div>`;
    };
    return html`${group(false)}${group(true)}`;
  }

  /* ---------- Petits composants ---------- */
  function Segmented(p) {
    const i = Math.max(0, p.options.findIndex((o) => o.value === p.value));
    return html`
      <div class="seg" role="tablist" aria-label=${p.label} style=${'--n:' + p.options.length + ';--i:' + i}>
        ${p.options.map((o) => html`<button key=${o.value} class="seg-opt" role="tab" aria-selected=${o.value === p.value ? 'true' : 'false'} onClick=${() => o.value !== p.value && p.onChange(o.value)}>${o.label}</button>`)}
        <div class="seg-active" aria-hidden="true">${p.options.map((o) => html`<span key=${o.value}>${o.label}</span>`)}</div>
      </div>
    `;
  }
  function Switch(p) {
    return html`<button class="switch" role="switch" aria-checked=${p.checked ? 'true' : 'false'} aria-label=${p.label} onClick=${() => p.onChange(!p.checked)}></button>`;
  }
  const PILL = { ok: ['pill-ok', 'check', 'OK'], warn: ['pill-warn', 'alert', 'Attention'], stop: ['pill-stop', 'lock', 'STOP'] };
  function Pill(p) {
    const def = PILL[p.state];
    if (!def) return null;
    return html`<span class=${'pill ' + def[0]}><${Icon} name=${def[1]} size=${13} stroke=${2.4} />${p.label || def[2]}</span>`;
  }
  /* Jauge : `ratio` 0..1+, repère du seuil d'alerte, repère « rythme régulier à ce jour ». */
  function Meter(p) {
    const v = S.clamp(p.ratio || 0, 0, 1);
    return html`
      <div class=${'meter-wrap' + (p.large ? ' meter-lg' : '')}>
        <div class="meter" data-state=${p.state || 'ok'} role="img" aria-label=${p.label || S.pct(p.ratio || 0)}>
          <div class="meter-fill" style=${'--v:' + v.toFixed(4)}></div>
          ${p.alert > 0 && p.alert < 1 && html`<i class="meter-tick" style=${'left:' + (p.alert * 100).toFixed(2) + '%'}></i>`}
        </div>
        ${p.pace > 0 && p.pace < 1 && html`<i class="meter-pace" style=${'left:' + (p.pace * 100).toFixed(2) + '%'}></i>`}
      </div>
    `;
  }
  function Hero(p) {
    const shown = useTween(p.cents, 500);
    const parts = S.moneyParts(shown == null ? 0 : shown, { cents: p.whole ? 'never' : undefined });
    const cur = html`<span class=${'cur' + (parts.symbolFirst ? ' first' : '')}>${parts.symbol}</span>`;
    return html`
      <div>
        <div class="hero-label">${p.label}</div>
        <div class=${'hero-num' + (p.cents < 0 ? ' neg' : '')} aria-label=${S.money(p.cents)}>
          <span aria-hidden="true">${parts.sign}</span>${parts.symbolFirst && cur}<span aria-hidden="true">${parts.int}</span>${parts.frac && html`<span class="dec" aria-hidden="true">${parts.decimal}${parts.frac}</span>`}${!parts.symbolFirst && cur}
        </div>
        ${p.children}
      </div>
    `;
  }
  function Empty(p) {
    return html`
      <div class="empty">
        <div class="empty-icon">${p.emoji || html`<${Icon} name=${p.icon || 'info'} size=${24} />`}</div>
        <div class="empty-title">${p.title}</div>
        ${p.text && html`<div class="empty-text">${p.text}</div>`} ${p.children}
      </div>
    `;
  }

  /* Maintenir pour confirmer : un geste délibéré pour un choix qui compte. */
  function HoldButton(p) {
    const ms = p.ms || 1600;
    const [holding, setHolding] = useState(false);
    const timer = useRef(null);
    const start = (e) => {
      if (p.disabled || timer.current) return;
      if (e && e.type === 'keydown' && e.key !== ' ' && e.key !== 'Enter') return;
      if (e && e.type === 'keydown') {
        if (e.repeat) return;
        e.preventDefault();
      }
      setHolding(true);
      S.haptic('tap');
      timer.current = setTimeout(() => {
        timer.current = null;
        setHolding(false);
        p.onConfirm();
      }, ms);
    };
    const cancel = () => {
      if (!timer.current) return;
      clearTimeout(timer.current);
      timer.current = null;
      setHolding(false);
    };
    useEffect(() => cancel, []);
    return html`
      <button
        type="button"
        class=${(p.class || 'btn btn-crit') + ' hold' + (holding ? ' holding' : '')}
        style=${'--hold-ms:' + ms + 'ms'}
        disabled=${p.disabled}
        aria-label=${p.label + ' — maintenir appuyé'}
        onPointerDown=${start}
        onPointerUp=${cancel}
        onPointerLeave=${cancel}
        onPointerCancel=${cancel}
        onKeyDown=${start}
        onKeyUp=${cancel}
        onBlur=${cancel}
        onContextMenu=${(e) => e.preventDefault()}
      >
        ${p.icon && html`<${Icon} name=${p.icon} size=${18} />`}<span>${p.label}</span>
        <span class="hold-fill" aria-hidden="true">${p.icon && html`<${Icon} name=${p.icon} size=${18} />`}<span>${p.label}</span></span>
      </button>
    `;
  }

  /* Clavier numérique : la touche répond dès l'appui. */
  function Keypad(p) {
    const press = (k) => (e) => {
      if (e.type === 'click' && e.detail !== 0) return; // déjà traité à l'appui
      if (e.type === 'pointerdown' && e.pointerType === 'mouse' && e.button !== 0) return;
      p.onKey(k);
    };
    const key = (k, label, aria, disabled) => html`<button type="button" class=${'key' + (k === 'del' ? ' ghost' : '')} aria-label=${aria || null} disabled=${disabled || false} onPointerDown=${press(k)} onClick=${press(k)}>${label}</button>`;
    return html`
      <div class="keypad" role="group" aria-label="Clavier numérique">
        ${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => key(k, k))} ${key('.', p.decimal, 'virgule', p.noDecimal)} ${key('0', '0')} ${key('del', html`<${Icon} name="backspace" size=${24} />`, 'Effacer')}
      </div>
    `;
  }
  // Saisie d'un montant au clavier maison : chaîne « 12.5 » → centimes.
  S.amountKey = function (raw, k, digits) {
    if (k === 'del') return raw.slice(0, -1);
    if (k === '.') {
      if (!digits || raw.indexOf('.') >= 0) return null;
      return (raw || '0') + '.';
    }
    const dot = raw.indexOf('.');
    if (dot >= 0) {
      if (raw.length - dot - 1 >= digits) return null;
      return raw + k;
    }
    if (raw === '0') return k === '0' ? null : k;
    if (raw.length >= 9) return null;
    return raw + k;
  };
  S.rawToCents = (raw) => (raw ? Math.round(parseFloat(raw) * 100) : 0);
  S.centsToRaw = (cents) => {
    if (!cents) return '';
    const s = (cents / 100).toFixed(2);
    return s.replace(/\.?0+$/, '');
  };
  S.formatRaw = function (raw) {
    const c = S.currency();
    if (!raw) return '0';
    const dot = raw.indexOf('.');
    const int = dot >= 0 ? raw.slice(0, dot) : raw;
    const grouped = c.number.format(parseInt(int || '0', 10));
    return dot >= 0 ? grouped + c.decimal + raw.slice(dot + 1) : grouped;
  };

  // Champ de montant classique (formulaires peu fréquents).
  function MoneyInput(p) {
    const [text, setText] = useState(p.value ? S.currency().number.format(p.value / 100) : '');
    const last = useRef(p.value || 0);
    useEffect(() => {
      if ((p.value || 0) !== last.current) {
        last.current = p.value || 0;
        setText(p.value ? S.currency().number.format(p.value / 100) : '');
      }
    }, [p.value]);
    return html`
      <div class="input-affix">
        <input
          class="input num"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          enterkeyhint="done"
          id=${p.id}
          placeholder=${p.placeholder || '0'}
          value=${text}
          aria-label=${p.label}
          onInput=${(e) => {
            const v = e.target.value.replace(/[^\d.,\s  ]/g, '');
            setText(v);
            const cents = Math.max(0, S.parseAmount(v) || 0);
            last.current = cents;
            p.onChange(cents);
          }}
        />
        <span class="affix">${p.symbol || S.currency().symbol}</span>
      </div>
    `;
  }

  /* Calendrier : choix d'un jour, sans dépendre du sélecteur du navigateur. */
  function DateSheet(p) {
    const [ym, setYm] = useState(S.ymOf(p.value || S.today()));
    const today = S.today();
    const first = S.monthStart(ym);
    const lead = S.dayOfWeek(first);
    const n = S.daysInMonth(ym);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(null);
    for (let d = 1; d <= n; d++) cells.push(ym + '-' + (d < 10 ? '0' : '') + d);
    const pick = (d) => {
      S.haptic('tap');
      p.onPick(d);
      p.onClose();
    };
    const canPrev = !p.min || S.monthEnd(S.addMonths(ym, -1)) >= p.min;
    const canNext = !p.max || S.monthStart(S.addMonths(ym, 1)) <= p.max;
    return html`
      <${Sheet} open=${p.open} isTop=${p.isTop} onClose=${p.onClose} title=${p.title || 'Date'}>
        ${p.quick !== false &&
        html`<div class="chips wrap" style="margin-bottom:14px">
          <button class="chip plain" aria-pressed=${p.value === today ? 'true' : 'false'} onClick=${() => pick(today)}>Aujourd’hui</button>
          <button class="chip plain" aria-pressed=${p.value === S.addDays(today, -1) ? 'true' : 'false'} onClick=${() => pick(S.addDays(today, -1))}>Hier</button>
          <button class="chip plain" aria-pressed=${p.value === S.addDays(today, -2) ? 'true' : 'false'} onClick=${() => pick(S.addDays(today, -2))}>Avant-hier</button>
        </div>`}
        <div class="cal-hd">
          <button class="icon-btn" aria-label="Mois précédent" disabled=${!canPrev} onClick=${() => setYm(S.addMonths(ym, -1))}><${Icon} name="left" /></button>
          <div class="cal-title" aria-live="polite">${S.fmtMonth(ym)}</div>
          <button class="icon-btn" aria-label="Mois suivant" disabled=${!canNext} onClick=${() => setYm(S.addMonths(ym, 1))}><${Icon} name="right" /></button>
        </div>
        <div class="cal-grid">
          ${S.WEEKDAYS_SHORT.map((d, i) => html`<div class="cal-dow" key=${'h' + i} aria-hidden="true">${d}</div>`)}
          ${cells.map((d, i) =>
            d
              ? html`<button key=${d} class=${'cal-day' + (d === today ? ' today' : '')} aria-pressed=${d === p.value ? 'true' : 'false'} aria-label=${S.fmtDateLong(d)} disabled=${(p.max && d > p.max) || (p.min && d < p.min)} onClick=${() => pick(d)}>${+d.slice(8)}</button>`
              : html`<div key=${'e' + i}></div>`
          )}
        </div>
      <//>
    `;
  }
  S.pickDate = (opts) => S.openSheet(DateSheet, opts);

  // Ligne d'opération, glissable vers la gauche pour supprimer.
  function TxRow(p) {
    const tx = p.tx;
    const cat = S.catOf(p.cats, tx.c);
    const wrap = useRef(null);
    const row = useRef(null);
    const drag = useRef(null);
    const onDown = (e) => {
      if (!p.onDelete || (drag.current && drag.current.active) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, w: row.current.offsetWidth, active: false, pts: [{ x: e.clientX, t: e.timeStamp }] };
    };
    const onMove = (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x0;
      const dy = e.clientY - d.y0;
      if (!d.active) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          drag.current = null; // c'est un défilement
          return;
        }
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
        d.active = true;
        wrap.current.classList.remove('settling');
        wrap.current.classList.add('swiping');
        wrap.current.__swipe = (wrap.current.__swipe || 0) + 1;
        try {
          row.current.setPointerCapture(e.pointerId);
        } catch (err) {
          /* pointeur déjà relâché */
        }
      }
      const x = dx > 0 ? rubber(dx, d.w, 0.15) : dx;
      row.current.style.transform = 'translateX(' + x + 'px)';
      d.pts.push({ x: e.clientX, t: e.timeStamp });
      if (d.pts.length > 6) d.pts.shift();
    };
    const onUp = (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      if (!d.active) return;
      d.swiped = true;
      row.current.dataset.swiped = '1';
      setTimeout(() => row.current && delete row.current.dataset.swiped, 50);
      const dx = e.clientX - d.x0;
      const a = d.pts[0];
      const b = d.pts[d.pts.length - 1];
      const v = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
      const el = wrap.current;
      el.classList.add('settling');
      if (e.type !== 'pointercancel' && (dx < -d.w * 0.4 || (v < -0.5 && dx < -24))) {
        row.current.style.transform = 'translateX(-100%)';
        S.haptic('tap');
        el.style.height = el.offsetHeight + 'px';
        void el.offsetHeight;
        el.classList.add('closing');
        el.style.height = '0px';
        el.style.opacity = '0';
        setTimeout(() => p.onDelete(tx), 230);
      } else {
        row.current.style.transform = '';
        // Le fond rouge disparaît une fois la ligne revenue en place.
        const token = el.__swipe;
        setTimeout(() => {
          if (el.__swipe === token) el.classList.remove('swiping');
        }, 280);
      }
    };
    const amount = tx.t === 'i' ? S.money(tx.a, { sign: true }) : S.money(-tx.a);
    const sub = [];
    if (p.showDate) sub.push(S.fmtDate(tx.d));
    if (!p.hideCat) sub.push(cat.n);
    if (tx.rid) sub.push('Récurrent');
    const body = html`
      <button
        class=${'row' + (p.sep ? ' row-sep' : '')}
        ref=${row}
        onPointerDown=${onDown}
        onPointerMove=${onMove}
        onPointerUp=${onUp}
        onPointerCancel=${onUp}
        onClick=${(e) => {
          if (e.currentTarget.dataset.swiped) return;
          p.onOpen && p.onOpen(tx);
        }}
      >
        <span class="emo" aria-hidden="true">${cat.e}</span>
        <span class="row-main">
          <span class="row-title" style="display:block">${tx.n || cat.n}</span>
          <span class="row-sub" style="display:block">${sub.join(' · ')}${tx.rv ? html` · <span style="color:var(--warn-text);font-weight:600">À vérifier</span>` : null}${tx.ov ? html` · <span class="crit" style="font-weight:600">Hors stop loss</span>` : null}</span>
        </span>
        <span class=${'row-end' + (tx.t === 'i' ? ' good' : '')}>${amount}</span>
      </button>
    `;
    if (!p.onDelete) return body;
    return html`<div class="swipe" ref=${wrap}><div class="swipe-under" aria-hidden="true"><${Icon} name="trash" size=${18} />Supprimer</div>${body}</div>`;
  }

  Object.assign(S, { Icon, Sheet, SheetHost, Toaster, Segmented, Switch, Pill, Meter, Hero, Empty, HoldButton, Keypad, MoneyInput, DateSheet, TxRow, useSource, usePresence, useSize, useTween });
})(window.Seuil);
