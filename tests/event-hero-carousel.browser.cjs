// Real React carousel with local image fixtures. No Cognito, API, gateway or external media.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '..'), port = 5199, origin = `http://127.0.0.1:${port}`;
const entry = path.join(root, '.carousel-test.tsx'), html = path.join(root, '.carousel-test.html'), config = path.join(root, '.carousel-test.config.mjs');
let server, browser, page, log = '';
const errors = [], outside = [];
const waitIndex = async n => page.waitForFunction(n => document.querySelector('.event-hero-pagination button[aria-current="true"]')?.getAttribute('aria-label') === `Ir para a imagem ${n}`, {}, n);

async function open(mode = 'eight', viewport = { width: 1280, height: 900 }) {
  if (page) await page.close();
  page = await browser.newPage(); await page.setViewport(viewport);
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => { const url = new URL(request.url()); if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return request.continue(); outside.push(request.url()); return request.abort(); });
  await page.goto(`${origin}/.carousel-test.html?mode=${mode}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.event-hero');
}
async function swipe(dx, dy = 0) {
  const rect = await page.$eval('.event-hero', node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width }; });
  const x = dx < 0 ? rect.left + rect.width - 35 : rect.left + 35, y = rect.top + 55;
  const cdp = await page.createCDPSession();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx / 2, y: y + dy / 2, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach();
}
(async () => {
  for (const file of [entry, html, config]) assert.equal(fs.existsSync(file), false, `Refusing to overwrite ${file}`);
  fs.writeFileSync(entry, `import React from 'react';import{createRoot}from'react-dom/client';import{EventHeroCarousel}from'./src/event-commerce/EventHeroCarousel';import{heroImages}from'./src/event-commerce/publicEvent';import'./src/pages/public-event.css';const mode=new URLSearchParams(location.search).get('mode');const many=Array.from({length:8},(_,i)=>({image_url:location.origin+'/qa-slide-'+(i+1)+'.svg',alt:'Capa ilustrativa '+(i+1)}));const content=mode==='legacy'?{image_url:location.origin+'/qa-slide-legacy.svg'}:mode==='empty'?{}:mode==='single'?{images:many.slice(0,1)}:{images:many,image_url:location.origin+'/qa-slide-legacy.svg'};function Harness(){const[enabled,setEnabled]=React.useState(mode!=='off');window.__carouselEnabled=setEnabled;window.__originalImages=many;return <main><button id="before">Antes da capa</button><EventHeroCarousel images={heroImages(content,mode==='legacy'?'https://unused.example.test/event.jpg':undefined)} enabled={enabled} label="Capas do encontro"><div className="event-hero-copy"><span>Comunidade de demonstração</span><h1>Um encontro para caminhar juntos</h1><p>As capas mudam somente quando você escolhe.</p><a id="cta" href="#after">Quero participar</a></div></EventHeroCarousel><button id="after">Depois da capa</button></main>;}createRoot(document.getElementById('root')).render(<Harness/>);`);
  fs.writeFileSync(html, '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>body{margin:0;background:#f8fafc;font:16px system-ui;color:#172b38}main{max-width:1180px;margin:auto}.event-hero-copy{padding:55px}h1{max-width:780px}a{color:white}.event-hero-copy p{color:white}@media(max-width:680px){.event-hero-copy{padding:30px 24px}}</style></head><body><div id="root"></div><script type="module" src="/.carousel-test.tsx"></script></body></html>');
  fs.writeFileSync(config, `import{defineConfig}from'vite';import react from'@vitejs/plugin-react';export default defineConfig({envFile:false,plugins:[react(),{name:'local-qa-images',configureServer(server){server.middlewares.use((req,res,next)=>{if(!req.url.startsWith('/qa-slide-'))return next();res.setHeader('Content-Type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700"><defs><linearGradient id="a"><stop stop-color="#e4d8bc"/><stop offset="1" stop-color="#83b9b4"/></linearGradient></defs><rect width="1200" height="700" fill="url(#a)"/><text x="700" y="400" font-size="180" fill="#ffffff80">'+req.url.match(/qa-slide-(.+)\\.svg/)[1]+'</text></svg>');});}}],server:{hmr:false,watch:null},cacheDir:'node_modules/.vite-carousel-qa'});`);
  server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--config', config], { cwd: root, stdio: 'pipe' });
  server.stdout.on('data', chunk => log += chunk); server.stderr.on('data', chunk => log += chunk);
  for (let i = 0; i < 80; i++) { try { if ((await fetch(origin + '/.carousel-test.html')).ok) break; } catch {} if (server.exitCode !== null) throw Error(log); await new Promise(resolve => setTimeout(resolve, 100)); }
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--disable-background-networking', '--no-first-run'] });
  await open(); await waitIndex(1);
  assert.equal(await page.$$eval('.event-hero-pagination button', nodes => nodes.length), 8);
  assert.equal(await page.$eval('.event-hero-slide:not([hidden]) img', node => node.alt), 'Capa ilustrativa 1');
  assert.equal(await page.$eval('.event-hero-slide img', node => node.fetchPriority), 'high');
  assert.equal(await page.$$eval('.event-hero-slide[hidden] img', nodes => nodes.every(node => node.loading === 'lazy' && node.fetchPriority === 'low')), true);
  await page.focus('.event-hero'); await page.keyboard.press('ArrowRight'); await waitIndex(2);
  await page.keyboard.press('End'); await waitIndex(8); await page.keyboard.press('ArrowRight'); await waitIndex(1);
  await page.keyboard.press('ArrowLeft'); await waitIndex(8); await page.keyboard.press('Home'); await waitIndex(1);
  await page.click('[aria-label="Ir para a imagem 4"]'); await waitIndex(4);
  await page.click('[aria-label="Próxima imagem"]'); await waitIndex(5);
  await page.click('[aria-label="Imagem anterior"]'); await waitIndex(4);
  await page.focus('#cta'); await page.keyboard.press('ArrowRight'); await waitIndex(4);
  await new Promise(resolve => setTimeout(resolve, 5200)); await waitIndex(4);
  assert.match(await page.$eval('.event-hero-status', node => node.textContent), /Imagem 4 de 8: Capa ilustrativa 4/);

  await open('off'); assert.equal(await page.$('.event-hero-controls'), null); assert.equal(await page.$$eval('.event-hero-image', nodes => nodes.length), 1);
  assert.equal(await page.$eval('.event-hero-image', node => node.alt), 'Capa ilustrativa 1'); assert.equal(await page.evaluate(() => window.__originalImages.length), 8);
  await page.evaluate(() => window.__carouselEnabled(true)); await waitIndex(1); assert.equal(await page.$$eval('.event-hero-pagination button', nodes => nodes.length), 8);
  await open('legacy'); assert.equal(await page.$('.event-hero-controls'), null); assert.match(await page.$eval('.event-hero-image', node => node.src), /qa-slide-legacy/);
  await open('single'); assert.equal(await page.$('.event-hero-controls'), null);
  await open('empty'); assert.equal(await page.$('.event-hero-image'), null); assert.match(await page.$eval('h1', node => node.textContent), /encontro/);

  await open('eight', { width: 390, height: 844, isMobile: true, hasTouch: true });
  await swipe(-220); await waitIndex(2); await swipe(220); await waitIndex(1);
  await swipe(-20, 160); await waitIndex(1);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  assert.equal(await page.$eval('.event-hero', node => getComputedStyle(node).animationName), 'none');
  await page.setViewport({ width: 320, height: 780, isMobile: true, hasTouch: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await page.$$eval('.event-hero-controls button', nodes => nodes.every(node => { const r = node.getBoundingClientRect(); return r.width >= 24 && r.height >= 24; })), true);
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.screenshot({ path: '/private/tmp/faith-events-carousel-mobile.png', fullPage: true });
  assert.deepEqual(errors, []); assert.deepEqual(outside, []);
  console.log('PASS: 8 covers, first-frame priority/lazy images, buttons/dots, keyboard, swipe vs vertical scroll, no autoplay, legacy/single/flag-off/empty, reduced motion and 320px targets.');
})().catch(async error => { console.error(error, errors, outside); process.exitCode = 1; if (page) await page.screenshot({ path: '/private/tmp/faith-events-carousel-error.png', fullPage: true }).catch(() => {}); }).finally(async () => { await browser?.close(); server?.kill('SIGTERM'); for (const file of [entry, html, config]) if (fs.existsSync(file)) fs.unlinkSync(file); });
