const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');

test('hosting proposal preserves all 34 marketing rules and changes only the SPA event exclusion', async () => {
  const { planEventHostingRules, previousSpaSource, eventAwareSpaSource } = await import(pathToFileURL(path.join(root, 'scripts/prepare-event-hosting-rules.mjs')).href);
  const rules = Array.from({ length: 34 }, (_, index) => ({ source: `/marketing-${index}`, target: `/marketing-${index}/index.html`, status: '200' }));
  rules.push({ source: previousSpaSource, target: '/index.html', status: '200' });
  const proposal = planEventHostingRules(rules);
  assert.deepEqual(proposal.after.slice(0, 34), rules.slice(0, 34));
  assert.deepEqual(proposal.before, rules);
  assert.equal(proposal.after.at(-1).source, eventAwareSpaSource);
  const before = new RegExp(previousSpaSource.slice(2, -2)), after = new RegExp(eventAwareSpaSource.slice(2, -2));
  for (const url of ['/', '/planos', '/planos/', '/kids', '/rota-desconhecida', '/foo.bar', '/x/rota.completa', '/assets/app.js', '/logo.svg', '/robots.txt', '/sitemap.xml', '/cover.jpeg'])
    assert.equal(after.test(url), before.test(url), url);
  for (const url of ['/e/igreja/evento', '/e/igreja/evento.completo', '/e/', '/e']) assert.equal(after.test(url), false, url);
  assert.equal(after.test('/eventos-ingressos'), true);
  assert.throws(() => planEventHostingRules([]), /35-rule/);
  assert.throws(() => planEventHostingRules([...rules.slice(0, -1), { source: 'unknown', target: '/index.html', status: '200' }]), /Unexpected/);
});

test('Amplify package runs self-contained outside the repository and refreshes event metadata without rebuild', async () => {
  const { buildEventHosting } = await import(pathToFileURL(path.join(root, 'scripts/build-event-hosting.mjs')).href);
  await assert.rejects(buildEventHosting({ apiOrigin: 'https://api.example.test', publicOrigin: 'https://site.example.test', clientApiOrigin: 'https://different.example.test' }), /origins differ/);
  await assert.rejects(buildEventHosting({ apiOrigin: 'http://api.example.test', publicOrigin: 'https://site.example.test', clientApiOrigin: 'https://api.example.test' }), /HTTPS/);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'faith-event-hosting-'));
  let api, app, stderr = '', title = 'Evento publicado agora';
  try {
    api = http.createServer((request, response) => {
      assert.equal(request.url, '/api/public/events/igreja/evento');
      assert.equal(request.headers.authorization, undefined);
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ data: { organization_id: 'org-test', event_id: 'event-test', organization_name: 'Igreja de teste', event: { title, description: 'Conteúdo público', start_date: '2027-01-23', location: 'Auditório', image_url: 'https://media.example.test/cover.jpg' }, document: { schema_version: 1, theme: { primary_color: '#0f766e', background_color: '#f8fafc' }, blocks: [{ id: 'hero', type: 'hero', visible: true, content: {} }, { id: 'tickets', type: 'tickets', visible: true, content: {} }] }, features: { checkout: false, caravans: false }, buyer_email: 'PRIVATE-MUST-NOT-RENDER@example.test' } }));
    });
    await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
    const apiOrigin = `http://127.0.0.1:${api.address().port}/api`;
    const output = path.join(directory, '.amplify-hosting');
    const result = await buildEventHosting({ outputDir: output, apiOrigin, clientApiOrigin: apiOrigin, publicOrigin: 'http://127.0.0.1:3000', allowLocal: true });
    assert.ok(result.computeBytes < 220 * 1024 * 1024);
    assert.deepEqual(result.manifest.routes.map(route => [route.path, route.target.kind]), [['/e/*', 'Compute'], ['/assets/*', 'Static'], ['/*', 'Static']]);
    for (const page of ['index.html', 'planos/index.html', 'kids/index.html', 'eventos-ingressos/index.html', 'sitemap.xml', 'robots.txt'])
      assert.deepEqual(await fs.readFile(path.join(output, 'static', page)), await fs.readFile(path.join(root, 'dist', page)), page);
    await assert.rejects(fs.access(path.join(output, 'static/event-template.html')));
    await assert.rejects(fs.access(path.join(output, 'compute/default/node_modules')));
    const portServer = http.createServer(); await new Promise(resolve => portServer.listen(0, '127.0.0.1', resolve)); const port = portServer.address().port; await new Promise(resolve => portServer.close(resolve));
    app = spawn(process.execPath, ['server.mjs'], { cwd: path.join(output, 'compute/default'), env: { PATH: process.env.PATH, HOME: directory, PORT: String(port), HOST: '127.0.0.1' }, stdio: 'pipe' });
    app.stderr.on('data', data => { stderr += data.toString(); });
    const origin = `http://127.0.0.1:${port}`;
    let response;
    for (let attempt = 0; attempt < 80; attempt++) { try { response = await fetch(`${origin}/e/igreja/evento?caravana=PRIVATE-INVITE`); break; } catch { if (app.exitCode !== null) throw new Error(stderr); await new Promise(resolve => setTimeout(resolve, 100)); } }
    assert.equal(response?.status, 200, stderr);
    const html = await response.text();
    assert.match(html, /og:title" content="Evento publicado agora · Igreja de teste/);
    assert.match(html, /canonical" href="http:\/\/127.0.0.1:3000\/e\/igreja\/evento"/);
    assert.doesNotMatch(html, /PRIVATE-/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    title = 'Evento alterado sem novo build';
    response = await fetch(`${origin}/e/igreja/evento`, { headers: { Host: 'untrusted.example.test' } });
    assert.match(await response.text(), /og:title" content="Evento alterado sem novo build/);
    assert.equal((await fetch(`${origin}/event-template.html`)).status, 404);
    assert.equal((await fetch(`${origin}/e/igreja/evento`, { method: 'POST' })).status, 405);
  } finally {
    if (app && app.exitCode === null) { app.kill('SIGTERM'); await new Promise(resolve => app.once('exit', resolve)); }
    if (api) await new Promise(resolve => api.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  }
});
