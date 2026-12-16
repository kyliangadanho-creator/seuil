/* Seuil — pwa.js (site autonome)
 * Installation sur l'écran d'accueil, et service worker : l'app s'ouvre même sans réseau.
 */
(function (S) {
  'use strict';
  const standalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let state = { canPrompt: false, installed: standalone(), ios };
  let evt = null;
  const subs = new Set();
  const set = (patch) => {
    state = Object.assign({}, state, patch);
    subs.forEach((fn) => fn());
  };

  // Android et ordinateur : le navigateur propose l'installation, on garde sa proposition pour le bon moment.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    evt = e;
    set({ canPrompt: true });
  });
  window.addEventListener('appinstalled', () => {
    evt = null;
    set({ canPrompt: false, installed: true });
  });

  S.pwa = {
    getState: () => state,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    // Renvoie true si l'installation est acceptée, false si elle est refusée, null si le navigateur ne la propose pas.
    async install() {
      if (!evt) return null;
      const e = evt;
      evt = null;
      set({ canPrompt: false });
      try {
        e.prompt();
        const choice = await e.userChoice;
        return !!choice && choice.outcome === 'accepted';
      } catch (err) {
        return null;
      }
    },
  };

  const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || local)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {
        /* sans service worker, le site marche quand même, mais pas hors connexion */
      });
    });
  }
})(window.Seuil);
