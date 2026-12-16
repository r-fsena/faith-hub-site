// QA of the persistent localhost preview. Uses the shared in-memory fixture, never cloud endpoints.
// Servers must already be running. The fixture is reset at the end; the servers stay running.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const puppeteer = require('puppeteer-core');

const CENTRAL = 'http://127.0.0.1:5203', API = CENTRAL + '/api', PUBLIC = 'http://127.0.0.1:5206';
const PAGE = PUBLIC + '/e/igreja-preview/encontro-preview';
const ORG = 'org_preview', EVENT = 'event-preview';
const BUYER = 'local-buyer-preview', ADMIN = 'demoAdmin-token:ADMIN', MASTER = 'demoAdmin-token:SUPERADMIN';
const allowedOrigins = new Set([CENTRAL, PUBLIC, 'http://127.0.0.1:5204']);
const evidence = { kind: 'LOCAL_SIMULATION_ONLY', public_page: PAGE, central: CENTRAL, checks: [], external_requests: [], page_errors: [], console_errors: [] };
let browser, page;

async function api(route, { method = 'GET', body, token = BUYER, bytes, type } = {}) {
  const url = new URL(route.startsWith('http:') ? route : API + route);
  assert.equal(url.origin, CENTRAL, 'QA may only call the localhost fixture');
  const response = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': type || 'application/json' }, body: bytes || (body === undefined ? undefined : JSON.stringify(body)) });
  const result = await response.json();
  assert.ok(response.ok, `${method} ${url.pathname}: ${response.status} ${result.message || ''}`);
  return result.data ?? result;
}
async function button(text, scope = 'button') {
  const found = await page.evaluate(({ text, scope }) => { const node = [...document.querySelectorAll(scope)].find(button => button.textContent.trim() === text); node?.click(); return Boolean(node); }, { text, scope });
  assert.ok(found, `Button: ${text}`);
}
async function fill(label, value, index = 0) {
  const input = await page.evaluateHandle(({ label, index }) => [...document.querySelectorAll('label')].filter(node => node.childNodes[0]?.textContent.trim() === label)[index]?.querySelector('input,textarea'), { label, index });
  assert.ok(input.asElement(), `Input: ${label}`); await input.asElement().type(value);
}
async function checkbox(text) {
  assert.equal(await page.evaluate(text => { const node = [...document.querySelectorAll('label')].find(node => node.textContent.trim() === text)?.querySelector('input'); node?.click(); return Boolean(node); }, text), true, text);
}
async function screenshot(name) {
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => { window.scrollTo({ top: 0, behavior: 'instant' }); return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Mobile layout must not overflow horizontally');
  const path = `/private/tmp/faith-events-demo-${name}.png`;
  await page.screenshot({ path, fullPage: true });
  return path;
}
function observe(target) {
  target.on('pageerror', error => evidence.page_errors.push(error.message));
  target.on('console', message => { if (message.type() === 'error') evidence.console_errors.push(message.text()); });
  return target.setRequestInterception(true).then(() => target.on('request', request => {
    const url = new URL(request.url());
    if (['data:', 'blob:', 'about:'].includes(url.protocol) || allowedOrigins.has(url.origin)) return request.continue();
    evidence.external_requests.push(request.url()); return request.abort();
  }));
}

(async () => {
  const state = await api('/__preview/state'); assert.equal(state.page_published, true, 'Begin with a published demo event');
  const policy = await api('/event-platform/settings?organization_id=global', { token: MASTER });
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--disable-background-networking', '--no-first-run', '--no-default-browser-check'] });
  page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 }); await observe(page);
  await page.goto(PAGE, { waitUntil: 'networkidle0' });
  await page.waitForSelector('form.ec-checkout select');
  assert.match(await page.$eval('.preview-note', node => node.textContent), /SIMULAÇÃO LOCAL/);
  assert.match(await page.$eval('h1', node => node.textContent), /Encontro de Comunidades/);
  assert.equal(await page.$('.acq-public-callout'), null);
  evidence.checks.push('Published event uses real PublicEventPage with an explicit local-simulation banner');

  const offers = await api(`/events/${EVENT}/offers?organization_id=${ORG}`);
  const offer = offers.offers[0]; assert.ok(offer && offer.available_capacity >= 2);
  const expectedTotal = Math.round(offer.price_cents * 2 * (10000 - offers.caravan_rules.discount_bps) / 10000);
  const caravanName = 'Caravana Horizonte QA';
  await checkbox('Comprar para uma caravana');
  await fill('Nome da caravana', caravanName);
  assert.equal(await page.$$eval('.ec-participants input[required]', inputs => inputs.every(input => input.value === '')), true, 'Buyer must not silently become an attendee');
  await fill('Nome completo', 'Maria Demonstração', 0); await fill('Nome completo', 'João Demonstração', 1);
  await checkbox('Conferi participantes, lote e valor total.');
  await page.waitForFunction(() => !document.querySelector('form.ec-checkout:has(.ec-participants) > button[type="submit"]')?.disabled);
  await page.click('form.ec-checkout:has(.ec-participants) > button[type="submit"]');
  await page.waitForSelector('.ec-payment textarea');
  const orders = await api(`/event-orders/me?organization_id=${ORG}`);
  let order = orders.find(order => order.caravan?.name === caravanName); assert.ok(order);
  assert.equal(order.status, 'AWAITING_PAYMENT'); assert.equal(order.items.length, 2); assert.equal(order.total_cents, expectedTotal);
  assert.equal(order.settlement, undefined, 'Buyer payload must not expose settlement');
  const staffPending = (await api(`/events/${EVENT}/orders?organization_id=${ORG}`, { token: MASTER })).find(row => row.id === order.id);
  assert.equal(staffPending.settlement.platform_fee_bps, policy.platform_fee_bps); assert.equal(staffPending.settlement.policy_revision, policy.revision);
  assert.equal(staffPending.settlement.platform_fee_cents, Math.round(expectedTotal * policy.platform_fee_bps / 10000));
  assert.ok(order.items.every(item => item.ticket === null)); assert.equal(await page.$('.ec-ticket img'), null);
  assert.match(await page.$eval('.ec-payment textarea', node => node.value), /SIMULACAO-LOCAL-SEM-VALOR/);
  evidence.pending_screenshot = await screenshot('caravan-pending-mobile');
  evidence.checks.push('Two distinct participants reserve atomically at the real offer total, with the configured platform-fee snapshot and no admission QR before payment');

  await page.$eval('.preview-note details', node => { node.open = true; });
  await button('Confirmar último Pix simulado');
  await page.waitForFunction(() => document.querySelector('.preview-note [role="status"]')?.textContent.includes('Pagamento simulado confirmado'));
  await button('Atualizar pedido');
  await page.waitForFunction(() => document.querySelectorAll('.ec-ticket img').length === 2);
  order = await api(`/event-orders/${order.id}?organization_id=${ORG}`);
  assert.equal(order.status, 'PAID'); assert.ok(order.items.every(item => item.ticket?.status === 'PAID'));
  assert.equal(new Set(order.items.map(item => item.ticket.qrcode_token)).size, 2);
  assert.ok(order.items.every(item => item.ticket.qrcode_token.startsWith('DEMO-SEM-VALIDADE-')));
  const financialSnapshot = structuredClone((await api(`/events/${EVENT}/orders?organization_id=${ORG}`, { token: MASTER })).find(row => row.id === order.id).settlement);
  await page.$eval('.preview-note details', node => { node.open = false; });
  evidence.paid_screenshot = await screenshot('caravan-paid-mobile');
  evidence.checks.push('The preview-only confirmation updates the shared order to PAID and renders two distinct local QR images');

  await button('Minhas compras', '.event-purchase-tabs button');
  await page.waitForSelector('.ec-group-list');
  assert.match(await page.$eval('.ec-group-list', node => node.textContent), /Caravana Esperança/);
  assert.match(await page.$eval('.ec-group-list', node => node.textContent), /Caravana Horizonte QA/);
  assert.equal(await page.evaluate(name => { const node = [...document.querySelectorAll('.ec-group-list button')].find(node => node.querySelector('strong')?.textContent === name); node?.click(); return Boolean(node); }, caravanName), true);
  assert.equal(await page.$$eval('.ec-order-link', nodes => nodes.length), 1);
  evidence.wallet_screenshot = await screenshot('wallet-mobile');
  await button('Inscrever-se', '.event-purchase-tabs button');
  await page.waitForSelector('form.ec-checkout select'); await checkbox('Comprar para uma caravana');
  const groupSelect = await page.evaluateHandle(() => [...document.querySelectorAll('label')].find(node => node.childNodes[0]?.textContent.trim() === 'Caravana')?.querySelector('select'));
  assert.ok(groupSelect.asElement()); await groupSelect.asElement().select(order.caravan.id);
  await page.waitForFunction(() => [...document.querySelectorAll('label')].find(node => node.childNodes[0]?.textContent.trim() === 'Nome da caravana')?.querySelector('input')?.readOnly === true);
  evidence.checks.push('The wallet aggregates seed/new caravans, filters their orders, and allows selecting an existing caravan for another purchase');

  const upload = await api(`/upload-url?organization_id=${ORG}&filename=qa-local.png&contentType=image%2Fpng`, { token: ADMIN });
  assert.ok(upload.fileUrl.startsWith('https://preview-media.faithhubs.test/'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1cAAAAASUVORK5CYII=', 'base64');
  await api(upload.uploadUrl, { method: 'PUT', bytes: png, type: 'image/png', token: ADMIN });
  const originalPage = await api(`/events/${EVENT}/page?organization_id=${ORG}`, { token: ADMIN });
  const document = structuredClone(originalPage.document), marker = 'Conteúdo publicado na simulação compartilhada QA';
  document.blocks.find(block => block.type === 'about').content.text = marker;
  document.blocks.find(block => block.type === 'hero').content.images = [{ image_url: upload.fileUrl, alt: 'Capa enviada durante a validação local' }];
  Object.assign(document.blocks.find(block => block.type === 'gallery'), { visible: true, content: { title: 'Imagem de teste enviada no Studio', items: [{ image_url: upload.fileUrl, alt: 'Imagem fictícia enviada para a prévia local' }] } });
  const draft = await api(`/events/${EVENT}/page`, { method: 'PUT', token: ADMIN, body: { organization_id: ORG, expected_revision: originalPage.revision, document } });
  const before = await api('/public/events/igreja-preview/encontro-preview');
  assert.notEqual(before.document.blocks.find(block => block.type === 'about').content.text, marker);
  await api(`/events/${EVENT}/page/publish`, { method: 'POST', token: ADMIN, body: { organization_id: ORG, expected_revision: draft.revision } });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(marker => document.body.textContent.includes(marker), {}, marker);
  await page.waitForFunction(() => document.querySelector('.event-hero-image')?.complete && document.querySelector('.event-hero-image')?.naturalWidth > 0);
  const imageSrc = await page.$eval('.event-hero-image', node => node.currentSrc);
  assert.equal(imageSrc, API + '/demo-media' + new URL(upload.fileUrl).pathname);
  await page.$eval('.event-gallery', node => node.scrollIntoView());
  await page.waitForFunction(() => [...document.querySelectorAll('.event-gallery img')].every(node => node.complete && node.naturalWidth > 0));
  const stableOrder = (await api(`/events/${EVENT}/orders?organization_id=${ORG}`, { token: MASTER })).find(row => row.id === order.id); assert.deepEqual(stableOrder.settlement, financialSnapshot);
  evidence.published_screenshot = await screenshot('published-mobile');
  evidence.checks.push('An in-memory image upload and draft remain private until publication; the real LP then renders the published text and the fake HTTPS image through the localhost media override');
  evidence.checks.push('Publishing content preserves the existing financial snapshot; no platform percentage was changed');

  assert.deepEqual(evidence.external_requests, []); assert.deepEqual(evidence.page_errors, []); assert.deepEqual(evidence.console_errors, []);
  evidence.success = true;
})().catch(async error => {
  evidence.success = false; evidence.error = error.stack || String(error);
  console.error(error);
  if (page) { console.error('Page errors:', evidence.page_errors, 'Console errors:', evidence.console_errors, 'External:', evidence.external_requests); await page.screenshot({ path: '/private/tmp/faith-events-demo-qa-error.png', fullPage: true }).catch(() => {}); }
  process.exitCode = 1;
}).finally(async () => {
  try {
    await api('/__preview/reset', { method: 'POST', body: {} }); evidence.fixture_reset = true;
    if (browser) { const central = await browser.newPage(); await central.setViewport({ width: 390, height: 844 }); await observe(central); await central.goto(CENTRAL, { waitUntil: 'networkidle0' }); await central.screenshot({ path: '/private/tmp/faith-events-demo-central-mobile.png', fullPage: true }); evidence.central_screenshot = '/private/tmp/faith-events-demo-central-mobile.png'; }
  } catch (error) { evidence.cleanup_error = String(error); process.exitCode = 1; }
  if (evidence.external_requests.length || evidence.page_errors.length || evidence.console_errors.length) { evidence.success = false; process.exitCode = 1; }
  fs.writeFileSync('/private/tmp/faith-events-demo-qa.json', JSON.stringify(evidence, null, 2) + '\n');
  await browser?.close();
  if (evidence.success) console.log('PASS: persistent shared preview — caravan/Pix/QR, wallet/group reuse, configured fee snapshot, upload/draft/publish, local media and zero external requests. Fixture reset; servers remain running.');
});
