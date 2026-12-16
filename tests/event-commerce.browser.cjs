// Real React flows, isolated API/Cognito mocks. No network access to a church or gateway.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '..'), port = 5198, origin = `http://127.0.0.1:${port}`;
const mock = path.join(root, '.event-auth-test.ts'), config = path.join(root, '.event-test.config.mjs');
let server, browser, page, log = '', published = true, confirmed = false, attempts = 0;
const writes = [], requests = [], errors = [];
const payload = { organization_id: 'church-event-test', event_id: 'event-test', organization_name: 'Comunidade Esperança', revision: 1,
  event: { title: 'Encontro de Comunidades', description: 'Um encontro para caminhar juntos.', start_date: '2027-01-15T18:00:00Z', location: 'Centro de Encontros' },
  document: { schema_version: 1, theme: { primary_color: '#0f766e', background_color: '#f8fafc' }, blocks: [{ id: 'hero', type: 'hero', visible: true, content: { title: 'Juntos, seguimos mais longe', cta_label: 'Quero participar' } }, { id: 'about', type: 'about', visible: true, content: { title: 'Nosso encontro', text: 'Toda a comunidade é bem-vinda.' } }, { id: 'tickets', type: 'tickets', visible: true, content: { title: 'Garanta sua participação' } }, { id: 'footer', type: 'footer', visible: true, content: { text: 'Organização: Comunidade Esperança.' } }] }, features: { checkout: true, caravans: true } };
