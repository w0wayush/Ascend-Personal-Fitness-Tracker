import { coachRequest } from './lib/provider.mjs'

const env = (k) => globalThis.Netlify?.env?.get(k) ?? process.env[k]
export default async (request) => {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' }
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers })
  if (request.headers.get('origin') === 'capacitor://localhost') {
    headers['access-control-allow-origin'] = 'capacitor://localhost'
    headers['access-control-allow-methods'] = 'POST, OPTIONS'
    headers['access-control-allow-headers'] = 'Content-Type'
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed', code: 'method' })
  let body
  try {
    body = await request.json()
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

export const config = {
  path: '/api/coach',
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}
