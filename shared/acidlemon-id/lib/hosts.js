// Production hosts for this service. The browser will only store a Domain attribute
// that matches the host that set the cookie, so id.acidlemon.com can set
// .acidlemon.com and id.tokizu.app can set .tokizu.app. One response cannot set both.
// Unknown hosts keep the historical default so preview and local links are unchanged.

export const ACIDLEMON_ID_HOST = 'id.acidlemon.com';
export const TOKIZU_ID_HOST = 'id.tokizu.app';
export const ACIDLEMON_COOKIE_DOMAIN = '.acidlemon.com';
export const TOKIZU_COOKIE_DOMAIN = '.tokizu.app';

const PRODUCTION_ID_HOSTS = new Set([ACIDLEMON_ID_HOST, TOKIZU_ID_HOST]);

// Hostname only: first value, no port, no trailing dot. Anything else is not a host.
export function normalizeRequestHost(host) {
  let value = String(host || '').trim().toLowerCase();
  if (!value) return '';
  value = value.split(',')[0].trim();
  if (value.startsWith('[')) return '';
  const colon = value.lastIndexOf(':');
  if (colon > 0 && /^\d+$/.test(value.slice(colon + 1))) value = value.slice(0, colon);
  value = value.replace(/\.$/, '');
  if (!/^[a-z0-9.-]+$/.test(value)) return '';
  return value;
}

export function requestHost(req) {
  return normalizeRequestHost(req?.headers?.host);
}

export function isProductionIdHost(host) {
  return PRODUCTION_ID_HOSTS.has(normalizeRequestHost(host));
}

// No host, or any host other than id.tokizu.app, keeps today's cookie domain,
// including the COOKIE_DOMAIN override used for local dev. id.tokizu.app always
// gets .tokizu.app, even when COOKIE_DOMAIN is .acidlemon.com.
export function cookieDomainForHost(host) {
  if (normalizeRequestHost(host) === TOKIZU_ID_HOST) return TOKIZU_COOKIE_DOMAIN;
  return process.env.COOKIE_DOMAIN || ACIDLEMON_COOKIE_DOMAIN;
}

// Magic-link target. id.tokizu.app always points at itself so the browser can
// store the Tokizu cookie. Every other host keeps ID_URL, then the request host.
export function magicLinkBase(req) {
  if (requestHost(req) === TOKIZU_ID_HOST) return `https://${TOKIZU_ID_HOST}`;
  if (process.env.ID_URL) return process.env.ID_URL;
  return `https://${req?.headers?.host}`;
}
