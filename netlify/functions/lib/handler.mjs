import { coachRequest } from './provider.mjs'
import { accessFailure } from './access.mjs'

const MAX_BODY = 64000

const env = (k) => globalThis.Netlify?.env?.get(k) ?? process.env[k]
/** `local` is passed only by the Vite server on this computer, which already refuses other machines. */
export async function handle(request, { local = false } = {}) {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' }
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers })
  if (request.headers.get('origin') === 'capacitor://localhost') {
    headers['access-control-allow-origin'] = 'capacitor://localhost'
    headers['access-control-allow-methods'] = 'POST, OPTIONS'
    headers['access-control-allow-headers'] = 'Content-Type, X-Ascend-Code'
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed', code: 'method' })
  if (!local) {
    const denied = accessFailure(request, env)
    if (denied) {
      const { status, ...failure } = denied
      return json(status, failure)
    }
  }
  let body
  try {
    const raw = await request.text()
    if (raw.length > MAX_BODY) return json(413, { error: 'That request is too large.', code: 'too_large', retryable: false })
    body = JSON.parse(raw)
  } catch {
    return json(400, { error: 'The request was not valid JSON.', code: 'bad_json', retryable: false })
  }
  try {
    const { status, data, ...failure } = await coachRequest(body, env)
    return json(status, data ?? failure)
  } catch {
    return json(500, { error: 'Online coach could not process the request. Retry or use the on-device coach.', code: 'server_error', retryable: true })
  }
}
