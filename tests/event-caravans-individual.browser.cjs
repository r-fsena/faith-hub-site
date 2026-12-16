// Real LP/checkout + preview identities against a localhost-only contract fixture.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '..'), API = 'http://127.0.0.1:5215/api', SITE = 'http://127.0.0.1:5216', URL = SITE + '/e/igreja-preview/encontro-preview';
const TOKEN = 'I'.repeat(43), ORG = 'org_individual_qa', EVENT = 'event_individual_qa';
let fixture, preview, browser, owner, enabled = true, group, revoked = false;
let eventDate = '2027-01-23';
const orders = [], posts = [], errors = [], external = [];
const doc = { schema_version: 1, theme: { primary_color: '#0f766e', background_color: '#f8fafc' }, blocks: [{ id: 'hero', type: 'hero', visible: true, content: { title: 'Um encontro para caminhar juntos' } }, { id: 'about', type: 'about', visible: true, content: { title: 'Sobre o encontro', text: 'Uma experiência para caminhar juntos.' } }, { id: 'tickets', type: 'tickets', visible: true, content: {} }, { id: 'location', type: 'location', visible: true, content: { title: 'Como chegar' } }, { id: 'footer', type: 'footer', visible: true, content: { text: 'Comunidade de demonstração' } }] };
const deadline = () => new Date(Date.now() + 7 * 86400000).toISOString();
function identity(req) { try { return JSON.parse(Buffer.from(String(req.headers.authorization).split('.')[1], 'base64url').toString()); } catch { return null; } }
function panel() {
  return { ...group, counts: { pending: orders.filter(o => o.status !== 'PAID').length, confirmed: orders.filter(o => o.status === 'PAID').length, checked_in: 0, cancelled: 0, review: 0 }, participants: orders.filter(o => o.share).map(o => ({ display_name: o.items[0].attendee_name, registration_status: o.status === 'PAID' ? 'CONFIRMED' : 'PENDING', checked_in: false })), anonymous_participants_count: orders.filter(o => !o.share).length, invitations: group?.linked ? [{ invite_id: 'invite-qa', expires_at: deadline(), revoked_at: revoked ? new Date().toISOString() : null }] : [] };
}
async function click(page, text) {
  assert.equal(await page.evaluate(text => { const button = [...document.querySelectorAll('button')].find(node => node.textContent.trim() === text); button?.click(); return Boolean(button); }, text), true, `Button ${text}`);
}
async function fill(page, label, value, index = 0) {
  const input = await page.evaluateHandle(({ label, index }) => [...document.querySelectorAll('label')].filter(node => node.childNodes[0]?.textContent.trim() === label)[index]?.querySelector('input'), { label, index });
  assert.ok(input.asElement(), label); await input.asElement().click({ clickCount: 3 }); await input.asElement().type(value);
}
async function check(page, text) { assert.equal(await page.evaluate(text => { const input = [...document.querySelectorAll('label')].find(node => node.textContent.trim() === text)?.querySelector('input'); input?.click(); return Boolean(input); }, text), true, text); }
async function observe(page) {
  page.on('pageerror', error => errors.push(error.message)); await page.setRequestInterception(true);
  page.on('request', request => { const url = new global.URL(request.url()); if ([SITE, new global.URL(API).origin].includes(url.origin) || ['data:', 'blob:'].includes(url.protocol)) return request.continue(); external.push(request.url()); return request.abort(); });
}
async function participant(email, name, share) {
  const context = await browser.createBrowserContext(), page = await context.newPage(); await page.setViewport({ width: 390, height: 844 }); await observe(page);
  await page.goto(URL + '?caravana=' + TOKEN, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.textContent.includes('Comprando como')); await click(page, 'Sair da conta');
  await fill(page, 'Seu e-mail', email); await fill(page, 'Senha', 'Synthetic-Password-123!'); await click(page, 'Entrar');
  await page.waitForSelector('form.ec-checkout .ec-participants');
  assert.equal(await page.$$eval('form.ec-checkout .ec-participants input[required]', nodes => nodes.length), 1);
  await fill(page, 'Seu nome completo no ingresso', name);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('label')].find(node => node.childNodes[0]?.textContent.trim() === 'E-mail verificado da sua conta').querySelector('input').readOnly), true);
  const consent = 'Compartilhar meu nome do ingresso com o responsável pela caravana';
  assert.equal(await page.evaluate(text => [...document.querySelectorAll('label')].find(node => node.textContent.trim() === text).querySelector('input').checked, consent), false);
  if (share) await check(page, consent);
  await check(page, 'Conferi participantes, lote e valor total.'); await page.click('form.ec-checkout > button[type="submit"]'); await page.waitForSelector('.ec-payment textarea');
  await page.$eval('.preview-note details', node => { node.open = true; }); await click(page, 'Confirmar último Pix simulado');
  await page.waitForFunction(() => document.querySelector('.preview-note [role="status"]')?.textContent.includes('confirmado'));
  await click(page, 'Atualizar pedido'); await page.waitForSelector('.ec-ticket img');
  await page.$eval('.preview-note details', node => { node.open = false; });
  return { context, page };
}

