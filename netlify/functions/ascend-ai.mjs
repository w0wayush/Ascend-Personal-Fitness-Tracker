import { handle } from './lib/handler.mjs'

// Netlify passes its own second argument, so only the request is forwarded.
export default (request) => handle(request)

export const config = {
  path: '/api/coach',
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}
