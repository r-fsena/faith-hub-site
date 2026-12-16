import { renderToString } from 'react-dom/server'
import App from './App'
import { eventHeroCover, eventPath, publicEventPayload } from './event-commerce/publicEvent'
import type { PublicEventPayload } from './event-commerce/publicEvent'

export function render(url = '/') {
  return renderToString(<App initialPath={url} />)
}

export function renderEventPage(payload: PublicEventPayload, path: string) {
  return renderToString(<App initialPath={path} initialEvent={publicEventPayload(payload)} />)
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!))
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

/** Runtime SSR for /e/*: never fetches private orders, identities or draft pages. */
export async function renderEventDocument(options: { template: string; path: string; apiOrigin: string; publicOrigin: string; fetcher?: typeof fetch }) {
  const route = eventPath(options.path)
  if (!route) return { status: 404, html: 'Página não encontrada.', headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }
  const api = new URL(options.apiOrigin), origin = new URL(options.publicOrigin)
  if ((!['https:'].includes(api.protocol) && !['localhost', '127.0.0.1', '[::1]'].includes(api.hostname)) || !['http:', 'https:'].includes(origin.protocol)) throw new Error('Invalid event renderer origin')
  let payload: PublicEventPayload | undefined, status = 200
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 10000)
  try {
    const response = await (options.fetcher || fetch)(`${api.href.replace(/\/$/, '')}/public/events/${route.church}/${route.event}`, { signal: controller.signal, headers: { Accept: 'application/json' } })
    if (!response.ok) status = response.status === 404 ? 404 : 502
    else { const result = await response.json(); payload = publicEventPayload(result.data ?? result) }
  } catch { status = 502 } finally { clearTimeout(timeout) }
  const title = payload ? `${payload.event.title} · ${payload.organization_name}` : 'Evento indisponível'
  const description = payload?.event.description.slice(0, 240) || 'Consulte a organização ou acesse sua conta para recuperar compras já realizadas.'
  const canonical = new URL(options.path, origin).href, image = payload ? eventHeroCover(payload) : ''
  const head = `<title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"/><link rel="canonical" href="${escapeHtml(canonical)}"/><meta property="og:type" content="website"/><meta property="og:title" content="${escapeHtml(title)}"/><meta property="og:description" content="${escapeHtml(description)}"/><meta property="og:url" content="${escapeHtml(canonical)}"/><meta property="og:site_name" content="${escapeHtml(payload?.organization_name || '')}"/><meta property="og:image" content="${escapeHtml(image)}"/><meta name="twitter:card" content="summary_large_image"/><meta name="twitter:title" content="${escapeHtml(title)}"/><meta name="twitter:description" content="${escapeHtml(description)}"/><meta name="twitter:image" content="${escapeHtml(image)}"/>${status !== 200 ? '<meta name="robots" content="noindex,nofollow"/>' : ''}`
  if (!options.template.includes('<div id="root"></div>')) throw new Error('Use dist/event-template.html, without prerendered application markup')
  const html = options.template
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+(?:name|property)=["'](?:description|twitter:[^"']+|og:[^"']+)["'][^>]*>/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>/gi, '')
    .replace('</head>', `${head}</head>`)
    .replace('<div id="root"></div>', `<div id="root">${payload ? renderEventPage(payload, options.path) : render(options.path)}</div>${payload ? `<script id="faith-event-data" type="application/json">${safeJson(payload)}</script>` : ''}`)
  return { status, html, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' } }
}
