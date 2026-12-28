import { createHash, timingSafeEqual } from 'node:crypto'

export const MIN_CODE = 16
const digest = (s) => createHash('sha256').update(s).digest()

/** Returns null when the request may use the paid provider, otherwise the failure to send back. */
export function accessFailure(request, env) {
  const code = (env('ASCEND_ACCESS_CODE') || '').trim()
  // Closed unless configured: forgetting the code must not leave the provider quota open to everyone.
  if (code.length < MIN_CODE)
    return { status: 503, error: 'Online coach is off. Set ASCEND_ACCESS_CODE (at least ' + MIN_CODE + ' characters) on the server to turn it on.', code: 'access_not_configured', retryable: false }
  const given = (request.headers.get('x-ascend-code') || '').trim()
  if (given && timingSafeEqual(digest(given), digest(code))) return null
  return { status: 401, error: given ? 'That access code was not accepted.' : 'Online coach needs your access code.', code: 'access_denied', retryable: false }
}