(async () => {
  fixture = http.createServer(async (req, res) => {
    const respond = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'Content-Type,Authorization,x-organization-id', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }); res.end(JSON.stringify(data)); };
    if (req.method === 'OPTIONS') return respond({});
    try {
      const url = new global.URL(req.url, API), route = url.pathname.replace(/^\/api/, ''), buyer = identity(req);
      let raw = ''; for await (const chunk of req) raw += chunk; const body = raw ? JSON.parse(raw) : {};
      if (route === '/favicon.ico') return respond({});
      if (route.startsWith('/public/events/')) return respond({ data: { organization_id: ORG, event_id: EVENT, organization_name: 'Comunidade QA', event: { title: 'Encontro de Comunidades', description: '', start_date: eventDate, location: 'Auditório de demonstração' }, document: doc, features: { checkout: true, caravans: true, caravan_individual_signup: enabled } } });
      if (route.endsWith('/offers')) return respond({ event_id: EVENT, offers: [{ lot_id: 'lot-qa', name: 'Lote atual', price_cents: 1000, offer_version: 'offer-current', available_capacity: 100 }], can_checkout: true, caravan_enabled: true, caravan_individual_enabled: enabled, caravan_rules: { min_size: 2, max_size: 50, discount_bps: 2000 }, payment_methods: ['PIX', 'FREE'] });
      if (route === '/event-caravans/invitations/' + TOKEN) return enabled && !revoked ? respond({ data: { organization_id: ORG, event_id: EVENT, caravan: { id: group.id, name: group.name, origin: group.origin, mode: 'INDIVIDUAL' }, expires_at: deadline(), min_size: 1, max_size: 50 } }) : respond({ error: 'CARAVAN_INVITE_UNAVAILABLE', message: 'Este convite não está mais disponível.' }, 404);
      if (!buyer) return respond({ message: 'Entre com a conta de demonstração.' }, 401);
      if (route === '/event-caravans' && req.method === 'POST') { assert.equal(body.mode, 'INDIVIDUAL'); assert.ok(body.idempotency_key); group = { id: 'caravan-individual-qa', organization_id: ORG, event_id: EVENT, name: body.name, origin: body.origin, mode: 'INDIVIDUAL', status: 'ACTIVE', owner: buyer.sub }; return respond({ data: panel() }, 201); }
      if (route === '/event-caravans/me') return respond({ data: group?.owner === buyer.sub ? [{ ...group, participants_count: orders.length, checked_in_count: 0 }] : [] });
      if (route.startsWith('/event-caravans/caravan-individual-qa')) {
        if (group.owner !== buyer.sub) return respond({ message: 'Caravana não encontrada.' }, 404);
        if (route.endsWith('/revoke')) { revoked = true; return respond({ data: { revoked: true } }); }
        if (route.endsWith('/invites')) { group.linked = true; return respond({ data: { invite_id: 'invite-qa', token: TOKEN, join_url: URL + '?caravana=' + TOKEN, expires_at: deadline() } }); }
        return respond({ data: panel() });
      }
      if (route === '/event-orders' && req.method === 'POST') {
        assert.equal(body.caravan_invite_token, TOKEN); assert.equal(body.caravan, undefined); assert.equal(body.participants.length, 1); assert.equal(body.participants[0].email, buyer.email); posts.push(body);
        const index = orders.length + 1, item = { id: 'item-' + index, attendee_name: body.participants[0].name, amount_cents: 1000, status: 'RESERVED', ticket: null };
        const order = { id: 'order-' + index, event_id: EVENT, owner: buyer.sub, share: body.share_name_with_coordinator, total_cents: 1000, financial_access: true, currency: 'BRL', status: 'AWAITING_PAYMENT', expires_at: deadline(), caravan: { id: group.id, name: group.name, mode: 'INDIVIDUAL' }, items: [item], payment: { pix_copy_paste: 'SIMULACAO-SEM-VALOR' } }; orders.push(order); return respond({ data: order }, 201);
      }
      if (route === '/__preview/confirm-latest-payment') { const order = [...orders].reverse().find(order => order.owner === buyer.sub && order.status === 'AWAITING_PAYMENT'); assert.ok(order); order.status = 'PAID'; order.payment = null; order.items[0].status = 'PAID'; order.items[0].ticket = { id: 'ticket-' + order.id, status: 'PAID', short_code: 'DEMO-' + order.id, qrcode_token: 'DEMO-PRIVATE-' + order.id }; return respond({ message: 'Confirmado.' }); }
      if (route === '/event-orders/me') return respond({ data: orders.filter(order => order.owner === buyer.sub) });
      if (route.startsWith('/event-orders/')) { const order = orders.find(order => order.id === route.split('/')[2] && order.owner === buyer.sub); return order ? respond({ data: order }) : respond({ message: 'Pedido não encontrado.' }, 404); }
      return respond({ message: 'Unknown local fixture route.' }, 404);
    } catch (error) { errors.push(String(error)); respond({ message: error.message }, 500); }
  });
  await new Promise(resolve => fixture.listen(5215, '127.0.0.1', resolve));
  const { startPublicEventPreview } = await import(pathToFileURL(path.join(root, 'scripts/preview-event-public.mjs')).href);
  preview = await startPublicEventPreview({ port: 5216, apiOrigin: API });
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--disable-background-networking', '--no-first-run'] });
  const ownerContext = await browser.createBrowserContext(); owner = await ownerContext.newPage(); await owner.setViewport({ width: 390, height: 844 }); await observe(owner);
  await owner.goto(URL, { waitUntil: 'networkidle0' }); await owner.waitForSelector('form.ec-checkout .ec-participants');
  assert.equal(await owner.$eval('.event-hero-facts span', node => node.textContent), '23 de janeiro de 2027');
  await check(owner, 'Comprar para uma caravana'); await fill(owner, 'Nome da caravana', 'Rascunho da ida'); await fill(owner, 'Nome completo', 'Rascunho Pessoa Um', 0); await fill(owner, 'Nome completo', 'Rascunho Pessoa Dois', 1);
  await owner.waitForSelector('.ec-autosave'); await click(owner, 'Minhas compras'); await owner.waitForSelector('.ec-orders'); await click(owner, 'Inscrever-se');
  await owner.waitForFunction(() => [...document.querySelectorAll('.ec-participants input')].some(input => input.value === 'Rascunho Pessoa Dois'));
  const saved = await owner.evaluate(() => JSON.parse(sessionStorage.getItem('faithhub:event-draft:org_individual_qa:event_individual_qa:buyer-preview')));
  assert.deepEqual(saved.participants.map(p => p.name), ['Rascunho Pessoa Um', 'Rascunho Pessoa Dois']); assert.equal(saved.payment, undefined); assert.equal(saved.card, undefined);
  await click(owner, 'Organizar caravana'); await fill(owner, 'Nome da caravana', 'Caravana Caminhos'); await fill(owner, 'Cidade ou origem (opcional)', 'Comunidade local'); await click(owner, 'Criar caravana');
  await owner.waitForSelector('.ec-caravan-panel'); assert.equal(orders.length, 0);
  await click(owner, 'Gerar link de adesão'); await owner.waitForFunction(() => [...document.querySelectorAll('input')].some(input => input.value.includes('?caravana=')));
  const first = await participant('ana@example.test', 'Ana Participante', false), second = await participant('bruno@example.test', 'Bruno Autorizado', true);
  assert.equal(posts[0].share_name_with_coordinator, false); assert.equal(posts[1].share_name_with_coordinator, true); assert.ok(orders.every(order => order.total_cents === 1000));
  await click(owner, 'Atualizar caravana'); await owner.waitForFunction(() => document.querySelector('.ec-caravan-panel').textContent.includes('Bruno Autorizado'));
  const text = await owner.$eval('.ec-caravan-panel', node => node.textContent); assert.doesNotMatch(text, /Ana Participante|ana@example|bruno@example|DEMO-PRIVATE-|R\$|CPF/); assert.match(text, /1 participante não compartilhou/);
  doc.theme.background_color = '#000000'; doc.theme.primary_color = '#f4e8c1'; eventDate = '2027-01-23T00:00:00.000Z';
  await owner.reload({ waitUntil: 'networkidle0' }); assert.equal(await owner.$eval('.event-hero-facts span', node => node.textContent), '23 de janeiro de 2027');
  const contrast = await owner.evaluate(() => {
    const rgb = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    const luminance = color => { const v = rgb(color); return v[0] * .2126 + v[1] * .7152 + v[2] * .0722; };
    const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + .05) / (Math.min(luminance(a), luminance(b)) + .05);
    const canvas = getComputedStyle(document.querySelector('.event-public')).backgroundColor;
    return { about: ratio(getComputedStyle(document.querySelector('.event-about p')).color, canvas), location: ratio(getComputedStyle(document.querySelector('.event-location p')).color, canvas), footer: ratio(getComputedStyle(document.querySelector('.event-footer p')).color, canvas), cta: ratio(getComputedStyle(document.querySelector('.event-button')).color, getComputedStyle(document.querySelector('.event-button')).backgroundColor) };
  });
  assert.ok(Object.values(contrast).every(value => value >= 4.5), JSON.stringify(contrast));
  await click(owner, 'Minhas compras'); await owner.waitForSelector('.ec-group-list'); await owner.evaluate(() => [...document.querySelectorAll('.ec-group-list button')].find(button => button.querySelector('strong')?.textContent === 'Caravana Caminhos').click()); await owner.waitForSelector('.ec-caravan-panel');
  const controlContrast = await owner.evaluate(() => {
    const lum = color => { const v = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(n => { n /= 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }); return v[0] * .2126 + v[1] * .7152 + v[2] * .0722; };
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
    const eyebrow = document.querySelector('.ec-caravan-panel .ec-eyebrow'), revoke = document.querySelector('.ec-caravan-invitations button');
    return [ratio(getComputedStyle(eyebrow).color, 'rgb(255,255,255)'), ratio(getComputedStyle(revoke).color, getComputedStyle(revoke.closest('.ec-card')).backgroundColor)];
  });
  assert.ok(controlContrast.every(value => value >= 4.5), JSON.stringify(controlContrast));
  assert.equal(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await owner.evaluate(() => window.scrollTo(0, 0)); await owner.screenshot({ path: '/private/tmp/faith-events-caravan-individual-owner-mobile.png', fullPage: true });
  await first.page.evaluate(() => window.scrollTo(0, 0)); await first.page.screenshot({ path: '/private/tmp/faith-events-caravan-individual-member-mobile.png', fullPage: true });
  enabled = false; await owner.reload({ waitUntil: 'networkidle0' }); assert.equal(await owner.evaluate(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Organizar caravana')), false);
  await click(owner, 'Minhas compras'); await owner.waitForSelector('.ec-group-list'); await owner.evaluate(() => [...document.querySelectorAll('.ec-group-list button')].find(button => button.querySelector('strong')?.textContent === 'Caravana Caminhos').click()); await owner.waitForSelector('.ec-caravan-panel');
  assert.equal(await owner.evaluate(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Gerar link de adesão')), false); await click(owner, 'Revogar convite'); await owner.waitForFunction(() => document.body.textContent.includes('Convite revogado'));
  await first.page.reload({ waitUntil: 'networkidle0' }); await first.page.waitForFunction(() => document.body.textContent.includes('Este convite não está mais disponível.')); assert.equal(await first.page.$('form.ec-checkout .ec-participants'), null);
  await click(first.page, 'Continuar sem este convite'); await first.page.waitForSelector('form.ec-checkout .ec-participants'); assert.equal(new global.URL(first.page.url()).searchParams.has('caravana'), false);
  await click(first.page, 'Minhas compras'); await first.page.waitForSelector('.ec-order-link'); await click(first.page, 'Inscrever-se'); await first.page.waitForSelector('form.ec-checkout .ec-participants'); assert.equal(await first.page.$('.ec-invitation-card'), null); assert.equal(await first.page.evaluate(() => document.body.textContent.includes('Este convite não está mais disponível.')), false);
  await click(first.page, 'Minhas compras'); await first.page.waitForSelector('.ec-order-link'); assert.equal(await first.page.$$eval('.ec-order-link', nodes => nodes.length), 1); await first.page.click('.ec-order-link'); await first.page.waitForSelector('.ec-ticket img');
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  console.log('PASS: group creation without stock, canonical invite, two isolated buyer identities, one order/normal price per participant, optional name consent, private coordinator panel, flag-off history, revocation and owned tickets preserved.');
})().catch(async error => { console.error(error, errors, external); process.exitCode = 1; if (owner) await owner.screenshot({ path: '/private/tmp/faith-events-caravan-individual-error.png', fullPage: true }).catch(() => {}); }).finally(async () => { await browser?.close(); await preview?.close(); if (fixture) await new Promise(resolve => fixture.close(resolve)); });
