const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const http = require('node:http');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const payload = {
  organization_id: 'church-test', event_id: 'conference-test', organization_name: 'Comunidade de Teste', revision: 3,
  event: { title: 'Encontro & Família "2027"', description: 'Uma experiência <script>alert("unsafe")</script> para todos.', start_date: '2027-01-15T18:00:00Z', location: 'Auditório Central', image_url: 'https://media.example.test/event.jpg', buyer_email: 'PRIVATE-EVENT-FIELD@example.test' },
  document: { schema_version: 1, theme: { primary_color: '#0f766e', background_color: '#f8fafc' }, blocks: [{ id: 'hero', type: 'hero', visible: true, content: { cta_label: 'Quero participar' } }, { id: 'tickets', type: 'tickets', visible: true, content: { title: 'Participe' } }] },
  features: { checkout: true, caravans: true }, buyer_email: 'PRIVATE-TOP-FIELD@example.test', orders: [{ qrcode_token: 'PRIVATE-TICKET-TOKEN' }],
};

test('runtime SSR serves per-event metadata and a public allowlist without private fields', async () => {
  const { renderEventDocument } = await import(pathToFileURL(path.join(root, 'dist-ssr/entry-server.js')).href);
  const template = await fs.readFile(path.join(root, 'dist/event-template.html'), 'utf8');
  let calls = 0;
  const result = await renderEventDocument({ template, path: '/e/comunidade/encontro', apiOrigin: 'https://events.example.test', publicOrigin: 'https://site.example.test', fetcher: async (url, options) => {
    calls++; assert.equal(url, 'https://events.example.test/public/events/comunidade/encontro'); assert.equal(options.headers.Authorization, undefined);
    return new Response(JSON.stringify({ data: payload }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } });
  assert.equal(calls, 1); assert.equal(result.status, 200); assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.match(result.html, /<meta property="og:title" content="Encontro &amp; Família &quot;2027&quot; · Comunidade de Teste"/);
  assert.match(result.html, /<h1>Encontro &amp; Família &quot;2027&quot;<\/h1>/);
  assert.match(result.html, /faith-event-data/); assert.doesNotMatch(result.html, /PRIVATE-/);
  assert.doesNotMatch(result.html, /<script>alert/); assert.match(result.html, /\\u003cscript>/);
  assert.doesNotMatch(result.html, /Leve essa experiência para sua igreja|FloatingWhatsApp|api.whatsapp.com/);
  assert.doesNotMatch(result.html, /application\/ld\+json/);
});

test('unpublished, invalid, and unavailable pages fail closed without stale event metadata', async () => {
  const { renderEventDocument } = await import(pathToFileURL(path.join(root, 'dist-ssr/entry-server.js')).href);
  const template = await fs.readFile(path.join(root, 'dist/event-template.html'), 'utf8');
  for (const upstream of [404, 503]) {
    const result = await renderEventDocument({ template, path: '/e/comunidade/encontro', apiOrigin: 'https://events.example.test', publicOrigin: 'https://site.example.test', fetcher: async () => new Response('{}', { status: upstream }) });
    assert.equal(result.status, upstream === 404 ? 404 : 502); assert.match(result.html, /noindex,nofollow/); assert.doesNotMatch(result.html, /faith-event-data|Encontro &amp;/);
  }
  const invalid = await renderEventDocument({ template, path: '/e/../../private', apiOrigin: 'https://events.example.test', publicOrigin: 'https://site.example.test', fetcher: async () => { throw new Error('Should not fetch'); } });
  assert.equal(invalid.status, 404);
});

test('carousel SSR and Open Graph use the first edited cover while feature-off keeps a static first image', async () => {
  const { renderEventDocument } = await import(pathToFileURL(path.join(root, 'dist-ssr/entry-server.js')).href);
  const template = await fs.readFile(path.join(root, 'dist/event-template.html'), 'utf8');
  const event = structuredClone(payload);
  event.document.blocks[0].content.image_url = 'https://media.example.test/legacy-page-cover.jpg';
  event.document.blocks[0].content.images = Array.from({ length: 8 }, (_, i) => ({ image_url: `https://media.example.test/cover-${i + 1}.jpg`, alt: `Capa editada ${i + 1}` }));
  for (const enabled of [true, false]) {
    event.features.hero_carousel = enabled;
    const result = await renderEventDocument({ template, path: '/e/comunidade/encontro', apiOrigin: 'https://events.example.test', publicOrigin: 'https://site.example.test', fetcher: async () => new Response(JSON.stringify({ data: event }), { status: 200 }) });
    assert.equal(result.status, 200);
    assert.match(result.html, /<meta property="og:image" content="https:\/\/media.example.test\/cover-1.jpg"/);
    const app = result.html.split('<script id="faith-event-data"')[0];
    assert.match(app, /src="https:\/\/media.example.test\/cover-1.jpg"/);
    assert.match(app, /fetchPriority="high"/i);
    if (enabled) { assert.equal((app.match(/aria-label="Ir para a imagem/g) || []).length, 8); assert.equal((app.match(/class="event-hero-slide" hidden=""/g) || []).length, 7); }
    else { assert.doesNotMatch(app, /aria-label="Próxima imagem"/); assert.doesNotMatch(app, /src="https:\/\/media.example.test\/cover-2.jpg"/); }
    assert.doesNotMatch(app, /src="https:\/\/media.example.test\/legacy-page-cover.jpg"/);
  }
});

test('dedicated Node host routes /e/* to SSR and exposes immutable built assets', async () => {
  let api, app;
  try {
    api = http.createServer((request, response) => {
      assert.equal(request.url, '/public/events/comunidade/encontro');
      response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ data: payload }));
    });
    await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
    const apiPort = api.address().port;
    const portServer = http.createServer(); await new Promise(resolve => portServer.listen(0, '127.0.0.1', resolve)); const port = portServer.address().port; await new Promise(resolve => portServer.close(resolve));
    app = spawn(process.execPath, ['event-server.mjs'], { cwd: root, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', EVENTS_API_URL: `http://127.0.0.1:${apiPort}`, EVENT_SITE_ORIGIN: `http://127.0.0.1:${port}` }, stdio: 'pipe' });
    let response;
    for (let attempt = 0; attempt < 60; attempt++) { try { response = await fetch(`http://127.0.0.1:${port}/e/comunidade/encontro`); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    assert.equal(response?.status, 200); const html = await response.text(); assert.match(html, /Encontro &amp;/);
    const asset = html.match(/src="(\/assets\/[^" ]+\.js)"/)[1];
    const assetResponse = await fetch(`http://127.0.0.1:${port}${asset}`); assert.equal(assetResponse.status, 200); assert.match(assetResponse.headers.get('cache-control'), /immutable/);
    const mutation = await fetch(`http://127.0.0.1:${port}/e/comunidade/encontro`, { method: 'POST' }); assert.equal(mutation.status, 405);
    const rawTemplate = await fetch(`http://127.0.0.1:${port}/event-template.html`); assert.equal(rawTemplate.status, 404);
  } finally { app?.kill('SIGTERM'); if (api) await new Promise(resolve => api.close(resolve)); }
});
