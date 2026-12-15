// POST /api/auth/logout -> clear the session cookie for the host that was called.
import { send, methodGuard, cors } from '../../lib/http.js';
import { clearCookie } from '../../lib/session.js';
import { requestHost } from '../../lib/hosts.js';

export default async function handler(req, res) {
  if (cors(req, res, ['POST'])) return;
  if (methodGuard(req, res, ['POST'])) return;
  res.setHeader('Set-Cookie', clearCookie(requestHost(req)));
  return send(res, 200, { ok: true });
}
