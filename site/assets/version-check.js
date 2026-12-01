/* Recheck releases on launch and when Instagram restores an already open page.
   The build query breaks an old HTML cache. It also bounds reloads without storage. */
(() => {
  'use strict';
  const current = document.querySelector('meta[name="xam-build"]')?.content;
  if (!current || !window.fetch) return;
  let checking = false, reloading = false, lastCheck = 0, waitingVersion = null;
  const hasDraft = () => {
    const form = document.getElementById('booking-form');
    return form && !form.hidden && (form.querySelector('[aria-busy="true"]') ||
      ['name', 'phone', 'car'].some(key => form.elements[key]?.value.trim()));
  };
  function refresh(version) {
    if (reloading) return;
    const url = new URL(location.href);
    // A misconfigured host returning old HTML must not cause a reload loop.
    if (url.searchParams.get('v') === version) return;
    if (hasDraft()) { waitingVersion = version; return; }
    reloading = true;
    url.searchParams.set('v', version);
    location.replace(url.href);
  }
  async function check(force = false) {
    if (checking || reloading || document.hidden) return;
    const now = Date.now();
    if (!force && now - lastCheck < 15000) return;
    checking = true; lastCheck = now;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      // Unique request URL supplements no-store for in-app and intermediary caches.
      const response = await fetch('/version.txt?_=' + now.toString(36), {
        cache: 'no-store', credentials: 'same-origin', signal: controller.signal
      });
      if (!response.ok) return;
      const version = (await response.text()).trim();
      if (/^[0-9a-f]{8}$/.test(version) && version !== current) refresh(version);
    } catch (_) {
      // A failed update check must not interrupt booking or the calculator.
    } finally {
      clearTimeout(timeout); checking = false;
    }
  }
  addEventListener('pageshow', event => { if (event.persisted) check(true); });
  addEventListener('focus', () => check());
  addEventListener('online', () => check(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  document.addEventListener('input', () => { if (waitingVersion && !hasDraft()) refresh(waitingVersion); });
  check();
})();
