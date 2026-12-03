// The app registry. This is the single source of truth for which titles exist, where they live,
// and how their sign-in email is branded. Redirect targets and CORS origins are resolved from
// here — never from request input — so a stolen magic-link token can't be pointed at a host we
// don't own.

export const APPS = {
  'sumi': {
    label: 'Sumi — Ink and Steel',
    origin: 'https://sumi-game.acidlemon.com',
    accent: '#7a1f18',
    kinds: ['level'],
  },
  'space-runner-3d': {
    label: 'Space Runner 3D',
    origin: 'https://spacerunner3d.acidlemon.com',
    accent: '#1f4d7a',
    kinds: ['level'],
  },
  'clash-of-steel-blades': {
    label: 'Clash of Steel Blades',
    origin: 'https://clashofsteelblades.acidlemon.com',
    accent: '#4a4a52',
    kinds: ['fighter'],
  },
  'cyberhell': {
    label: 'Cyberhell',
    origin: 'https://cyberhell.acidlemon.com',
    accent: '#a5122f',
    kinds: ['pack'],
  },
  // Pilot title for in-app account deletion. No cloud saves yet, so `kinds` is empty and
  // validateSave() rejects every write until a later job declares one. `from` overrides the
  // default Mailgun sender for this title's emails; `onAccent` is the text colour on accent buttons.
  'cyberkart': {
    label: 'CyberKart',
    // Staging can override via CYBERKART_ORIGIN (e.g. https://cyberkart-staging.acidlemon.com)
    // so magic-link verify redirects back to staging instead of prod. Unset → prod URL.
    origin: process.env.CYBERKART_ORIGIN || 'https://cyberkart.acidlemon.com',
    accent: '#00b8d4',
    onAccent: '#06121a',
    kinds: [],
    from: 'CyberKart <cyberkart@games.acidlemon.com>',
  },
  'dreidel': {
    label: 'Chanukah Spin',
    // Magic links redirect to spin.acidlemon.com by default. Staging can override via DREIDEL_ORIGIN.
    origin: process.env.DREIDEL_ORIGIN || 'https://spin.acidlemon.com',
    extraOrigins: ['https://spin.acidlemon.com', 'https://dreidel.acidlemon.com'],
    accent: '#17366b',
    onAccent: '#f9e3a0',
    from: 'Chanukah Spin <dreidel@games.acidlemon.com>',
    kinds: ['collection'],
    leaderboard: true,
  },
  'frontlines': {
    label: 'Cyberhell: Frontlines',
    origin: 'https://frontlines.acidlemon.com',
    browserCors: false,
    accent: '#a5122f',
    kinds: [],
    from: 'Cyberhell: Frontlines <frontlines@games.acidlemon.com>',
  },
  'acidlemon-com': {
    label: 'Acidlemon',
    origin: 'https://acidlemon.com',
    extraOrigins: ['https://www.acidlemon.com'],
    accent: '#2f6c56',
    kinds: [],
  },
};

export const APP_IDS = Object.keys(APPS);

export function isApp(app) {
  return Object.prototype.hasOwnProperty.call(APPS, String(app || ''));
}

export function appOrNull(app) {
  return isApp(app) ? APPS[app] : null;
}

// Allowed CORS origins: every registered title, plus any extra origins named in
// ACIDLEMON_EXTRA_ORIGINS (comma-separated) for preview deploys and local dev.
export function allowedOrigins() {
  const extra = String(process.env.ACIDLEMON_EXTRA_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const registered = APP_IDS.filter((id) => APPS[id].browserCors !== false)
    .flatMap((id) => [APPS[id].origin, ...(APPS[id].extraOrigins || [])]);
  return [...new Set([...registered, ...extra])];
}