const offers = { event_id: 'event-test', offers: [{ lot_id: 'lot-test', name: 'Primeiro lote', category_name: 'Geral', price_cents: 1000, available_capacity: 30, offer_version: 'reviewed-offer-v1' }], caravan_enabled: true, can_checkout: true, payment_methods: ['PIX', 'FREE'], caravan_rules: { min_size: 2, max_size: 10, discount_bps: 500 } };
const order = () => ({ id: 'order-test', event_id: 'event-test', event_title: 'Encontro de Comunidades', status: confirmed ? 'PAID' : 'AWAITING_PAYMENT', total_cents: 1900, financial_access: true, currency: 'BRL', expires_at: '2027-01-15T17:00:00Z', payment: confirmed ? null : { pix_copy_paste: 'ISOLATED-PIX-CODE' }, caravan: { id: 'caravan-test', name: 'Caravana Esperança' }, items: ['Ana Silva', 'Bruno Souza'].map((name, i) => ({ id: `item-${i}`, attendee_name: name, status: confirmed ? 'PAID' : 'RESERVED', amount_cents: 950, ticket: confirmed ? { id: `ticket-${i}`, qrcode_token: `TEST-TICKET-${i}`, short_code: `FH-00000${i}`, status: 'PAID' } : null })) });
async function click(text) {
  const found = await page.evaluate(text => { const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text); button?.click(); return Boolean(button); }, text); assert.ok(found, `Button: ${text}`);
}
async function fill(label, value, index = 0) {
  const input = await page.evaluateHandle(({ label, index }) => [...document.querySelectorAll('label')].filter(l => l.childNodes[0]?.textContent.trim() === label)[index]?.querySelector('input,textarea'), { label, index });
  assert.ok(input.asElement(), `Input: ${label} ${index}`); await input.asElement().type(value);
}
async function check(text) {
  const found = await page.evaluate(text => { const label = [...document.querySelectorAll('label')].find(l => l.textContent.trim() === text); label?.querySelector('input')?.click(); return Boolean(label); }, text); assert.ok(found, `Checkbox: ${text}`);
}
(async () => {
  fs.writeFileSync(mock, `let signed=false;const ready=()=>!window.location.search.includes('new_buyer')||signed;export async function getCurrentUser(){return {userId:'buyer-test',username:'buyer@example.test',signInDetails:{loginId:'buyer@example.test'}};}export async function fetchAuthSession(){if(!ready())return {};return {tokens:{idToken:{toString:()=> 'verified-test-buyer',payload:{sub:'buyer-test',name:'Responsável Teste',email:'buyer@example.test',email_verified:true}}}};}export async function signIn(){signed=true;return {isSignedIn:true,nextStep:{signInStep:'DONE'}};}export async function confirmSignIn(){return {isSignedIn:true};}export async function signUp({options}){window.__eventSignups=(window.__eventSignups||0)+1;window.__eventSignupAttributes=options.userAttributes;if(!/^\\+[1-9]\\d{6,14}$/.test(options.userAttributes.phone_number||''))throw Error('phone_number obrigatório em E.164');return {isSignUpComplete:false};}export async function confirmSignUp(){}export async function signOut(){}export async function resendSignUpCode(){}export async function resetPassword(){}export async function confirmResetPassword(){}`);
  fs.writeFileSync(config, `import {defineConfig} from 'vite';import react from '@vitejs/plugin-react';export default defineConfig({plugins:[react()],server:{hmr:false,watch:null},resolve:{alias:{'aws-amplify/auth':${JSON.stringify(mock)}}}});`);
  server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--config', config], { cwd: root, env: { ...process.env, VITE_EVENTS_API_URL: 'https://events-api.example.test' }, stdio: 'pipe' });
  server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
  for (let i = 0; i < 80; i++) { try { if ((await fetch(origin)).ok) break; } catch {} if (server.exitCode !== null) throw new Error(log); await new Promise(resolve => setTimeout(resolve, 100)); }
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--disable-background-networking', '--no-first-run', '--no-default-browser-check'] });
  page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 });
  page.on('pageerror', e => errors.push(e.message)); await page.setRequestInterception(true);
  page.on('request', async request => {
    const url = new URL(request.url());
    if (url.origin === origin) return request.continue();
    if (url.origin !== 'https://events-api.example.test') return request.abort();
    requests.push({ method: request.method(), path: url.pathname, org: url.searchParams.get('organization_id'), auth: request.headers().authorization });
    const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization,Content-Type,x-organization-id', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }, body: JSON.stringify(data) });
    if (request.method() === 'OPTIONS') return json({}, 200);
    if (url.pathname.endsWith('/purchase-context')) { assert.equal(request.headers().authorization, 'Bearer verified-test-buyer'); return json({ data: { organization_id: payload.organization_id, event_id: payload.event_id, organization_name: payload.organization_name } }); }
    if (url.pathname.startsWith('/public/events/')) return published ? json({ data: payload }) : json({ message: 'Not published' }, 404);
    assert.equal(url.searchParams.get('organization_id'), payload.organization_id);
    if (url.pathname.endsWith('/offers')) return json(offers);
    assert.equal(request.headers().authorization, 'Bearer verified-test-buyer');
    if (url.pathname === '/event-orders' && request.method() === 'POST') { const body = JSON.parse(request.postData()); writes.push(body); attempts++; if (attempts === 1) return json({ message: 'Resposta interrompida' }, 500); return json({ data: order() }, 201); }
    if (url.pathname === '/event-orders/me') return json({ data: [order()] });
    if (url.pathname === '/event-caravans/me') return json({ data: attempts > 1 ? [{ id: 'caravan-test', name: 'Caravana Esperança', event_id: 'event-test', status: 'ACTIVE', participants_count: 2, checked_in_count: 1 }] : [] });
    if (url.pathname === '/event-orders/order-test') return json({ data: order() });
    if (url.pathname.endsWith('/cancel')) { assert.equal(url.pathname, '/event-orders/order-test/items/item-0/cancel'); writes.push(JSON.parse(request.postData())); return json({ data: { status: 'CANCELLATION_REQUESTED' } }); }
    if (url.pathname.endsWith('/transfer')) return json({ data: { claim_token: 'PRIVATE-TRANSFER-CODE', expires_at: '2027-01-15T17:00:00Z' } });
    return json({ message: 'Unknown isolated route' }, 404);
  });
  await page.goto(`${origin}/e/comunidade/encontro`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.ec-checkout select');
  assert.equal(await page.$('.site-header'), null); assert.equal(await page.$('.acq-public-callout'), null);
  assert.equal(await page.$eval('h1', node => node.textContent), payload.event.title);
  await check('Comprar para uma caravana'); await fill('Nome da caravana', 'Caravana Esperança');
  assert.equal(await page.$$eval('.ec-participants input[required]', inputs => inputs.every(input => input.value === '')), true);
  await fill('Nome completo', 'Ana Silva', 0); await fill('Nome completo', 'Bruno Souza', 1);
  await check('Conferi participantes, lote e valor total.');
  await click('Reservar e pagar R$ 19,00 com Pix');
  await page.waitForFunction(() => document.body.textContent.includes('Não foi possível confirmar a resposta.'));
  assert.equal(await page.$eval('.ec-checkout fieldset', node => node.disabled), true);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.textContent.includes('Há uma tentativa anterior neste navegador.'));
  await click('Consultar / repetir esta intenção'); await page.waitForSelector('.ec-payment textarea');
  assert.deepEqual(writes[0], writes[1]); assert.equal(writes[1].participants.length, 2); assert.equal(writes[1].participants[0].name, 'Ana Silva'); assert.equal(writes[1].participants[1].email, undefined);
  assert.equal(await page.$('.ec-ticket img'), null); assert.equal(await page.$eval('.ec-payment textarea', node => node.value), 'ISOLATED-PIX-CODE');
  confirmed = true; await click('Atualizar pedido'); await page.waitForFunction(() => document.querySelectorAll('.ec-ticket img').length === 2);
  await click('Solicitar cancelamento de Ana'); await click('Enviar solicitação');
  await page.waitForFunction(() => document.body.textContent.includes('Solicitação registrada.'));
  assert.deepEqual(writes[2], {});
  await page.setViewport({ width: 390, height: 844 }); await page.screenshot({ path: '/tmp/faith-hubs-event-checkout-mobile.png', fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  published = false; await page.reload({ waitUntil: 'networkidle0' }); await page.waitForSelector('.ec-order-link');
  assert.match(await page.$eval('h1', node => node.textContent), /Página indisponível/); await page.screenshot({ path: '/tmp/faith-hubs-event-recovery-mobile.png', fullPage: true });
  assert.ok(requests.some(r => r.path.endsWith('/purchase-context') && r.auth));
  published = true; await page.goto(`${origin}/e/comunidade/encontro?new_buyer=1`, { waitUntil: 'networkidle0' });
  assert.equal(await page.$('form[aria-label="Conta do comprador"] input[type="tel"]'), null);
  await click('Criar uma conta'); await fill('Seu nome completo', 'Novo Comprador'); await fill('Seu e-mail', 'new@example.test'); await fill('Senha', 'Synthetic-Password-123!');
  assert.match(await page.$eval('form[aria-label="Conta do comprador"]', form => form.textContent), /8 caracteres, com letras maiúsculas e minúsculas, número e símbolo/);
  await click('Criar conta'); assert.equal(await page.evaluate(() => window.__eventSignups || 0), 0);
  await fill('Seu celular', '123'); await click('Criar conta');
  await page.waitForFunction(() => document.body.textContent.includes('Informe um celular válido'));
  assert.equal(await page.evaluate(() => window.__eventSignups || 0), 0);
  await page.$eval('input[type="tel"]', input => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, ''); input.dispatchEvent(new Event('input', { bubbles: true })); });
  await fill('Seu celular', '(11) 99999-0000');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: '/private/tmp/faith-events-signup-mobile.png', fullPage: true });
  await click('Criar conta');
  await page.waitForFunction(() => document.body.textContent.includes('Código de confirmação')); await fill('Código de confirmação', '123456'); await click('Confirmar');
  await page.waitForFunction(() => document.body.textContent.includes('Comprando como')); assert.equal(await page.evaluate(() => window.__eventSignups), 1);
  assert.deepEqual(await page.evaluate(() => window.__eventSignupAttributes), { email: 'new@example.test', name: 'Novo Comprador', phone_number: '+5511999990000' });
  assert.equal(requests.some(r => /members|self-register|proposals|saas/.test(r.path)), false);
  assert.deepEqual(errors, []); console.log('PASS: caravana N, pagador separado, retry idempotente, Pix pendente sem QR, confirmação com QR individual, cancelamento por item, mobile e recuperação após despublicação.');
})().catch(async error => { console.error(error); console.error('Page errors:', errors, 'Requests:', requests); if (page) { console.error((await page.content()).slice(-10000)); await page.screenshot({ path: '/tmp/faith-hubs-event-test-error.png', fullPage: true }); } process.exitCode = 1; }).finally(async () => { await browser?.close(); server?.kill('SIGTERM'); for (const file of [mock, config]) if (fs.existsSync(file)) fs.unlinkSync(file); });
