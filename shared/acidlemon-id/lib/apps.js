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
  // Tokizu titles. No cloud saves yet, so kinds stays empty until a later job declares one.
  climb: {
    label: 'Climb',
    origin: 'https://climb.tokizu.app',
    accent: '#3d6b4f',
    kinds: [],
  },
  crossfire: {
    label: 'Crossfire',
    origin: 'https://crossfire.tokizu.app',
    accent: '#c45c12',
    kinds: [],
  },
  gemfight: {
    label: 'GemFight',
    origin: 'https://gemfight.tokizu.app',
    accent: '#6b3fa0',
    kinds: [],
  },
  'tear-runner': {
    label: 'Tear Runner',
    origin: 'https://tear-runner.tokizu.app',
    accent: '#1a6a8a',
    kinds: [],
  },
};

export const APP_IDS = Object.keys(APPS);

// Tokizu production origins, keyed by registry id. Clash and Cyberhell keep the
// Acidlemon origin above; this host is the extra return and CORS origin.
// Climb, Crossfire, GemFight and Tear Runner use the Tokizu host as their origin.
export const TOKIZU_GAME_ORIGINS = {
  'clash-of-steel-blades': 'https://clash.tokizu.app',
  climb: 'https://climb.tokizu.app',
  crossfire: 'https://crossfire.tokizu.app',
  cyberhell: 'https://cyberhell.tokizu.app',
  gemfight: 'https://gemfight.tokizu.app',
  'tear-runner': 'https://tear-runner.tokizu.app',
};

export function isApp(app) {
  return Object.prototype.hasOwnProperty.call(APPS, String(app || ''));
}

// The only non-primary redirect we accept: the Tokizu origin registered for that app.
// Acidlemon extra origins keep redirecting to the primary origin.
export function tokizuReturnOrigin(app, origin) {
  if (!isApp(app) || typeof origin !== 'string') return null;
  const registered = TOKIZU_GAME_ORIGINS[app];
  return origin === registered ? registered : null;
}

// App id for an exact Tokizu origin. Lookalike hosts and unknown origins return null.
export function appIdForTokizuOrigin(origin) {
  if (typeof origin !== 'string') return null;
  for (const id of Object.keys(TOKIZU_GAME_ORIGINS)) {
    if (TOKIZU_GAME_ORIGINS[id] === origin && isApp(id)) return id;
  }
  return null;
}

export function appOrNull(app) {
  return isApp(app) ? APPS[app] : null;
}

// Allowed CORS origins: every registered title, the Tokizu game origins, plus any
// extra origins named in ACIDLEMON_EXTRA_ORIGINS (comma-separated) for preview deploys and local dev.
export function allowedOrigins() {
  const extra = String(process.env.ACIDLEMON_EXTRA_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const registered = APP_IDS.filter((id) => APPS[id].browserCors !== false)
    .flatMap((id) => [APPS[id].origin, ...(APPS[id].extraOrigins || [])]);
  return [...new Set([...registered, ...Object.values(TOKIZU_GAME_ORIGINS), ...extra])];
}
