/**
 * JavaScript injected into the WebView.
 *
 * Deliberately does NOT require any change to the web app. It only reads what
 * Supabase already stores and reports URL changes, so the PWA and the shell stay
 * independently deployable.
 *
 * Two jobs:
 *   1. Hand the Supabase access token to native (needed to call the API directly).
 *   2. Report route changes so native knows when a session is open.
 */
export const INJECTED_JS = `
(function () {
  if (window.__gooqiBridge) return;
  window.__gooqiBridge = true;

  var post = function (msg) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(msg)); } catch (e) {}
  };

  // Supabase v2 keeps the session in localStorage under sb-<project-ref>-auth-token.
  function readToken() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || !/^sb-.*-auth-token$/.test(k)) continue;
        var raw = localStorage.getItem(k);
        if (!raw) continue;
        var parsed = JSON.parse(raw);
        var t = parsed && (parsed.access_token || (parsed.currentSession && parsed.currentSession.access_token));
        if (t) return t;
      }
    } catch (e) {}
    return null;
  }

  var lastToken = null, lastUrl = null;

  function tick() {
    var t = readToken();
    if (t && t !== lastToken) { lastToken = t; post({ type: 'TOKEN', token: t }); }

    var u = location.pathname + location.search;
    if (u !== lastUrl) { lastUrl = u; post({ type: 'ROUTE', url: u }); }
  }

  tick();
  // Poll rather than patch history/localStorage: cheap, and immune to however
  // Next.js's router happens to navigate in any given version.
  setInterval(tick, 700);

  post({ type: 'READY' });
})();
true;
`;

export type BridgeMessage =
  | { type: "READY" }
  | { type: "TOKEN"; token: string }
  | { type: "ROUTE"; url: string };
