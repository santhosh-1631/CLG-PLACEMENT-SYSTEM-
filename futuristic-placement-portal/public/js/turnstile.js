(function () {
  const widgetTokens = new Map();
  const widgetIds = new Map();
  let configPromise = null;
  let scriptPromise = null;

  async function getTurnstileConfig() {
    if (!configPromise) {
      configPromise = fetch('/api/auth/turnstile-config')
        .then((r) => r.json())
        .catch(() => ({ siteKey: '1x00000000000000000000AA', liveConfigured: false }));
    }
    return configPromise;
  }

  function loadTurnstileScript() {
    if (window.turnstile) return Promise.resolve(true);
    if (!scriptPromise) {
      scriptPromise = new Promise((resolve) => {
        const s = document.createElement('script');
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async = true;
        s.defer = true;
        s.onload = () => resolve(Boolean(window.turnstile));
        s.onerror = () => resolve(false);
        document.head.appendChild(s);
        setTimeout(() => resolve(Boolean(window.turnstile)), 3500);
      });
    }
    return scriptPromise;
  }

  async function mountTurnstile(containerId, statusBadgeId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const cfg = await getTurnstileConfig();
    const loaded = await loadTurnstileScript();

    const badge = statusBadgeId ? document.getElementById(statusBadgeId) : null;
    if (loaded && window.turnstile) {
      el.innerHTML = '';
      try {
        const wid = window.turnstile.render(el, {
          sitekey: cfg.siteKey,
          theme: 'light',
          callback: (token) => {
            widgetTokens.set(containerId, token);
            if (badge) badge.textContent = 'Verified Human';
          },
          'expired-callback': () => {
            widgetTokens.delete(containerId);
            if (badge) badge.textContent = 'Verification expired';
          }
        });
        widgetIds.set(containerId, wid);
        if (badge) badge.textContent = cfg.liveConfigured ? 'Cloudflare Live' : 'Cloudflare Test Key';
        return;
      } catch {
        // fall through to offline notice
      }
    }

    if (badge) badge.textContent = cfg.liveConfigured ? 'Load failed' : 'Offline Test Mode';
    el.innerHTML = `<div style="font-size:0.78rem; color:#475569;">Cloudflare Turnstile widget (${cfg.liveConfigured ? 'requires network to verify' : 'local test mode active — set TURNSTILE_SITE_KEY & TURNSTILE_SECRET_KEY in Vercel'}).</div>`;
  }

  function getTurnstileToken(containerId) {
    return widgetTokens.get(containerId) || '';
  }

  function resetTurnstile(containerId) {
    widgetTokens.delete(containerId);
    const wid = widgetIds.get(containerId);
    if (wid !== undefined && window.turnstile) {
      try {
        window.turnstile.reset(wid);
      } catch {
        // ignore
      }
    }
  }

  window.RitTurnstile = {
    mountTurnstile,
    getTurnstileToken,
    resetTurnstile
  };
})();
