// The page a magic link opens. Mail scanners fetch every link in a message before the player sees
// it, so opening the link must not use it up: only the button (a POST) signs the player in (AG-203).
import { randomBytes } from 'node:crypto';
import { APPS, isApp } from './apps.js';

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function confirmPage(token, app) {
  const meta = isApp(app) ? APPS[app] : null;
  const label = escapeHtml(meta?.label || 'Acidlemon Games');
  const accent = escapeHtml(meta?.accent || '#7a1f18');
  const onAccent = escapeHtml(meta?.onAccent || '#f3e9d2');
  const nonce = randomBytes(16).toString('base64');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Sign in to ${label}</title>
<style nonce="${nonce}">
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3e9d2;color:#241006;font-family:Georgia,serif;text-align:center}
main{padding:24px;max-width:26em}
h1{font-size:1.6rem;margin:0 0 .6em}
button{font:inherit;font-weight:bold;font-size:1.15rem;min-height:52px;padding:14px 34px;border:0;border-radius:8px;background:${accent};color:${onAccent};cursor:pointer}
button:focus-visible{outline:3px solid #241006;outline-offset:3px}
button:disabled{opacity:.6}
p{font-size:.95rem;color:#6b5b48}
</style></head><body><main>
<h1>${label}</h1>
<form method="post" action="/api/auth/verify?token=${encodeURIComponent(token)}"><button type="submit" autofocus>Sign in</button></form>
<p>Tap once to finish signing in. If you did not ask for this, close the page.</p>
</main>
<script nonce="${nonce}">document.querySelector('form').addEventListener('submit',function(){var b=document.querySelector('button');setTimeout(function(){b.disabled=true},0)});addEventListener('pageshow',function(){document.querySelector('button').disabled=false});</script>
</body></html>`;
  return {
    html,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      // The address holds the one-time token: keep it out of Referer headers and out of frames.
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      // No form-action here: browsers apply it to the redirect after the POST, which leaves for the game's own host.
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
    },
  };
}
